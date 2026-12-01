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
    CategoryStat, Recommendation, SavingsPotential
)
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/insights", tags=["AI Insights"])

# === КАТЕГОРИИ ОБЯЗАТЕЛЬНЫХ ТРАТ (обновлено после миграции) ===
MANDATORY_CATEGORIES = {
    "Жильё и ЖКХ",       # было "Жилье"
    "Транспорт",
    "Связь и интернет",  # было "Связь"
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
    optional_ratio: float,
    optional_to_mandatory_ratio: float
) -> Dict[str, str]:
    """
    Оценивает финансовое здоровье на основе:
    1. Доли обязательных трат (mandatory_ratio)
    2. Отношения опциональных к обязательным (optional_to_mandatory_ratio)
    
    mandatory_ratio: 0.0 до 1.0 (например, 0.5 = 50%)
    optional_to_mandatory_ratio: например, 2.35 означает, что опциональных в 2.35 раза больше
    """
    
    # === КРИТИЧЕСКАЯ ПРОВЕРКА: перерасход на опциональное ===
    # Если опциональных трат больше, чем обязательных в 2+ раза — это warning,
    # даже если mandatory_ratio низкий (человек тратит на "хотелки" больше, чем на базовые нужды)
    if optional_to_mandatory_ratio > 2.0:
        return {
            "score": "warning",
            "label": "Требует внимания",
            "explanation": (
                f"Ваши опциональные траты превышают обязательные в {optional_to_mandatory_ratio:.1f} раза. "
                f"Это означает, что вы тратите на развлечения и покупки значительно больше, чем на базовые потребности. "
                f"Рекомендуем пересмотреть структуру расходов и начать формировать финансовую подушку."
            )
        }
    
    # === СТАНДАРТНАЯ ОЦЕНКА по mandatory_ratio ===
    
    # ОТЛИЧНОЕ: Обязательных меньше 50%
    if mandatory_ratio < 0.5:
        return {
            "score": "excellent",
            "label": "Отличное",
            "explanation": (
                "Ваши базовые расходы составляют менее половины бюджета. "
                "Это идеальная ситуация, которая оставляет достаточно места для накоплений и инвестиций."
            )
        }
    
    # ХОРОШЕЕ: Обязательных 50-60%
    elif mandatory_ratio < 0.6:
        return {
            "score": "good",
            "label": "Хорошее",
            "explanation": (
                "Обязательные траты в пределах 50-60%. Это здоровый баланс, "
                "но старайтесь регулярно откладывать хотя бы 10-15% дохода."
            )
        }
    
    # НОРМАЛЬНОЕ: Обязательных 60-75%
    elif mandatory_ratio < 0.75:
        return {
            "score": "normal",
            "label": "Нормальное",
            "explanation": (
                "Обязательные траты занимают 60-75% бюджета. Это допустимо, "
                "но финансовая подушка безопасности формируется медленно. "
                "Будьте внимательны к опциональным тратам."
            )
        }
    
    # ТРЕБУЕТ ВНИМАНИЯ: Обязательных 75-85%
    elif mandatory_ratio < 0.85:
        return {
            "score": "warning",
            "label": "Требует внимания",
            "explanation": (
                "Обязательные траты занимают 75-85% бюджета. Это опасная зона: "
                "у вас почти не остаётся денег на накопления. "
                "Любая непредвиденная ситуация может создать финансовые трудности."
            )
        }
    
    # КРИТИЧЕСКОЕ: Обязательных больше 85%
    else:
        return {
            "score": "critical",
            "label": "Критическое",
            "explanation": (
                "Обязательные траты превышают 85% бюджета. Это критическая ситуация, "
                "означающая жизнь 'от зарплаты до зарплаты'. "
                "Рекомендуется срочно пересмотреть базовые расходы или найти способы увеличить доход."
            )
        }


@router.get(
    "/",
    response_model=InsightsResponse,
    summary="Получить AI-анализ расходов за период",
    description="Анализирует подтверждённые транзакции текущего пользователя за указанный период."
)
async def get_ai_insights(
    date_from: Optional[str] = Query(None, description="Дата начала периода (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Дата конца периода (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # 1. Определяем период
    today = datetime.now().date()
    
    if date_to:
        try:
            end_dt = datetime.strptime(date_to, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Неверный формат date_to")
    else:
        end_dt = today
        
    if date_from:
        try:
            start_dt = datetime.strptime(date_from, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Неверный формат date_from")
    else:
        start_dt = today - timedelta(days=30)

    if start_dt > end_dt:
        raise HTTPException(status_code=400, detail="date_from не может быть позже date_to")

    # 2. Получаем транзакции
    start_datetime = datetime.combine(start_dt, datetime.min.time())
    end_datetime = datetime.combine(end_dt, datetime.max.time())

    transactions = db.query(Transaction).filter(
        Transaction.user_id == current_user.id,
        Transaction.status == "confirmed",
        Transaction.transaction_date >= start_datetime,
        Transaction.transaction_date <= end_datetime
    ).all()

    if not transactions:
        raise HTTPException(status_code=404, detail="Нет подтверждённых транзакций за выбранный период")

    # 3. Бизнес-логика: считаем метрики
    total = 0.0
    mandatory_total = 0.0
    optional_total = 0.0
    category_totals: Dict[str, Dict] = {}
    
    for t in transactions:
        amount = float(t.amount) if t.amount else 0.0
        total += amount
        
        tx_type = classify_transaction(t)
        if tx_type == "mandatory":
            mandatory_total += amount
        else:
            optional_total += amount
        
        # Статистика по категориям
        cat_name = t.category.name if t.category else "Прочее"
        if cat_name not in category_totals:
            category_totals[cat_name] = {"total": 0.0, "type": tx_type}
        category_totals[cat_name]["total"] += amount
    
    # 4. Вычисляем ratios
    mandatory_ratio = (mandatory_total / total * 100) if total > 0 else 0
    optional_ratio = (optional_total / total * 100) if total > 0 else 0
    
    # НОВОЕ: отношение опциональных к обязательным (для detection перерасхода)
    optional_to_mandatory_ratio = (optional_total / mandatory_total) if mandatory_total > 0 else 0
    
    # 5. Вычисляем health с учётом нового параметра
    health = calculate_financial_health(
        mandatory_ratio / 100,
        optional_ratio / 100,
        optional_to_mandatory_ratio
    )
    
    # 6. Базовый savings_potential (30% от опциональных)
    savings_base = optional_total * 0.3
    
    # 7. Формируем топ категорий
    top_categories = []
    for cat_name, data in sorted(category_totals.items(), key=lambda x: x[1]["total"], reverse=True)[:5]:
        percentage = (data["total"] / total * 100) if total > 0 else 0
        top_categories.append(CategoryStat(
            name=cat_name,
            total=data["total"],
            percentage=percentage,
            type=data["type"]
        ))
    
    # 8. Формируем текст транзакций для промпта
    transactions_text = ""
    for t in transactions[:20]:
        amount = float(t.amount) if t.amount else 0.0
        cat_name = t.category.name if t.category else "Прочее"
        date_str = t.transaction_date.strftime("%Y-%m-%d") if t.transaction_date else "Неизвестно"
        desc = t.description or "Без описания"
        tx_type = classify_transaction(t)
        transactions_text += f"- {date_str} | {cat_name} | {amount:.0f} RUB | {desc} [{tx_type}]\n"
    
    # 9. НОВЫЙ СИГНАЛ для промпта: флаг перерасхода
    overspending_flag = optional_to_mandatory_ratio > 2.0
    
    # 10. Вызываем LLM с новыми параметрами
    try:
        llm_response = await generate_expense_insights_json(
            total=total,
            mandatory_total=mandatory_total,
            mandatory_ratio=mandatory_ratio,
            optional_total=optional_total,
            optional_ratio=optional_ratio,
            health_label=health["label"],
            savings_base=savings_base,
            transactions_text=transactions_text,
            start_date=start_dt.strftime("%Y-%m-%d"),
            end_date=end_dt.strftime("%Y-%m-%d"),
            # НОВЫЕ ПАРАМЕТРЫ
            optional_to_mandatory_ratio=optional_to_mandatory_ratio,
            overspending_flag=overspending_flag
        )
        
                # 11. Собираем финальный ответ
        
        # 🛡 ЗАЩИТНЫЙ МЕХАНИЗМ: Если LLM "забыла" вернуть savings_advice, генерируем его на бэкенде
        savings_advice_data = llm_response.get("savings_advice")
        if not savings_advice_data:
            monthly_goal = round(total * 0.1, 2)  # 10% от общих трат
            savings_advice_data = {
                "monthly_goal": monthly_goal,
                "percentage_of_income": 10.0,
                "text": f"Попробуйте откладывать около {monthly_goal:.0f} RUB ежемесячно (10% от ваших трат). Это поможет сформировать надежную финансовую подушку безопасности за 6-12 месяцев."
            }

        return InsightsResponse(
            period=PeriodInfo(
                from_date=start_dt.strftime("%Y-%m-%d"),
                to_date=end_dt.strftime("%Y-%m-%d")
            ),
            summary=Summary(
                total=total,
                transactions_count=len(transactions),
                average_check=total / len(transactions) if transactions else 0,
                mandatory_total=mandatory_total,
                mandatory_ratio=mandatory_ratio,
                optional_total=optional_total,
                optional_ratio=optional_ratio
            ),
            financial_health=FinancialHealth(
                score=health["score"],
                label=health["label"],
                explanation=health["explanation"]
            ),
            top_categories=top_categories,
            patterns=llm_response.get("patterns", []),
            recommendations=[Recommendation(**rec) for rec in llm_response.get("recommendations", [])],
            savings_potential=SavingsPotential(
                total=savings_base,
                percentage=(savings_base / total * 100) if total > 0 else 0,
                text=llm_response.get("savings_potential_text", f"При оптимизации опциональных трат вы можете сэкономить около {savings_base:.0f} RUB")
            ),
            # 👇 ДОБАВЛЯЕМ ЭТУ СТРОКУ, чтобы поле больше никогда не было null
            savings_advice=savings_advice_data
        )
        
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Критическая ошибка в /insights: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Внутренняя ошибка сервера")