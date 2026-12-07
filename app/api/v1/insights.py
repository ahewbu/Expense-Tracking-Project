from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime, timedelta
from typing import Optional, List, Dict

from app.db import get_db
from app.models.models import Transaction, User, InsightsCache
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

    # 1.5. ПРОВЕРКА КЭША (TTL 24 часа)
    cache = db.query(InsightsCache).filter(
        InsightsCache.user_id == current_user.id,
        InsightsCache.date_from == start_dt,
        InsightsCache.date_to == end_dt,
        InsightsCache.created_at > datetime.utcnow() - timedelta(hours=24)
    ).first()

    if cache:
        logger.info(f"⚡ Insights from cache (created at {cache.created_at})")
        return cache.insights_data  # Возвращаем сразу, LLM не вызывается!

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
        optional_ratio / 100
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

    # ============================================
    # ✅ ПРОВЕРКА НА МАЛО ДАННЫХ (Баг №6)
    # Ставим СЮДА, после того как все метрики посчитаны
    # ============================================
    if len(transactions) < 3 or total < 1000:
        return InsightsResponse(
            period=PeriodInfo(from_date=start_dt.strftime("%Y-%m-%d"), to_date=end_dt.strftime("%Y-%m-%d")),
            summary=Summary(
                total=total, transactions_count=len(transactions), 
                average_check=total / len(transactions) if transactions else 0,
                mandatory_total=mandatory_total, mandatory_ratio=mandatory_ratio,
                optional_total=optional_total, optional_ratio=optional_ratio
            ),
            financial_health=FinancialHealth(
                score="unknown",
                label="Недостаточно данных",
                explanation="Для точного анализа необходимо минимум 3 транзакции и сумма трат от 1000 RUB. Продолжайте добавлять траты!"
            ),
            top_categories=top_categories,
            patterns=["Пока слишком мало данных для выявления паттернов."],
            recommendations=[],
            savings_potential=SavingsPotential(total=0, percentage=0, text="Недостаточно данных для расчета экономии."),
            savings_advice=SavingsAdvice(monthly_goal=0, percentage_of_expenses=0, text="Рекомендации по накоплениям появятся, когда наберется больше статистики.")
        )

    # 7.5. Формируем точные цифры по категориям для промпта (чтобы LLM не выдумывала)
    category_stats_text = ""
    for cat_name, data in sorted(category_totals.items(), key=lambda x: x[1]["total"], reverse=True):
        category_stats_text += f"- {cat_name}: {data['total']:.0f} RUB ({data['type']})\n"
    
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
    overspending_flag = health["score"] in ("warning", "critical")
    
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
            optional_to_mandatory_ratio=optional_to_mandatory_ratio,
            overspending_flag=overspending_flag,
            category_stats_text=category_stats_text
        )

        # 10.5. 🛡 ЗАЩИТНЫЙ МЕХАНИЗМ: Полная валидация ответов LLM
        
        # --- ПОЛНАЯ БЭКЕНД-ГЕНЕРАЦИЯ PATTERNS (без LLM) ---
        backend_patterns = []
        
        # Паттерн 1: основной вывод на основе score
        if health["score"] == "critical":
            if mandatory_ratio >= 85:
                backend_patterns.append("Ваши обязательные траты составляют подавляющую долю бюджета. Любая непредвиденная трата может создать серьёзные финансовые трудности.")
            else:
                backend_patterns.append("Критическая ситуация с расходами. Необходимо срочно пересмотреть структуру бюджета.")
        elif health["score"] == "warning":
            if mandatory_ratio >= 75:
                backend_patterns.append("Большая часть расходов уходит на обязательные платежи. На накопления и развлечения остаётся очень мало.")
            elif optional_ratio > 60:
                backend_patterns.append("Ваши необязательные траты значительно превышают обязательные. Стоит пересмотреть структуру расходов.")
            else:
                backend_patterns.append("Ваши расходы требуют внимания. Есть пространство для оптимизации.")
        elif health["score"] == "normal":
            backend_patterns.append("Ваши расходы распределены нормально, но есть возможности для улучшения.")
        elif health["score"] == "good":
            backend_patterns.append("Хороший баланс между обязательными и необязательными тратами.")
        elif health["score"] == "excellent":
            if optional_ratio < 20:
                backend_patterns.append("Ваши необязательные траты минимальны — вы очень экономны.")
            else:
                backend_patterns.append("Отличная структура расходов. Вы хорошо контролируете бюджет.")
        
        # Паттерн 2: про топ-категорию (если занимает >30% бюджета)
        if top_categories and top_categories[0].percentage > 30:
            top_cat = top_categories[0]
            backend_patterns.append(f"Наибольшая статья расходов — {top_cat.name} ({top_cat.percentage:.0f}% бюджета).")
        
        final_patterns = backend_patterns

        # --- МАТЕМАТИКА РЕКОМЕНДАЦИЙ + АГРЕГАЦИЯ ---
        raw_recommendations = llm_response.get("recommendations", [])
        fixed_recommendations = []
        
        top_5_categories = set()
        for cat_name, data in sorted(category_totals.items(), key=lambda x: x[1]["total"], reverse=True)[:5]:
            top_5_categories.add(cat_name)
        
        # Шаг 1: Фильтрация и пересчёт (твой существующий цикл)
        for rec in raw_recommendations:
            cat_name = rec.get("category")
            actual_total = category_totals.get(cat_name, {}).get("total", 0)
            
            is_in_top5 = cat_name in top_5_categories
            is_significant = (actual_total / total > 0.05) if total > 0 else False
            
            if not is_in_top5 and not is_significant:
                continue
            
            if actual_total > 0:
                suggested = rec.get("suggested", actual_total * 0.7)
                suggested = min(suggested, actual_total * 0.9)
                savings = max(0.0, actual_total - suggested)
                
                rec["current"] = actual_total
                rec["savings"] = savings
                fixed_recommendations.append(rec)
        
        # Шаг 2: Агрегация — если LLM вернула несколько рекомендаций для одной категории,
        # оставляем только одну (с максимальной экономией)
        aggregated = {}
        for rec in fixed_recommendations:
            cat_name = rec.get("category")
            if cat_name not in aggregated:
                aggregated[cat_name] = rec
            else:
                # Оставляем ту, где savings больше
                if rec.get("savings", 0) > aggregated[cat_name].get("savings", 0):
                    aggregated[cat_name] = rec
        
        fixed_recommendations = list(aggregated.values())
        
        real_savings_total = sum(rec.get("savings", 0) for rec in fixed_recommendations)

        # --- НЕВОЗМОЖНЫЕ НАКОПЛЕНИЯ ---
        max_possible_savings = max(0.0, total - mandatory_total)
        
        savings_advice_data = llm_response.get("savings_advice")
        if not savings_advice_data:
            monthly_goal = round(total * 0.1, 2)
        else:
            monthly_goal = savings_advice_data.get("monthly_goal", total * 0.1)
            
        monthly_goal = min(monthly_goal, max_possible_savings)
        
        if total < 1000:
            monthly_goal = 0.0

        advice_text = f"Попробуйте откладывать около {monthly_goal:.0f} RUB ежемесячно — это поможет создать финансовую подушку безопасности."
        if monthly_goal == 0:
            advice_text = "При текущем бюджете фокус лучше сделать на учете расходов, а не на накоплениях."

        # --- ТЕКСТ savings_potential ---
        if real_savings_total == 0:
            sp_text = "В текущем периоде нет возможностей для оптимизации без ущерба для базовых нужд."
        else:
            sp_text = f"Оптимизация опциональных категорий может привести к ежемесячной экономии в размере около {real_savings_total:.0f} RUB."

        # 11. Собираем финальный ответ
        final_response = InsightsResponse(
            period=PeriodInfo(from_date=start_dt.strftime("%Y-%m-%d"), to_date=end_dt.strftime("%Y-%m-%d")),
            summary=Summary(
                total=total, transactions_count=len(transactions), average_check=total / len(transactions) if transactions else 0,
                mandatory_total=mandatory_total, mandatory_ratio=mandatory_ratio,
                optional_total=optional_total, optional_ratio=optional_ratio
            ),
            financial_health=FinancialHealth(
                score=health["score"], label=health["label"], explanation=health["explanation"]
            ),
            top_categories=top_categories,
            patterns=final_patterns,
            recommendations=[Recommendation(**rec) for rec in fixed_recommendations],
            savings_potential=SavingsPotential(
                total=real_savings_total,
                percentage=(real_savings_total / total * 100) if total > 0 else 0,
                text=sp_text
            ),
            savings_advice=SavingsAdvice(
                monthly_goal=monthly_goal,
                percentage_of_expenses=(monthly_goal / total * 100) if total > 0 else 0,
                text=advice_text
            )
        )

        # 12. СОХРАНЯЕМ В КЭШ
        try:
            cache_data = final_response.model_dump() if hasattr(final_response, "model_dump") else final_response.dict()
            
            new_cache = InsightsCache(
                user_id=current_user.id,
                date_from=start_dt,
                date_to=end_dt,
                insights_data=cache_data
            )
            db.add(new_cache)
            db.commit()
            logger.info("💾 Insights saved to cache")
        except Exception as e:
            logger.warning(f"Failed to save insights to cache: {e}")
            db.rollback()

        return final_response
        
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Критическая ошибка в /insights: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Внутренняя ошибка сервера")