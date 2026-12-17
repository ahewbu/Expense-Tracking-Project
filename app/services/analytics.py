"""Точная календарная статистика и временные ряды."""
import calendar
from collections import defaultdict
from datetime import datetime, date, timedelta
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy.orm import joinedload
from app.models.models import Transaction
from app.services.periods import date_bounds, get_timezone


def money(value):
    return float(Decimal(value).quantize(Decimal('0.01')))


def month_start(value):
    return value.replace(day=1)


def month_end(value):
    return value.replace(day=calendar.monthrange(value.year, value.month)[1])


def resolve_period(preset, date_from, date_to, zone, earliest=None):
    today = datetime.now(get_timezone(zone)).date()
    previous = None
    if preset == 'week':
        start = today - timedelta(days=today.weekday())
        end = start + timedelta(days=6)
        previous = (start-timedelta(days=7), start-timedelta(days=1))
    elif preset in ('month', 'last_month'):
        anchor = today if preset == 'month' else month_start(today)-timedelta(days=1)
        start, end = month_start(anchor), month_end(anchor)
        prev_end = start-timedelta(days=1)
        previous = (month_start(prev_end), prev_end)
    elif preset == 'year':
        start, end = date(today.year,1,1), date(today.year,12,31)
        previous = (date(today.year-1,1,1), date(today.year-1,12,31))
    elif preset in (None, 'all', 'custom'):
        start = date.fromisoformat(date_from) if date_from else min(earliest or today, today)
        end = date.fromisoformat(date_to) if date_to else today
    else:
        raise HTTPException(422, 'Неизвестный период')
    date_bounds(start.isoformat(),end.isoformat(),zone)
    return start,end,previous


def rows_for_period(db,user_id,start,end,zone):
    # Будущие записи сохраняются в истории, но ещё не являются расходами
    # прошедших календарных дней. Это правило общее для Stats и Insights.
    end = min(end, datetime.now(get_timezone(zone)).date())
    if start > end:
        return []
    _,_,lower,upper=date_bounds(start.isoformat(),end.isoformat(),zone)
    return db.query(Transaction).options(joinedload(Transaction.category)).filter(
        Transaction.user_id==user_id,Transaction.status=='confirmed',Transaction.amount>0,Transaction.amount<=1000000,
        Transaction.transaction_date>=lower,Transaction.transaction_date<upper).all()


def aggregate(rows):
    by_category={}
    total=Decimal(0)
    for row in rows:
        amount=Decimal(row.amount)
        if amount<=0:
            continue
        total+=amount
        cat=row.category
        key=str(row.category_id) if cat else 'other'
        entry=by_category.setdefault(key,{'category_id':str(cat.id) if cat else None,
            'category_name':cat.name if cat else 'Прочее','color':cat.color if cat else '#F7DC6F',
            'icon':cat.icon if cat else 'cube-outline','decimal_total':Decimal(0),'count':0})
        entry['decimal_total']+=amount
        entry['count']+=1
    result=[]
    for entry in sorted(by_category.values(),key=lambda x:x['decimal_total'],reverse=True):
        amount=entry.pop('decimal_total')
        result.append({**entry,'total':money(amount),'percentage':round(float(amount/total*100),2) if total else 0})
    return total,result


def summary(db,user_id,preset=None,date_from=None,date_to=None,timezone='UTC'):
    zone=get_timezone(timezone)
    first=db.query(Transaction).filter(Transaction.user_id==user_id,Transaction.status=='confirmed').order_by(Transaction.transaction_date).first()
    earliest=first.transaction_date.astimezone(zone).date() if first else None
    try:
        start,end,previous=resolve_period(preset,date_from,date_to,timezone,earliest)
    except ValueError:
        raise HTTPException(422,'Некорректная дата')
    rows=rows_for_period(db,user_id,start,end,timezone)
    total,categories=aggregate(rows)
    today=datetime.now(zone).date()
    elapsed=max(0,(min(end,today)-start).days+1)
    average=total/elapsed if elapsed else Decimal(0)
    prev_total=prev_average=change=None
    comparisons=[]
    if previous:
        prev_rows=rows_for_period(db,user_id,*previous,timezone)
        prev_value,prev_categories=aggregate(prev_rows)
        prev_days=(previous[1]-previous[0]).days+1
        prev_total=money(prev_value)
        prev_average=money(prev_value/prev_days)
        if prev_value>0:
            change=round(float((average/(prev_value/prev_days)-1)*100),2)
        old={c['category_id']:c for c in prev_categories}
        new={c['category_id']:c for c in categories}
        for key in old.keys()|new.keys():
            current=Decimal(str(new.get(key,{}).get('total',0)))
            earlier=Decimal(str(old.get(key,{}).get('total',0)))
            comparisons.append({'category_id':key,'category_name':(new.get(key) or old[key])['category_name'],
                'current':money(current),'previous':money(earlier),'change':money(current-earlier),
                'delta_percent':round(float((current/earlier-1)*100),2) if earlier else None})
    monthly=preset in ('year','all') or (end-start).days>93
    values=defaultdict(Decimal)
    for row in rows:
        day=row.transaction_date.astimezone(zone).date()
        if row.amount>0:
            values[day.replace(day=1) if monthly else day]+=Decimal(row.amount)
    point=start.replace(day=1) if monthly else start
    series=[]
    while point<=end:
        series.append({'date':point.isoformat(),'total':money(values[point])})
        point=(point.replace(day=28)+timedelta(days=4)).replace(day=1) if monthly else point+timedelta(days=1)
    count=sum(c['count'] for c in categories)
    return {'period':{'from_date':start.isoformat(),'to_date':end.isoformat()},'total':money(total),
            'transactions_count':count,'average_check':money(total/count) if count else 0,
            'average_daily':money(average),'elapsed_days':elapsed,'by_category':categories,'series':series,
            'previous_total':prev_total,'previous_average_daily':prev_average,
            'delta_percent':change,'comparison_metric':'average_daily',
            'category_comparison':comparisons,'timezone':timezone}
