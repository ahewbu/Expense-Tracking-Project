from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.db import get_db
from app.models.models import User
from app.core.security import get_current_user
from app.services.analytics import summary
from app.schemas.transaction import StatsSummaryResponse

router=APIRouter(prefix='/stats',tags=['Stats'])


@router.get('/summary',response_model=StatsSummaryResponse,summary='Календарная статистика, динамика и сравнение категорий')
def get_stats_summary(date_from: str | None=None,date_to: str | None=None,timezone: str='UTC',
                      preset: str | None=Query(None,pattern='^(week|month|last_month|year|all|custom)$'),
                      db: Session=Depends(get_db),current_user: User=Depends(get_current_user)):
    return summary(db,current_user.id,preset,date_from,date_to,timezone)
