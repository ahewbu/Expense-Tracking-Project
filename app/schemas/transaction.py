import re
from pydantic import BaseModel, Field, field_validator
from datetime import datetime
from typing import Optional, List, Literal
from uuid import UUID
from enum import Enum

class CategoryName(str, Enum):
    """Категории расходов (ИСПРАВЛЕНО: убраны пробелы)"""
    FOOD = "Еда"
    TRANSPORT = "Транспорт"
    HOUSING = "Жилье"
    ENTERTAINMENT = "Развлечения"
    HEALTH = "Здоровье"
    CLOTHING = "Одежда"
    COMMUNICATION = "Связь"
    OTHER = "Прочее"


class TransactionParseRequest(BaseModel):
    """То, что фронтенд шлёт после голосового ввода"""
    text: str = Field(
        ..., 
        description="Сырой текст от пользователя или ASR", 
        example="Купил кофе за 250 рублей",
        min_length=1,
        max_length=500
    )
    
    @field_validator('text')
    @classmethod
    def text_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError('Текст не может быть пустым')
        return v.strip()


class TransactionParseResponse(BaseModel):
    """То, что вернул GigaChat (с мета-информацией о категории)"""
    amount: Optional[float] = Field(
        None, 
        description="Сумма (null, если ИИ не услышал)", 
        example=250.0
    )
    category: str = Field(
        ..., 
        description="Название категории (из списка или предложенное)", 
        example="Питомцы"
    )
    date: Optional[str] = Field(
        None, 
        description="Дата в формате YYYY-MM-DD или null", 
        example="2026-11-14"
    )
    description: str = Field(
        ..., 
        description="Краткое описание", 
        example="Корм для кота",
        max_length=500
    )
    
    # НОВОЕ: Мета-информация для трёх сценариев
    category_match: Literal["exact", "suggested", "unknown"] = Field(
        "exact",
        description="exact — точное совпадение, suggested — предложена новая, unknown — не удалось определить"
    )
    suggested_new_category: Optional[str] = Field(
        None,
        description="Если category_match='suggested', здесь название новой категории для создания"
    )

    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: Optional[float]) -> float:
        """Строгий валидатор: сумма не может быть None или <= 0 (кроме fallback)"""
        # Примечание: fallback с amount=0 обрабатывается на уровне эндпоинта, 
        # здесь мы просто разрешаем 0, если это явный fallback, но для чистого парсинга требуем > 0
        if v is not None and v < 0:
            raise ValueError('Сумма не может быть отрицательной')
        return v if v is not None else 0.0


class TransactionCreate(BaseModel):
    """То, что фронтенд шлёт, когда пользователь нажал 'Подтвердить'"""
    amount: float = Field(
        ..., 
        description="Сумма транзакции", 
        example=250.0,
        gt=0
    )
    category_id: UUID = Field(
        ..., 
        description="UUID категории из БД"
    )
    transaction_date: Optional[datetime] = Field(
        None, 
        description="Дата транзакции"
    )
    description: Optional[str] = Field(
        None, 
        description="Описание",
        max_length=500
    )
    
    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError('Сумма должна быть больше 0')
        if v > 1_000_000:
            raise ValueError('Сумма не может превышать 1 000 000')
        return v


class TransactionUpdate(BaseModel):
    """Для PATCH запроса (редактирование). Все поля опциональны."""
    amount: Optional[float] = Field(None, gt=0)
    category_id: Optional[UUID] = None
    transaction_date: Optional[datetime] = None
    description: Optional[str] = Field(None, max_length=500)
    status: Optional[str] = None
    
    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and v <= 0:
            raise ValueError('Сумма должна быть больше 0')
        if v > 1_000_000:
            raise ValueError('Сумма не может превышать 1 000 000')
        return v
    
    @field_validator('status')
    @classmethod
    def status_must_be_valid(cls, v: Optional[str]) -> Optional[str]:
        valid_statuses = ['pending', 'confirmed', 'rejected']
        if v is not None and v not in valid_statuses:
            raise ValueError(f'Статус должен быть одним из: {valid_statuses}')
        return v


class TransactionResponse(BaseModel):
    """Ответ с данными транзакции (включая имя категории)."""
    id: UUID
    user_id: UUID
    amount: float
    currency: str
    category_id: UUID
    category_name: str
    category_color: Optional[str] = None
    category_icon: Optional[str] = None 
    description: str
    source: str
    transaction_date: datetime
    status: str
    created_at: datetime

    class Config:
        from_attributes = True

class CategoryResponse(BaseModel):
    id: UUID
    name: str
    icon: Optional[str] = None
    color: Optional[str] = None
    
    class Config:
        from_attributes = True


class CategoryCreate(BaseModel):
    name: str = Field(..., example="Еда", min_length=1, max_length=100)
    icon: Optional[str] = Field(None, example="", max_length=50)
    color: Optional[str] = Field(None, example="#FF5733", max_length=7)

    @field_validator('name')
    @classmethod
    def name_must_be_valid(cls, v):
        v = v.strip()
        if not v:
            raise ValueError('Название категории не может быть пустым')
        # Запрет опасных символов (защита от XSS/SQL-инъекций)
        if re.search(r'[<>\'";]', v):
            raise ValueError('Название содержит недопустимые символы')
        return v

    @field_validator('icon')
    @classmethod
    def icon_must_be_safe(cls, v):
        if v is None:
            return v
        if re.search(r'[<>\'";]', v):
            raise ValueError('Иконка содержит недопустимые символы')
        return v.strip()[:50]


class CategoryStat(BaseModel):
    """Статистика по одной категории."""
    category_id: UUID
    category_name: str
    total: float


class PeriodInfo(BaseModel):
    """Период статистики."""
    from_date: Optional[str] = None
    to_date: Optional[str] = None


class StatsSummaryResponse(BaseModel):
    """Ответ со сводной статистикой."""
    period: PeriodInfo
    total: float
    by_category: List[CategoryStat]