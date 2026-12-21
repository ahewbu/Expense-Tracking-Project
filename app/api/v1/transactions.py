from fastapi import APIRouter, HTTPException, status, Depends, Query, UploadFile, File, Request, Form
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import desc
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from typing import List, Optional
from uuid import UUID
from datetime import datetime, timezone as datetime_timezone
import logging

from app.db import get_db
from app.models.models import User, Category, Transaction
from app.schemas.transaction import (
    TransactionParseRequest,
    TransactionParseResponse,
    TransactionCreate,
    TransactionUpdate,
    TransactionResponse,
    CategoryResponse,
    CategoryCreate,
    PaginatedTransactionsResponse,
)
from app.services.llm_adapter import parse_expense_text
from app.services.asr import transcribe_audio_async
from app.core.security import get_current_user
from app.core.rate_limiter import limiter
from app.core.sanitizer import sanitize_text
from app.services.expenses import process_expense, serialize_transaction
from app.services.history import history_filters, filtered_history, export_csv
from fastapi.responses import Response

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/transactions", tags=["Transactions"])
MAX_AUDIO_SIZE = 10 * 1024 * 1024
MAX_CATEGORIES_PER_USER = 50 


def get_or_create_category_by_name(db: Session, category_name: str, user_id: UUID) -> Category:
    category = db.query(Category).filter(
        Category.name == category_name,
        Category.user_id == user_id
    ).first()
    if not category:
        category = Category(user_id=user_id, name=category_name, icon="", color="")
        db.add(category)
        db.commit()
        db.refresh(category)
    return category


@router.post("/parse", response_model=TransactionParseResponse, summary="Распарсить текст через LLM")
@limiter.limit("10/minute")
async def parse_transaction(request: Request, payload: TransactionParseRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        sanitized_text = sanitize_text(payload.text)
        standard_categories = [category.name for category in db.query(Category).filter(Category.user_id == current_user.id).all()]
        result = await parse_expense_text(sanitized_text, standard_categories)
        return result
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="ИИ временно недоступен")


@router.post("/transcribe", summary="Транскрибация аудио в текст (ASR)")
@limiter.limit("10/minute")
async def transcribe_audio_endpoint(request: Request, file: UploadFile = File(...), current_user: User = Depends(get_current_user)):
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Файл должен быть аудиоформата")
    audio_bytes = await read_audio(file)
    try:
        text = await transcribe_audio_async(audio_bytes)
        return {"text": text}
    except HTTPException:
        raise
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except Exception as e:
        raise HTTPException(status_code=500, detail="Не удалось обработать запись")


@router.post("/voice", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED, summary="Голосовой ввод")
@limiter.limit("10/minute")
async def voice_transaction(
    request: Request, file: UploadFile = File(...),
    client_operation_id: Optional[UUID] = Form(None),
    captured_at: Optional[datetime] = Form(None),
    timezone: str = Form('UTC'),
    owner_id: Optional[UUID] = Form(None),
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    if not file.content_type or not file.content_type.startswith('audio/'):
        raise HTTPException(400, 'Файл должен быть аудиоформата')
    if owner_id is not None and owner_id != current_user.id:
        raise HTTPException(409, 'Операция принадлежит другой учётной записи')
    try:
        return await process_expense(db, current_user, audio=await read_audio(file),
                                     operation_id=client_operation_id, captured_at=captured_at, timezone_name=timezone)
    except ValueError as error:
        raise HTTPException(400, str(error)) from None


@router.post("/parse-and-save", status_code=status.HTTP_201_CREATED, summary="Парсинг + сохранение")
@limiter.limit("10/minute")
async def parse_and_save_transaction(
    request: Request, payload: TransactionParseRequest, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.owner_id is not None and payload.owner_id != current_user.id:
        raise HTTPException(409, 'Операция принадлежит другой учётной записи')
    result = await process_expense(db, current_user, text=payload.text, operation_id=payload.client_operation_id,
                                   captured_at=payload.captured_at, timezone_name=payload.timezone)
    return {'transaction': result, 'category_match': result['category_match'],
            'suggested_new_category': result['suggested_new_category']}


@router.post("/", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED, summary="Создать транзакцию")
async def create_transaction(
    transaction: TransactionCreate, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    category = db.query(Category).filter(Category.id == transaction.category_id, Category.user_id == current_user.id).first()
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    new_transaction = Transaction(
        user_id=current_user.id, amount=transaction.amount, currency="RUB",
        category_id=transaction.category_id, description=transaction.description,
        source="manual", transaction_date=transaction.transaction_date or datetime.now(datetime_timezone.utc), status="pending",
    )
    db.add(new_transaction)
    db.commit()
    db.refresh(new_transaction)


    return {
        "id": new_transaction.id, "user_id": new_transaction.user_id,
        "amount": new_transaction.amount, "currency": new_transaction.currency,
        "category_id": new_transaction.category_id, "category_name": category.name,
        "category_color": category.color, "category_icon": category.icon,
        "description": new_transaction.description, "source": new_transaction.source,
        "transaction_date": new_transaction.transaction_date, "status": new_transaction.status,
        "created_at": new_transaction.created_at,
    }


@router.get("/", response_model=PaginatedTransactionsResponse, summary="Список транзакций")
async def get_transactions(
    skip: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=1000),
    filters: dict = Depends(history_filters),
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    query = filtered_history(db, current_user.id, filters)
    total = query.count()
    total_amount = query.with_entities(func.coalesce(func.sum(Transaction.amount), 0)).scalar()
    rows = query.options(joinedload(Transaction.category)).order_by(
        desc(Transaction.transaction_date), desc(Transaction.id)).offset(skip).limit(limit).all()
    return {'items': [serialize_transaction(row) for row in rows], 'total': total,
            'skip': skip, 'limit': limit, 'total_amount': float(total_amount)}


@router.patch("/{transaction_id}", response_model=TransactionResponse, summary="Обновить транзакцию")
async def update_transaction(
    transaction_id: UUID, payload: TransactionUpdate,
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    transaction = db.query(Transaction).options(joinedload(Transaction.category)).filter(Transaction.id == transaction_id, Transaction.user_id == current_user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Транзакция не найдена")
    update_data = payload.model_dump(exclude_unset=True)
    final_amount = update_data.get("amount", transaction.amount)
    final_category_id = update_data.get("category_id", transaction.category_id)
    final_status = update_data.get("status", transaction.status)
    if final_category_id is not None:
        category = db.query(Category).filter(Category.id == final_category_id, Category.user_id == current_user.id).first()
        if category is None:
            raise HTTPException(status_code=404, detail="Категория не найдена")
    if final_status == "confirmed":
        if not final_amount or final_amount <= 0:
            raise HTTPException(status_code=400, detail="Amount обязателен для подтверждения")
        if not final_category_id:
            raise HTTPException(status_code=400, detail="Category обязателен для подтверждения")
    for field, value in update_data.items():
        setattr(transaction, field, value)
    db.commit()
    db.refresh(transaction)

    category = transaction.category
    return {
    "id": transaction.id,
    "user_id": transaction.user_id,
    "amount": transaction.amount,
    "currency": transaction.currency,
    "category_id": transaction.category_id,
    "category_name": category.name if category else "",
    "category_color": category.color if category else None,
    "category_icon": category.icon if category else None,
    "description": transaction.description,
    "source": transaction.source,
    "transaction_date": transaction.transaction_date,
    "status": transaction.status,
    "created_at": transaction.created_at,
    }


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Удалить транзакцию")
async def delete_transaction(
    transaction_id: UUID, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == current_user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Транзакция не найдена")
    db.delete(transaction)
    db.commit()


    return None


@router.get("/categories", response_model=List[CategoryResponse], summary="Список категорий")
async def get_categories(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    counts = dict(db.query(Transaction.category_id, func.count(Transaction.id)).filter(Transaction.user_id == current_user.id).group_by(Transaction.category_id).all())
    rows = db.query(Category).filter(Category.user_id == current_user.id).order_by(Category.name).all()
    return [{'id': c.id, 'name': c.name, 'icon': c.icon, 'color': c.color,
             'transactions_count': counts.get(c.id, 0)} for c in rows]


@router.post("/categories", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED, summary="Создать категорию")
async def create_category(
    payload: CategoryCreate, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    # Сериализуем изменения категорий пользователя, включая конкурентные создания.
    db.query(User).filter(User.id == current_user.id).with_for_update().first()
    count = db.query(Category).filter(Category.user_id == current_user.id).count()
    if count >= MAX_CATEGORIES_PER_USER:
        raise HTTPException(
            status_code=400,
            detail=f"Достигнут лимит категорий ({MAX_CATEGORIES_PER_USER}). Удалите неиспользуемые."
        )

    existing = db.query(Category).filter(Category.user_id == current_user.id, func.lower(func.trim(Category.name)) == payload.name.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Категория уже существует")
    new_cat = Category(user_id=current_user.id, name=payload.name, icon=payload.icon, color=payload.color)
    db.add(new_cat)
    db.commit()
    db.refresh(new_cat)
    return new_cat


@router.patch("/categories/{category_id}", response_model=CategoryResponse, summary="Обновить категорию")
async def update_category(
    category_id: UUID, payload: CategoryCreate,
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    category = db.query(Category).filter(Category.id == category_id, Category.user_id == current_user.id).first()
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    if payload.name != category.name:
        existing = db.query(Category).filter(func.lower(func.trim(Category.name)) == payload.name.lower(), Category.user_id == current_user.id, Category.id != category_id).first()
        if existing:
            raise HTTPException(status_code=400, detail="Категория с таким именем уже существует")
    if category.name == "Прочее" and payload.name != "Прочее":
        raise HTTPException(status_code=400, detail="Системную категорию «Прочее» нельзя переименовать")
    category.name = payload.name
    if payload.icon is not None:
        category.icon = payload.icon
    if payload.color is not None:
        category.color = payload.color
    db.commit()
    db.refresh(category)
    return category


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Удалить категорию")
async def delete_category(
    category_id: UUID, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    category = db.query(Category).filter(Category.id == category_id, Category.user_id == current_user.id).first()
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    if category.name == "Прочее":
        raise HTTPException(status_code=400, detail="Системную категорию «Прочее» нельзя удалить")
    transactions_count = db.query(Transaction).filter(Transaction.category_id == category_id, Transaction.user_id == current_user.id).count()
    if transactions_count > 0:
        other_category = db.query(Category).filter(Category.name == "Прочее", Category.user_id == current_user.id).first()
        if not other_category:
            other_category = Category(name="Прочее", user_id=current_user.id, icon="cube-outline", color="#F7DC6F")
            db.add(other_category)
            db.flush()
        db.query(Transaction).filter(Transaction.category_id == category_id, Transaction.user_id == current_user.id).update({Transaction.category_id: other_category.id})
    db.delete(category)
    db.commit()
    return None


async def read_audio(file: UploadFile) -> bytes:
    """Ограничение памяти до чтения всего загруженного файла."""
    data = await file.read(MAX_AUDIO_SIZE + 1)
    if len(data) > MAX_AUDIO_SIZE:
        raise HTTPException(status_code=413, detail="Файл слишком большой. Максимум 10 МБ")
    if not data:
        raise HTTPException(status_code=400, detail="Пустая аудиозапись")
    return data


@router.get('/item/{transaction_id}', response_model=TransactionResponse)
def get_transaction(transaction_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    row = db.query(Transaction).options(joinedload(Transaction.category)).filter(Transaction.id == transaction_id, Transaction.user_id == current_user.id).first()
    if row is None:
        raise HTTPException(404, 'Транзакция не найдена')
    return serialize_transaction(row)


@router.get('/export', summary='Выгрузить всю отфильтрованную историю')
@limiter.limit('5/minute')
def export_transactions(request: Request, filters: dict = Depends(history_filters),
                        db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = filtered_history(db, current_user.id, filters).options(joinedload(Transaction.category)).order_by(
        Transaction.transaction_date, Transaction.id).all()
    return Response(content=export_csv(rows), media_type='text/csv; charset=utf-8',
                    headers={'Content-Disposition': 'attachment; filename="expenses.csv"'})
