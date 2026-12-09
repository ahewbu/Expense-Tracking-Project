from fastapi import APIRouter, HTTPException, status, Depends, Query, UploadFile, File, Request
from sqlalchemy.orm import Session
from sqlalchemy import desc
from typing import List, Optional
from uuid import UUID
from datetime import datetime
import logging

from app.db import get_db
from app.models.models import User, Category, Transaction, InsightsCache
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
from app.services.asr import transcribe_audio
from app.core.security import get_current_user
from app.core.rate_limiter import limiter
from app.core.sanitizer import sanitize_text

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
async def parse_transaction(payload: TransactionParseRequest):
    try:
        sanitized_text = sanitize_text(payload.text)
        standard_categories = ["Еда", "Транспорт", "Жилье", "Развлечения", "Здоровье", "Одежда", "Связь", "Прочее"]
        result = await parse_expense_text(sanitized_text, standard_categories)
        return result
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Ошибка LLM: {str(e)}")


@router.post("/transcribe", summary="Транскрибация аудио в текст (ASR)")
async def transcribe_audio_endpoint(file: UploadFile = File(...)):
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Файл должен быть аудиоформата")
    audio_bytes = await file.read()
    if len(audio_bytes) > MAX_AUDIO_SIZE:
        raise HTTPException(status_code=413, detail=f"Файл слишком большой. Максимальный размер: {MAX_AUDIO_SIZE // (1024*1024)} МБ")
    try:
        text = transcribe_audio(audio_bytes)
        return {"text": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ошибка обработки аудио: {str(e)}")


@router.post("/voice", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED, summary="Голосовой ввод")
@limiter.limit("10/minute")
async def voice_transaction(
    request: Request, file: UploadFile = File(...),
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Файл должен быть аудиоформата")
    try:
        audio_bytes = await file.read()
        if len(audio_bytes) > MAX_AUDIO_SIZE:
            raise HTTPException(status_code=413, detail=f"Файл слишком большой. Макс: {MAX_AUDIO_SIZE // (1024*1024)} МБ")
        text = transcribe_audio(audio_bytes)
        logger.info(f"🎙 ASR: '{text}'")
        user_categories_db = db.query(Category).filter(Category.user_id == current_user.id).all()
        category_names = [cat.name for cat in user_categories_db]
        if "Прочее" not in category_names:
            category_names.append("Прочее")
        parsed_data = await parse_expense_text(text, category_names)
        logger.info(f"🤖 LLM: amount={parsed_data.amount}, category={parsed_data.category}")
        if parsed_data.amount is None or parsed_data.amount <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Сумма не распознана")
        category = get_or_create_category_by_name(db, parsed_data.category, current_user.id)
        transaction_date = datetime.now()
        if parsed_data.date:
            try:
                parsed_date = datetime.strptime(parsed_data.date, "%Y-%m-%d").date()
                transaction_date = datetime.combine(parsed_date, datetime.now().time())
            except ValueError:
                pass
        new_transaction = Transaction(
            user_id=current_user.id, amount=parsed_data.amount, currency="RUB",
            category_id=category.id, description=parsed_data.description,
            source="voice", transaction_date=transaction_date, status="pending",
        )
        db.add(new_transaction)
        db.commit()
        db.refresh(new_transaction)

        # Инвалидация кэша инсайтов
        db.query(InsightsCache).filter(InsightsCache.user_id == current_user.id).delete()
        db.commit()
        logger.info("🗑️ Insights cache invalidated for user")

        return {
            "id": new_transaction.id, "user_id": new_transaction.user_id,
            "amount": new_transaction.amount, "currency": new_transaction.currency,
            "category_id": new_transaction.category_id, "category_name": category.name,
            "category_color": category.color, "category_icon": category.icon,
            "description": new_transaction.description, "source": new_transaction.source,
            "transaction_date": new_transaction.transaction_date, "status": new_transaction.status,
            "created_at": new_transaction.created_at,
            "category_match": parsed_data.category_match,
            "suggested_new_category": parsed_data.suggested_new_category,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Ошибка /voice: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Ошибка голосового ввода")


@router.post("/parse-and-save", status_code=status.HTTP_201_CREATED, summary="Парсинг + сохранение")
async def parse_and_save_transaction(
    payload: TransactionParseRequest, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        user_categories_db = db.query(Category).filter(Category.user_id == current_user.id).all()
        category_names = [cat.name for cat in user_categories_db]
        if "Прочее" not in category_names:
            category_names.append("Прочее")
        parsed_data = await parse_expense_text(payload.text, category_names)
        #исправление ошибки прочее = exact
        if parsed_data.category == "Прочее" and parsed_data.category_match == "exact":
            if parsed_data.suggested_new_category:
                parsed_data.category_match = "suggested"
            else:
                parsed_data.category_match = "unknown"
            logger.warning(
                f"⚠ Исправлен флаг category_match: 'Прочее' не может быть 'exact'. "
                f"Установлен '{parsed_data.category_match}' для текста: '{payload.text[:50]}'"
            )
        is_fallback = parsed_data.description.startswith("[Сбой")
        if parsed_data.amount is None or (parsed_data.amount <= 0 and not is_fallback):
            raise HTTPException(status_code=400, detail="Сумма не распознана")
        category = db.query(Category).filter(Category.name == parsed_data.category, Category.user_id == current_user.id).first()
        if not category:
            category = Category(name="Прочее", user_id=current_user.id, icon="📦", color="#F7DC6F")
            db.add(category)
            db.commit()
            db.refresh(category)
        transaction_date = datetime.now()
        if parsed_data.date:
            try:
                parsed_date = datetime.strptime(parsed_data.date, "%Y-%m-%d")
                transaction_date = parsed_date.replace(tzinfo=transaction_date.tzinfo)
            except ValueError:
                pass
        new_transaction = Transaction(
            user_id=current_user.id, amount=parsed_data.amount, currency="RUB",
            category_id=category.id, description=parsed_data.description,
            source="llm", transaction_date=transaction_date, status="pending",
        )
        db.add(new_transaction)
        db.commit()
        db.refresh(new_transaction)

        db.query(InsightsCache).filter(InsightsCache.user_id == current_user.id).delete()
        db.commit()
        logger.info("🗑️ Insights cache invalidated for user")

        return {
            "transaction": {
                "id": new_transaction.id, "user_id": new_transaction.user_id,
                "amount": float(new_transaction.amount), "currency": new_transaction.currency,
                "category_id": new_transaction.category_id, "category_name": category.name,
                "category_color": category.color, "category_icon": category.icon,
                "description": new_transaction.description, "source": new_transaction.source,
                "transaction_date": new_transaction.transaction_date, "status": new_transaction.status,
                "created_at": new_transaction.created_at,
            },
            "category_match": parsed_data.category_match,
            "suggested_new_category": parsed_data.suggested_new_category,
        }
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Ошибка парсинга: {str(e)}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ошибка: {str(e)}")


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
        source="manual", transaction_date=transaction.transaction_date or datetime.now(), status="pending",
    )
    db.add(new_transaction)
    db.commit()
    db.refresh(new_transaction)

    # Инвалидация кэша инсайтов
    db.query(InsightsCache).filter(InsightsCache.user_id == current_user.id).delete()
    db.commit()
    logger.info("🗑️ Insights cache invalidated for user")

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
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Базовый запрос для подсчёта total
    base_query = db.query(Transaction).filter(Transaction.user_id == current_user.id)
    if status_filter:
        base_query = base_query.filter(Transaction.status == status_filter)
    
    # Считаем общее количество
    total = base_query.count()
    
    # Запрос с JOIN для получения данных
    query = (
        db.query(
            Transaction,
            Category.name.label("category_name"),
            Category.color.label("category_color"),
            Category.icon.label("category_icon")
        )
        .join(Category, Transaction.category_id == Category.id)
        .filter(Transaction.user_id == current_user.id)
    )
    
    if status_filter:
        query = query.filter(Transaction.status == status_filter)
    
    query = query.order_by(desc(Transaction.transaction_date))
    results = query.offset(skip).limit(limit).all()
    
    # Формируем items
    items = []
    for transaction, category_name, category_color, category_icon in results:
        items.append({
            "id": transaction.id,
            "user_id": transaction.user_id,
            "amount": transaction.amount,
            "currency": transaction.currency,
            "category_id": transaction.category_id,
            "category_name": category_name,
            "category_color": category_color,
            "category_icon": category_icon,
            "description": transaction.description,
            "source": transaction.source,
            "transaction_date": transaction.transaction_date,
            "status": transaction.status,
            "created_at": transaction.created_at,
        })
    
    return {
        "items": items,
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.patch("/{transaction_id}", response_model=TransactionResponse, summary="Обновить транзакцию")
async def update_transaction(
    transaction_id: UUID, payload: TransactionUpdate,
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == current_user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Транзакция не найдена")
    if payload.status == "confirmed":
        if not transaction.amount or transaction.amount <= 0:
            raise HTTPException(status_code=400, detail="Amount обязателен для подтверждения")
        if not transaction.category_id:
            raise HTTPException(status_code=400, detail="Category обязателен для подтверждения")
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(transaction, field, value)
    db.commit()
    db.refresh(transaction)

    # Инвалидация кэша инсайтов
    db.query(InsightsCache).filter(InsightsCache.user_id == current_user.id).delete()
    db.commit()
    logger.info("🗑️ Insights cache invalidated for user")

    category = db.query(Category).filter(Category.id == transaction.category_id).first()
    return {
        "id": transaction.id, "user_id": transaction.user_id,
        "amount": transaction.amount, "currency": transaction.currency,
        "category_id": transaction.category_id,
        "category_name": category.name if category else "",
        "category_color": category.color if category else None,
        "category_icon": category.icon if category else None,
        "description": transaction.description, "source": transaction.source,
        "transaction_date": transaction.transaction_date, "status": transaction.status,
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

    # Инвалидация кэша инсайтов
    db.query(InsightsCache).filter(InsightsCache.user_id == current_user.id).delete()
    db.commit()
    logger.info("🗑️ Insights cache invalidated for user")

    return None


@router.get("/categories", response_model=List[CategoryResponse], summary="Список категорий")
async def get_categories(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    from app.core.default_categories import ensure_default_categories
    ensure_default_categories(db, current_user.id)
    return db.query(Category).filter(Category.user_id == current_user.id).all()


@router.post("/categories", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED, summary="Создать категорию")
async def create_category(
    payload: CategoryCreate, db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    count = db.query(Category).filter(Category.user_id == current_user.id).count()
    if count >= MAX_CATEGORIES_PER_USER:
        raise HTTPException(
            status_code=400,
            detail=f"Достигнут лимит категорий ({MAX_CATEGORIES_PER_USER}). Удалите неиспользуемые."
        )

    existing = db.query(Category).filter(Category.user_id == current_user.id, Category.name == payload.name).first()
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
        existing = db.query(Category).filter(Category.name == payload.name, Category.user_id == current_user.id, Category.id != category_id).first()
        if existing:
            raise HTTPException(status_code=400, detail="Категория с таким именем уже существует")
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
    transactions_count = db.query(Transaction).filter(Transaction.category_id == category_id, Transaction.user_id == current_user.id).count()
    if transactions_count > 0:
        other_category = db.query(Category).filter(Category.name == "Прочее", Category.user_id == current_user.id).first()
        if not other_category:
            other_category = Category(name="Прочее", user_id=current_user.id, icon="📦", color="#F7DC6F")
            db.add(other_category)
            db.commit()
            db.refresh(other_category)
        db.query(Transaction).filter(Transaction.category_id == category_id, Transaction.user_id == current_user.id).update({Transaction.category_id: other_category.id})
        db.commit()
    db.delete(category)
    db.commit()
    return None