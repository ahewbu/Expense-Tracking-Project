from fastapi import APIRouter, HTTPException, status, Depends, Query, UploadFile, File, Request
from sqlalchemy.orm import Session
from sqlalchemy import desc
from typing import List, Optional
from uuid import UUID
from datetime import datetime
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
)
from app.services.llm_adapter import parse_expense_text
from app.services.asr import transcribe_audio
from app.core.security import get_current_user
from app.core.rate_limiter import limiter
from app.core.sanitizer import sanitize_text

# ИСПРАВЛЕНО: было logging.getLogger(name)
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/transactions", tags=["Transactions"])
MAX_AUDIO_SIZE = 10 * 1024 * 1024  # 10 МБ


# === ВСПОМОГАТЕЛЬНАЯ ФУНКЦИЯ: Найти или создать категорию по названию ===
def get_or_create_category_by_name(db: Session, category_name: str, user_id: UUID) -> Category:
    """Находит категорию по названию для конкретного пользователя или создаёт новую."""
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


# === ЭНДПОИНТ 1: Парсинг текста через LLM ===
@router.post(
    "/parse",
    response_model=TransactionParseResponse,
    summary="Распарсить текст через LLM"
)
async def parse_transaction(payload: TransactionParseRequest):
    try:
        # Санитизируем входной текст (защита от XSS)
        sanitized_text = sanitize_text(payload.text)
        
        # Стандартный набор категорий (эндпоинт без авторизации)
        standard_categories = [
            "Еда", "Транспорт", "Жилье", "Развлечения",
            "Здоровье", "Одежда", "Связь", "Прочее"
        ]
        
        result = await parse_expense_text(sanitized_text, standard_categories)
        return result
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Ошибка LLM: {str(e)}")


# === ЭНДПОИНТ 2: Транскрибация аудио (ASR) ===
@router.post(
    "/transcribe",
    summary="Транскрибация аудио в текст (ASR)"
)
async def transcribe_audio_endpoint(file: UploadFile = File(...)):
    """Транскрибация аудио. Максимальный размер: 10 МБ."""
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Файл должен быть аудиоформата")
    
    audio_bytes = await file.read()
    
    # Проверка размера файла
    if len(audio_bytes) > MAX_AUDIO_SIZE:
        raise HTTPException(
            status_code=413,
            detail=f"Файл слишком большой. Максимальный размер: {MAX_AUDIO_SIZE // (1024*1024)} МБ"
        )
    
    try:
        text = transcribe_audio(audio_bytes)
        return {"text": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ошибка обработки аудио: {str(e)}")


# === ЭНДПОИНТ 3: Голосовой ввод (Аудио -> Текст -> Парсинг -> СОХРАНЕНИЕ) ===
@router.post(
    "/voice",  # ИСПРАВЛЕНО: убран пробел
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Голосовой ввод: Аудио -> Текст -> Парсинг -> Сохранение",  # ИСПРАВЛЕНО: убраны пробелы
)
@limiter.limit("10/minute")  # ИСПРАВЛЕНО: убран пробел
async def voice_transaction(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Принимает аудио, распознаёт, парсит через LLM и СОХРАНЯЕТ транзакцию пользователя."""
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Файл должен быть аудиоформата")
    
    try:
        audio_bytes = await file.read()
        
        # Проверка размера файла (10 МБ)
        if len(audio_bytes) > MAX_AUDIO_SIZE:
            raise HTTPException(
                status_code=413,
                detail=f"Файл слишком большой. Максимальный размер: {MAX_AUDIO_SIZE // (1024*1024)} МБ"
            )
        
        # 1. ASR: аудио -> текст
        text = transcribe_audio(audio_bytes)
        logger.info(f"🎙 ASR распознал текст: '{text}'")
        
        # 2. Получаем категории пользователя
        user_categories_db = db.query(Category).filter(Category.user_id == current_user.id).all()
        category_names = [cat.name for cat in user_categories_db]
        if "Прочее" not in category_names:
            category_names.append("Прочее")
        
        # 3. LLM: текст -> структура
        parsed_data = await parse_expense_text(text, category_names)
        logger.info(f"🤖 LLM распарсил: amount={parsed_data.amount}, category={parsed_data.category}")
        
        # 4. Проверка суммы
        if parsed_data.amount is None or parsed_data.amount <= .0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Сумма не распознана или некорректна. Повторите фразу с суммой.",
            )
        
        # 5. Категория: найти или создать для текущего пользователя
        category = get_or_create_category_by_name(db, parsed_data.category, current_user.id)
        
        # 6. Дата: из ответа LLM или сегодняшняя
        transaction_date = datetime.now()
        if parsed_data.date:
            try:
                parsed_date = datetime.strptime(parsed_data.date, "%Y-%m-%d").date()
                transaction_date = datetime.combine(parsed_date, datetime.now().time())
            except ValueError:
                pass
        
        # 7. Сохраняем транзакцию
        new_transaction = Transaction(
            user_id=current_user.id,
            amount=parsed_data.amount,
            currency="RUB",
            category_id=category.id,
            description=parsed_data.description,
            source="voice",
            transaction_date=transaction_date,
            status="pending",
        )
        db.add(new_transaction)
        db.commit()
        db.refresh(new_transaction)
        logger.info(f"✅ Голосовая транзакция сохранена: {new_transaction.id}")
        
        # 8. Возвращаем полный ответ
        return {
            "id": new_transaction.id,
            "user_id": new_transaction.user_id,
            "amount": new_transaction.amount,
            "currency": new_transaction.currency,
            "category_id": new_transaction.category_id,
            "category_name": category.name,
            "category_color": category.color,  # ИСПРАВЛЕНО: добавлено
            "description": new_transaction.description,
            "source": new_transaction.source,
            "transaction_date": new_transaction.transaction_date,
            "status": new_transaction.status,
            "created_at": new_transaction.created_at,
            "category_match": parsed_data.category_match,
            "suggested_new_category": parsed_data.suggested_new_category,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Критическая ошибка в /voice: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Внутренняя ошибка при обработке голосового ввода")


# === ЭНДПОИНТ 4: Сквозной процесс (парсинг + сохранение) ===
@router.post(
    "/parse-and-save",
    status_code=status.HTTP_201_CREATED,
    summary="Распарсить текст и сохранить транзакцию",
    description="Принимает текст, парсит через LLM, маппит категорию и сохраняет транзакцию в БД."
)
async def parse_and_save_transaction(
    payload: TransactionParseRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        # 1. Получаем категории пользователя из БД
        user_categories_db = db.query(Category).filter(Category.user_id == current_user.id).all()
        category_names = [cat.name for cat in user_categories_db]
        if "Прочее" not in category_names:
            category_names.append("Прочее")
        
        # 2. Вызываем LLM-адаптер
        parsed_data = await parse_expense_text(payload.text, category_names)
        
        # 3. Проверка суммы (разрешаем 0 при fallback)
        is_fallback = parsed_data.description.startswith("[Сбой")
        if parsed_data.amount is None or (parsed_data.amount <= 0 and not is_fallback):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Сумма не распознана или некорректна. Пожалуйста, укажите сумму расхода."
            )
        
        # 4. Находим категорию в БД
        category = db.query(Category).filter(
            Category.name == parsed_data.category,
            Category.user_id == current_user.id
        ).first()
        
        if not category:
            category = Category(name="Прочее", user_id=current_user.id, icon="", color="")
            db.add(category)
            db.commit()
            db.refresh(category)
        
        # 5. Обрабатываем дату
        transaction_date = datetime.now()
        if parsed_data.date:
            try:
                parsed_date = datetime.strptime(parsed_data.date, "%Y-%m-%d")
                transaction_date = parsed_date.replace(tzinfo=transaction_date.tzinfo)
            except ValueError:
                pass
        
        # 6. Создаём транзакцию в БД
        new_transaction = Transaction(
            user_id=current_user.id,
            amount=parsed_data.amount,
            currency="RUB",
            category_id=category.id,
            description=parsed_data.description,
            source="llm",
            transaction_date=transaction_date,
            status="pending"
        )
        db.add(new_transaction)
        db.commit()
        db.refresh(new_transaction)
        
        # 7. Собираем ответ
        return {
            "transaction": TransactionResponse(
                id=new_transaction.id,
                user_id=new_transaction.user_id,
                amount=float(new_transaction.amount),
                currency=new_transaction.currency,
                category_id=new_transaction.category_id,
                category_name=category.name,
                category_color=category.color,  # ИСПРАВЛЕНО: добавлено (убедись, что это поле есть в схеме TransactionResponse)
                description=new_transaction.description,
                source=new_transaction.source,
                transaction_date=new_transaction.transaction_date,
                status=new_transaction.status,
                created_at=new_transaction.created_at
            ),
            "category_match": parsed_data.category_match,
            "suggested_new_category": parsed_data.suggested_new_category
        }
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Ошибка парсинга: {str(e)}")
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Ошибка при создании транзакции: {str(e)}")


# === ЭНДПОИНТ 5: Создать транзакцию вручную ===
@router.post(
    "/",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Создать транзакцию"
)
async def create_transaction(
    transaction: TransactionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    category = db.query(Category).filter(
        Category.id == transaction.category_id,
        Category.user_id == current_user.id
    ).first()
    
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    
    new_transaction = Transaction(
        user_id=current_user.id,
        amount=transaction.amount,
        currency="RUB",
        category_id=transaction.category_id,
        description=transaction.description,
        source="manual",
        transaction_date=transaction.transaction_date or datetime.now(),
        status="pending"
    )
    db.add(new_transaction)
    db.commit()
    db.refresh(new_transaction)
    
    return {
        "id": new_transaction.id,
        "user_id": new_transaction.user_id,
        "amount": new_transaction.amount,
        "currency": new_transaction.currency,
        "category_id": new_transaction.category_id,
        "category_name": category.name,
        "category_color": category.color,  # ИСПРАВЛЕНО: добавлено
        "description": new_transaction.description,
        "source": new_transaction.source,
        "transaction_date": new_transaction.transaction_date,
        "status": new_transaction.status,
        "created_at": new_transaction.created_at,
    }


# === ЭНДПОИНТ 6: Получить список транзакций ===
@router.get(
    "/",
    response_model=List[TransactionResponse],
    summary="Получить список транзакций"
)
async def get_transactions(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # ИСПРАВЛЕНО: добавлен category_color в запрос
    query = (
        db.query(
            Transaction, 
            Category.name.label("category_name"), 
            Category.color.label("category_color")
        )
        .join(Category, Transaction.category_id == Category.id)
        .filter(Transaction.user_id == current_user.id)
    )
    
    if status_filter:
        query = query.filter(Transaction.status == status_filter)
    
    query = query.order_by(desc(Transaction.transaction_date))
    results = query.offset(skip).limit(limit).all()
    
    transactions = []
    # ИСПРАВЛЕНО: распаковка теперь включает category_color
    for transaction, category_name, category_color in results:
        transaction_dict = {
            "id": transaction.id,
            "user_id": transaction.user_id,
            "amount": transaction.amount,
            "currency": transaction.currency,
            "category_id": transaction.category_id,
            "category_name": category_name,
            "category_color": category_color,  # ИСПРАВЛЕНО: добавлено
            "description": transaction.description,
            "source": transaction.source,
            "transaction_date": transaction.transaction_date,
            "status": transaction.status,
            "created_at": transaction.created_at,
        }
        transactions.append(transaction_dict)
    
    return transactions


# === ЭНДПОИНТ 7: Обновить транзакцию ===
@router.patch(
    "/{transaction_id}",
    response_model=TransactionResponse,
    summary="Обновить транзакцию"
)
async def update_transaction(
    transaction_id: UUID,
    payload: TransactionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    transaction = db.query(Transaction).filter(
        Transaction.id == transaction_id,
        Transaction.user_id == current_user.id
    ).first()
    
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
    
    category = db.query(Category).filter(Category.id == transaction.category_id).first()
    
    return {
        "id": transaction.id,
        "user_id": transaction.user_id,
        "amount": transaction.amount,
        "currency": transaction.currency,
        "category_id": transaction.category_id,
        "category_name": category.name if category else "",
        "category_color": category.color if category else None,  # ИСПРАВЛЕНО: добавлено
        "description": transaction.description,
        "source": transaction.source,
        "transaction_date": transaction.transaction_date,
        "status": transaction.status,
        "created_at": transaction.created_at,
    }


# === ЭНДПОИНТ 8: Удалить транзакцию ===
@router.delete(
    "/{transaction_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить транзакцию"
)
async def delete_transaction(
    transaction_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    transaction = db.query(Transaction).filter(
        Transaction.id == transaction_id,
        Transaction.user_id == current_user.id
    ).first()
    
    if not transaction:
        raise HTTPException(status_code=404, detail="Транзакция не найдена")
    
    db.delete(transaction)
    db.commit()
    return None


# === ЭНДПОИНТ 9: Получить список категорий ===
@router.get(
    "/categories",
    response_model=List[CategoryResponse],
    summary="Получить список категорий"
)
async def get_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    categories = db.query(Category).filter(Category.user_id == current_user.id).all()
    
    if not categories:
        # ИСПРАВЛЕНО: добавлены цвета к стандартным категориям
        standard = [
            {"name": "Еда", "icon": "🍔", "color": "#FF6B6B"},
            {"name": "Транспорт", "icon": "🚗", "color": "#4ECDC4"},
            {"name": "Жилье", "icon": "🏠", "color": "#45B7D1"},
            {"name": "Развлечения", "icon": "🎬", "color": "#96CEB4"},
            {"name": "Здоровье", "icon": "💊", "color": "#FFEAA7"},
            {"name": "Одежда", "icon": "👕", "color": "#DDA0DD"},
            {"name": "Связь", "icon": "📱", "color": "#98D8C8"},
            {"name": "Прочее", "icon": "📦", "color": "#F7DC6F"},
        ]
        for cat_data in standard:
            db.add(Category(
                user_id=current_user.id, 
                name=cat_data["name"], 
                icon=cat_data["icon"],
                color=cat_data["color"]  # ИСПРАВЛЕНО: добавлено
            ))
        db.commit()
        categories = db.query(Category).filter(Category.user_id == current_user.id).all()
    
    return categories


# === ЭНДПОИНТ 10: Создать категорию ===
@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Создать категорию"
)
async def create_category(
    payload: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    existing = db.query(Category).filter(
        Category.user_id == current_user.id,
        Category.name == payload.name
    ).first()
    
    if existing:
        raise HTTPException(status_code=400, detail="Категория уже существует")
    
    # ИСПРАВЛЕНО: добавлено сохранение color
    new_cat = Category(
        user_id=current_user.id, 
        name=payload.name, 
        icon=payload.icon, 
        color=payload.color
    )
    db.add(new_cat)
    db.commit()
    db.refresh(new_cat)
    return new_cat


# === ЭНДПОИНТ 10.5: Обновить категорию ===
@router.patch(
    "/categories/{category_id}",
    response_model=CategoryResponse,
    summary="Обновить категорию"
)
async def update_category(
    category_id: UUID,
    payload: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    category = db.query(Category).filter(
        Category.id == category_id,
        Category.user_id == current_user.id
    ).first()
    
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    
    if payload.name != category.name:
        existing = db.query(Category).filter(
            Category.name == payload.name,
            Category.user_id == current_user.id,
            Category.id != category_id
        ).first()
        if existing:
            raise HTTPException(status_code=400, detail="Категория с таким именем уже существует")
    
    category.name = payload.name
    if payload.icon is not None:
        category.icon = payload.icon
    
    # ИСПРАВЛЕНО: добавлено обновление color
    if payload.color is not None:      
        category.color = payload.color 
        
    db.commit()
    db.refresh(category)
    return category


# === ЭНДПОИНТ 11: Удалить категорию (с переносом трат в "Прочее") ===
@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить категорию"
)
async def delete_category(
    category_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    category = db.query(Category).filter(
        Category.id == category_id,
        Category.user_id == current_user.id
    ).first()
    
    if not category:
        raise HTTPException(status_code=404, detail="Категория не найдена")
    
    transactions_count = db.query(Transaction).filter(
        Transaction.category_id == category_id,
        Transaction.user_id == current_user.id
    ).count()
    
    if transactions_count > 0:
        other_category = db.query(Category).filter(
            Category.name == "Прочее",
            Category.user_id == current_user.id
        ).first()
        
        if not other_category:
            other_category = Category(name="Прочее", user_id=current_user.id, icon="", color="")
            db.add(other_category)
            db.commit()
            db.refresh(other_category)
        
        db.query(Transaction).filter(
            Transaction.category_id == category_id,
            Transaction.user_id == current_user.id
        ).update({Transaction.category_id: other_category.id})
        db.commit()
    
    db.delete(category)
    db.commit()
    return None