from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime, timedelta
from typing import Optional, List, Dict

from app.db import get_db
from app.models.models import Transaction, User
from app.services.llm_adapter import generate_expense_insights_json
from app.core.security import get_current_user
from app.schemas.insights import (
    InsightsResponse, PeriodInfo, Summary, FinancialHealth,
    CategoryStat, Recommendation, SavingsPotential, SavingsAdvice
)
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/insights", tags=["AI Insights"])

# === КАТЕГОРИИ ОБЯЗАТЕЛЬНЫХ ТРАТ (обновлено после миграции) ===
MANDATORY_CATEGORIES = {
    "Жильё и ЖКХ",       
    "Транспорт",
    "Связь и интернет",  
    "Здоровье",
    "Страхование",
}

# Ключевые слова для анализа "Продуктов" (было "Еда")
FOOD_MANDATORY_KEYWORDS = {
    "продукт", "магазин", "супермаркет", "хлеб", "молоко", "овощ", 
    "фрукт", "мясо", "рыба", "круп", "макарон", "пятерочк", "магнит", 
    "перекресток", "вкусвилл", "ашан"
}
FOOD_OPTIONAL_KEYWORDS = {
    "ресторан", "кафе", "доставк", "пицц", "суш", "ролл", "бургер", 
    "кофе", "чай", "десерт", "морожен", "старбакс", "макдональдс", 
    "kfc", "яндекс.еда", "delivery"
}


def classify_transaction(transaction: Transaction) -> str:
    """
    Определяет тип транзакции: mandatory или optional.
    Обновлён под новые названия категорий после миграции.
    """
    category_name = transaction.category.name if transaction.category else "Прочее"
    description = (transaction.description or "").lower()
    
    # Если категория явно обязательная
    if category_name in MANDATORY_CATEGORIES:
        return "mandatory"
    
    # "Продукты" — по умолчанию обязательные, но если в описании ресторанная лексика — optional
    if category_name == "Продукты":
        if any(keyword in description for keyword in FOOD_OPTIONAL_KEYWORDS):
            return "optional"
        return "mandatory"
    
    # "Рестораны и кафе" — всегда опциональные
    if category_name == "Рестораны и кафе":
        return "optional"
    
    # Остальные категории — опциональные
    return "optional"


def calculate_financial_health(
    mandatory_ratio: float,
    optional_ratio: float
) -> Dict[str, str]:
    """
    Оценивает БАЛАНС РАСХОДОВ (не "финансовое здоровье" в широком смысле).
    Мы оцениваем структуру расходов: насколько она смещена в сторону обязательных или опциональных трат.
    
    mandatory_ratio и optional_ratio — доли от 0.0 до 1.0, в сумме дают 1.0.
    """
    
    # 1. Обязательные съедают почти весь бюджет — подушку не собрать
    if mandatory_ratio >= 0.85:
        return {
            "score": "critical",
            "label": "Критический",
            "explanation": "Почти все деньги уходят на обязательные платежи. Любая неожиданная трата может стать проблемой."
        }
    
    if mandatory_ratio >= 0.75:
        return {
            "score": "warning",
            "label": "Напряжённый",
            "explanation": "Большая часть расходов — обязательные платежи. На накопления и развлечения остаётся очень мало."
        }
    
    # 2. Перекос в сторону "хотелок"
    if optional_ratio > 0.60:
        return {
            "score": "warning",
            "label": "Дисбаланс",
            "explanation": f"Необязательные покупки занимают {optional_ratio*100:.0f}% расходов — это больше, чем базовые нужды. Подумайте, можно ли часть этих денег откладывать."
        }
    
    if optional_ratio > 0.45:
        return {
            "score": "normal",
            "label": "Умеренный",
            "explanation": "Расходы распределены нормально, но необязательных трат довольно много. Можно немного сократить их и начать откладывать."
        }
    
    if optional_ratio > 0.35:
        return {
            "score": "good",
            "label": "Сбалансированный",
            "explanation": "Хороший баланс между обязательными и необязательными тратами. Всё под контролем."
        }
    
    return {
        "score": "excellent",
        "label": "Отличный",
        "explanation": "Отличная структура расходов: основные деньги идут на базовые нужды, а необязательные траты умеренные. У вас есть возможность регулярно откладывать."
    }


from fastapi import Request
from app.core.rate_limiter import limiter
from app.services.insights import analyze
from app.services.periods import get_timezone

@router.get('/',response_model=InsightsResponse,summary='Три раздела AI-анализа подтверждённых расходов')
@limiter.limit('5/minute')
async def get_ai_insights(request: Request,date_from: Optional[str]=None,date_to: Optional[str]=None,
                          timezone: str='UTC',refresh: bool=False,db: Session=Depends(get_db),
                          current_user: User=Depends(get_current_user)):
    today=datetime.now(get_timezone(timezone)).date()
    return await analyze(db,current_user.id,date_from or today.replace(day=1).isoformat(),
                         date_to or today.isoformat(),timezone,classify_transaction,calculate_financial_health,force_refresh=refresh)


@router.get('/snapshot', response_model=InsightsResponse, summary='Текущая статистика без вызова GigaChat')
@limiter.limit('60/minute')
async def get_insights_snapshot(request: Request,date_from: Optional[str]=None,date_to: Optional[str]=None,
                                timezone: str='UTC',db: Session=Depends(get_db),
                                current_user: User=Depends(get_current_user)):
    today=datetime.now(get_timezone(timezone)).date()
    return await analyze(db,current_user.id,date_from or today.replace(day=1).isoformat(),
                         date_to or today.isoformat(),timezone,classify_transaction,calculate_financial_health,generate=False)
