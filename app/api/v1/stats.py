from fastapi import APIRouter, HTTPException, status, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import date, timedelta
from typing import List, Optional
from uuid import UUID
from datetime import date

from app.db import get_db
from app.models.models import User, Category, Transaction
from app.schemas.transaction import StatsSummaryResponse, CategoryStat, PeriodInfo
from app.core.security import get_current_user

router = APIRouter(prefix="/stats", tags=["Stats"])


@router.get(
    "/summary",
    response_model=StatsSummaryResponse,
    summary="Сводная статистика по расходам",
    description="Возвращает сумму расходов по категориям с фильтрацией по датам и сравнением с предыдущим периодом."
)
async def get_stats_summary(
    date_from: Optional[str] = Query(None, description="Дата начала периода (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Дата конца периода (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Возвращает сводную статистику расходов пользователя с сравнением с предыдущим периодом."""
    
    # Парсинг дат
    from_date = None
    to_date = None
    
    if date_from:
        try:
            from_date = date.fromisoformat(date_from)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Неверный формат даты date_from: {date_from}. Ожидается YYYY-MM-DD"
            )
    
    if date_to:
        try:
            to_date = date.fromisoformat(date_to)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Неверный формат даты date_to: {date_to}. Ожидается YYYY-MM-DD"
            )
    
    # Базовый запрос для текущего периода
    query = (
        db.query(
            Category.id.label("category_id"),
            Category.name.label("category_name"),
            func.sum(Transaction.amount).label("total")
        )
        .join(Transaction, Category.id == Transaction.category_id)
        .filter(Transaction.user_id == current_user.id)
        .filter(Transaction.status == "confirmed")
    )
    
    if from_date:
        query = query.filter(Transaction.transaction_date >= from_date)
    if to_date:
        query = query.filter(Transaction.transaction_date <= to_date)
    
    query = query.group_by(Category.id, Category.name).order_by(func.sum(Transaction.amount).desc())
    results = query.all()
    
    by_category = [
        CategoryStat(
            category_id=row.category_id,
            category_name=row.category_name,
            total=float(row.total)
        )
        for row in results
    ]
    
    total = sum(cat.total for cat in by_category)
    
    # === B-3: Вычисление предыдущего периода ===
    previous_total = None
    delta_percent = None
    
    if from_date and to_date:
        # Вычисляем длину текущего периода
        delta = to_date - from_date  # timedelta
        
        # Предыдущий период: [from_date - delta - 1 день, from_date - 1 день]
        prev_to = from_date - timedelta(days=1)
        prev_from = prev_to - delta
        
        # Запрос за предыдущий период
        prev_query = (
            db.query(func.sum(Transaction.amount))
            .filter(Transaction.user_id == current_user.id)
            .filter(Transaction.status == "confirmed")
            .filter(Transaction.transaction_date >= prev_from)
            .filter(Transaction.transaction_date <= prev_to)
        )
        
        prev_result = prev_query.scalar()
        if prev_result is not None:
            previous_total = float(prev_result)
            if previous_total > 0:
                delta_percent = round(((total - previous_total) / previous_total) * 100, 2)
            else:
                delta_percent = 100.0 if total > 0 else 0.0
    
    return StatsSummaryResponse(
        period=PeriodInfo(from_date=date_from, to_date=date_to),
        total=total,
        previous_total=previous_total,
        delta_percent=delta_percent,
        by_category=by_category
    )