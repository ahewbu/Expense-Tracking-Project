import re
from pydantic import BaseModel, Field, ConfigDict, field_validator
from datetime import datetime
from typing import Optional, List, Literal
from uuid import UUID
from decimal import Decimal


# === ЗАПРОСЫ ===

class TransactionParseRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    owner_id: Optional[UUID] = None
    client_operation_id: Optional[UUID] = None
    captured_at: Optional[datetime] = None
    timezone: str = Field('UTC', max_length=100)
    text: str = Field(..., description="Сырой текст от пользователя или ASR", example="Купил кофе за 250 рублей", min_length=1, max_length=500)

    @field_validator('text')
    @classmethod
    def text_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError('Текст не может быть пустым')
        return v.strip()


class TransactionCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    amount: Decimal = Field(..., description="Сумма транзакции", example=250.0, gt=0, le=1_000_000, max_digits=9, decimal_places=2, allow_inf_nan=False)
    category_id: UUID = Field(..., description="UUID категории из БД")
    transaction_date: Optional[datetime] = Field(None, description="Дата транзакции")
    description: Optional[str] = Field(None, description="Описание", max_length=500)

    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError('Сумма должна быть больше 0')
        if v > 1_000_000:
            raise ValueError('Сумма не может превышать 1 000 000')
        return v


class TransactionUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    amount: Optional[Decimal] = Field(None, gt=0, le=1_000_000, max_digits=9, decimal_places=2, allow_inf_nan=False)
    category_id: Optional[UUID] = None
    transaction_date: Optional[datetime] = None
    description: Optional[str] = Field(None, max_length=500)
    status: Optional[str] = None

    @field_validator('amount', 'category_id', 'transaction_date', 'status')
    @classmethod
    def explicit_null_is_invalid(cls, value):
        if value is None:
            raise ValueError('Поле не может быть null')
        return value

    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and v <= 0:
            raise ValueError('Сумма должна быть больше 0')
        if v is not None and v > 1_000_000:
            raise ValueError('Сумма не может превышать 1 000 000')
        return v

    @field_validator('status')
    @classmethod
    def status_must_be_valid(cls, v: Optional[str]) -> Optional[str]:
        valid_statuses = ['pending', 'confirmed', 'rejected']
        if v is not None and v not in valid_statuses:
            raise ValueError(f'Статус должен быть одним из: {valid_statuses}')
        return v


class CategoryCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(..., example="Продукты", min_length=1, max_length=100)
    icon: Optional[str] = Field(None, example="cart", max_length=50)
    color: Optional[str] = Field(None, example="#FF6B6B", max_length=7)

    @field_validator('name')
    @classmethod
    def name_must_be_valid(cls, v):
        v = ' '.join(v.split())
        if not v:
            raise ValueError('Название категории не может быть пустым')
        if re.search(r'[<>\'";]', v):
            raise ValueError('Название содержит недопустимые символы')
        return v[:1].upper() + v[1:]

    @field_validator('icon')
    @classmethod
    def icon_must_be_safe(cls, v):
        if v is None:
            return v
        if re.search(r'[<>\'";]', v):
            raise ValueError('Иконка содержит недопустимые символы')
        return v.strip()[:50]

    @field_validator('color')
    @classmethod
    def color_must_be_valid(cls, v):
        if v is None:
            return None
        v = v.strip()
        if not re.match(r'^#[0-9A-Fa-f]{6}$', v):
            raise ValueError('Цвет должен быть в формате #RRGGBB')
        return v


# === ОТВЕТЫ ===

class TransactionParseResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')
    amount: Optional[Decimal] = Field(None, ge=0, le=1_000_000, decimal_places=2, allow_inf_nan=False)
    category: str = Field(..., min_length=1, max_length=100)
    date: Optional[str] = Field(None, description="Дата YYYY-MM-DD или null", example="2026-11-14")
    description: str = Field(..., description="Краткое описание", example="Молоко и хлеб", max_length=500)
    category_match: Literal["exact", "suggested", "unknown"] = Field("exact", description="Тип совпадения категории")
    suggested_new_category: Optional[str] = Field(None, max_length=100)

    @field_validator('date')
    @classmethod
    def valid_date(cls, value):
        if value is not None:
            from datetime import date
            if date.fromisoformat(value).isoformat() != value:
                raise ValueError('Дата должна быть в формате YYYY-MM-DD')
        return value

    @field_validator('amount')
    @classmethod
    def amount_must_be_positive(cls, v: Optional[Decimal]) -> Optional[Decimal]:
        if v is not None and v < 0:
            raise ValueError('Сумма не может быть отрицательной')
        return v


class TransactionResponse(BaseModel):
    id: UUID
    user_id: UUID
    amount: float
    currency: str
    category_id: Optional[UUID] = None
    category_name: Optional[str] = None
    category_color: Optional[str] = None
    category_icon: Optional[str] = None
    description: Optional[str] = None
    source: str
    transaction_date: datetime
    status: str
    created_at: datetime
    # НОВОЕ: мета-поля для /voice (иначе response_model их вырезает)
    category_match: Optional[Literal["exact", "suggested", "unknown"]] = None
    suggested_new_category: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class CategoryResponse(BaseModel):
    id: UUID
    name: str
    icon: Optional[str] = None
    color: Optional[str] = None
    transactions_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class CategoryStat(BaseModel):
    category_id: Optional[UUID] = None
    category_name: str
    total: float
    color: Optional[str] = None
    icon: Optional[str] = None
    count: int = 0
    percentage: float = 0


class PeriodInfo(BaseModel):
    from_date: Optional[str] = None
    to_date: Optional[str] = None


class StatsSummaryResponse(BaseModel):
    period: PeriodInfo
    total: float
    previous_total: Optional[float] = None
    delta_percent: Optional[float] = None
    by_category: List[CategoryStat]
    transactions_count: int = 0
    average_check: float = 0
    average_daily: float = 0
    elapsed_days: int = 0
    previous_average_daily: Optional[float] = None
    comparison_metric: str = 'average_daily'
    timezone: str = 'UTC'
    series: List[dict] = Field(default_factory=list)
    category_comparison: List[dict] = Field(default_factory=list)

class PaginatedTransactionsResponse(BaseModel):
    items: List[TransactionResponse]
    total: int
    skip: int
    limit: int
    total_amount: float = 0
