"""Текущая статистика и независимый кэш рекомендаций GigaChat."""
import asyncio
import hashlib
import json
import logging
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import httpx
from sqlalchemy.dialects.postgresql import insert
from app.models.models import InsightsCache
from app.services.analytics import aggregate, summary, rows_for_period, money
from app.services.llm_adapter import MODEL, generate_expense_insights_json
from app.services.insights_context import build_context, build_patterns
from app.services.periods import date_bounds, get_timezone

logger = logging.getLogger(__name__)
CACHE_VERSION = 'insights-v4-independent'
CACHE_TTL = timedelta(hours=24)
PROMPT_PATH = Path(__file__).resolve().parents[1] / 'prompts' / 'insights_analyzer_v1.txt'
# Includes the actual prompt, not just its filename. Restart API after prompt edits.

def analysis_key():
    return hashlib.sha256(json.dumps([CACHE_VERSION, MODEL,
        hashlib.sha256(PROMPT_PATH.read_bytes()).hexdigest()]).encode()).hexdigest()


def fingerprint(rows, key=None):
    source = sorted((str(r.id), str(r.amount), str(r.transaction_date), r.description,
                     str(r.category_id), r.category.name if r.category else None)
                    for r in rows)
    return hashlib.sha256(json.dumps([key or analysis_key(), source], ensure_ascii=False).encode()).hexdigest()


# Per-period locks coalesce concurrent generation within one API process.
# No locks for snapshot requests; unused lock entries are removed.
_locks = {}

@asynccontextmanager
async def generation_lock(key):
    entry = _locks.setdefault(key, [asyncio.Lock(), 0])
    entry[1] += 1
    waited = entry[0].locked()
    try:
        async with entry[0]:
            yield waited
    finally:
        entry[1] -= 1
        if not entry[1]:
            _locks.pop(key, None)


def cache_state(cached, stamp, key, now):
    if not cached or not isinstance(cached.insights_data, dict):
        return 'missing'
    payload = cached.insights_data
    if payload.get('analysis_key') != key or payload.get('ai_status') != 'available':
        return 'missing'
    if cached.data_fingerprint == stamp and cached.created_at and cached.created_at > now - CACHE_TTL:
        return 'current'
    return 'stale'


def validate_recommendations(raw, categories, eligible_by_name, candidates):
    if not isinstance(raw, list):
        raise ValueError('recommendations must be a list')
    recommendations, seen = [], set()
    canonical = {' '.join(c['category'].split()).casefold(): c['category'] for c in candidates}
    for rec in raw[:12]:
        if not isinstance(rec, dict) or not isinstance(rec.get('category'), str):
            continue
        name = canonical.get(' '.join(rec['category'].split()).casefold())
        text = rec.get('text')
        if (name is None or name in seen or not isinstance(text, str) or not text.strip()
                or len(text) > 500 or any(c.isdigit() for c in text)):
            continue
        actual = Decimal(str(categories[name]['total']))
        saving = min(actual, (eligible_by_name[name] * Decimal('.15')).quantize(Decimal('.01')))
        if saving <= 0:
            continue
        seen.add(name)
        recommendations.append({'category': name, 'current': money(actual),
            'suggested': money(actual-saving), 'savings': money(saving), 'text': text.strip()})
        if len(recommendations) == 4:
            break
    return recommendations


def calculate_snapshot(db, user_id, start, end, zone, classify, calculate_health):
    first, last, _, _ = date_bounds(start, end, zone)
    rows = rows_for_period(db, user_id, first, last, zone)
    # Use the same row set for statistics, fingerprint and context.
    total, by_category = aggregate(rows)
    count = sum(c['count'] for c in by_category)
    stats = {'period': {'from_date': first.isoformat(), 'to_date': last.isoformat()},
             'total': money(total), 'by_category': by_category, 'transactions_count': count,
             'average_check': money(total/count) if count else 0}
    mandatory = sum((Decimal(r.amount) for r in rows if classify(r) == 'mandatory'), Decimal(0))
    optional = max(Decimal(0), total-mandatory)
    enough = count >= 3 and total >= 1000
    health = calculate_health(float(mandatory/total) if total else 0, float(optional/total) if total else 0)
    display = {'excellent':'Баланс','good':'Баланс','normal':'Баланс','warning':'Дисбаланс','critical':'Критический перекос'}
    health['label'] = display.get(health['score'], 'Недостаточно данных')
    if not enough:
        health = {'score':'unknown', 'label':'Недостаточно данных',
                  'explanation':'Добавьте минимум три подтверждённых расхода на общую сумму от 1000 ₽.'}
    top = [{'name':c['category_name'],'total':c['total'],'percentage':c['percentage'],
            'icon':c['icon'],'color':c['color'],
            'type':'mandatory' if all(classify(r)=='mandatory' for r in rows if str(r.category_id)==c['category_id']) else 'optional'}
           for c in by_category[:5]]
    eligible_by_name = defaultdict(Decimal)
    for row in rows:
        if classify(row) == 'optional':
            eligible_by_name[row.category.name if row.category else 'Прочее'] += Decimal(row.amount)
    categories = {c['category_name']: c for c in by_category}
    candidates = [{'category':name,'total':categories[name]['total'],'optional_total':money(amount)}
                  for name, amount in sorted(eligible_by_name.items(), key=lambda item:item[1], reverse=True)
                  if name in categories and (amount * Decimal('.15')).quantize(Decimal('.01')) > 0]
    result = {'period':stats['period'],'summary':{'total':stats['total'],'transactions_count':count,
        'average_check':stats['average_check'],'mandatory_total':money(mandatory),'optional_total':money(optional),
        'mandatory_ratio':round(float(mandatory/total*100),2) if total else 0,
        'optional_ratio':round(float(optional/total*100),2) if total else 0},
        'financial_health':health,'category_comparison':summary(db,user_id,'month',timezone=zone)['category_comparison'],
        'top_categories':top,'patterns':build_patterns(stats,top,mandatory,optional,health,Decimal(0)),
        'recommendations':[], 'savings_potential':{'total':0,'percentage':0,
            'text':'Оценка возможного сокращения необязательных расходов за выбранный период.'},
        'savings_advice':{'monthly_goal':0,'percentage_of_expenses':0,
            'text':'Для оценки накоплений нужны сведения о доходах.'},
        'ai_status':'not_generated' if enough and candidates else 'available' if enough else 'insufficient_data',
        'recommendations_stale':False, 'recommendations_generated_at':None}
    return result, rows, first, last, categories, eligible_by_name, candidates


def attach_recommendations(result, recommendations, potential, generated_at, stale=False, unavailable=False):
    result.update(recommendations=recommendations, savings_potential=potential,
                  recommendations_generated_at=generated_at, recommendations_stale=stale,
                  ai_status='unavailable' if unavailable else 'available')
    # Historical savings must not appear as a current statistical observation.
    if not stale and potential['total'] > 0:
        from app.services.insights_context import rubles
        result['patterns'].append('Расчётный ориентир сокращения необязательных расходов — '
                                  f'{rubles(potential["total"])}. Это оценка, а не гарантированная экономия.')
    return result


def attach_cached(result, cached, state, unavailable=False):
    payload = cached.insights_data
    return attach_recommendations(result, payload['recommendations'], payload['savings_potential'],
        cached.created_at.isoformat() + 'Z' if cached.created_at else None,
        stale=state == 'stale' or unavailable, unavailable=unavailable)


async def _analyze(db, user_id, start, end, zone, classify, calculate_health, generate, force_refresh):
    key = analysis_key()
    result, rows, first, last, categories, eligible, candidates = calculate_snapshot(
        db, user_id, start, end, zone, classify, calculate_health)
    stamp = fingerprint(rows, key)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    cached = db.query(InsightsCache).filter(InsightsCache.user_id==user_id, InsightsCache.date_from==first,
        InsightsCache.date_to==last, InsightsCache.timezone==zone).first()
    state = cache_state(cached, stamp, key, now)
    # No AI request or obsolete financial advice when there are no eligible expenses.
    if result['ai_status'] != 'not_generated':
        return result
    if state == 'current' and not force_refresh:
        return attach_cached(result, cached, state)
    if not generate:
        return attach_cached(result, cached, state) if state == 'stale' else result
    context = build_context(rows, candidates, classify, get_timezone(zone))
    # Release the DB connection for network I/O.
    db.rollback()
    try:
        llm = await generate_expense_insights_json(total=result['summary']['total'],
            mandatory_total=result['summary']['mandatory_total'], optional_total=result['summary']['optional_total'],
            start_date=first.isoformat(), end_date=last.isoformat(), category_stats_text=json.dumps(context, ensure_ascii=False))
        raw = llm.get('recommendations')
        recommendations = validate_recommendations(raw, categories, eligible, candidates)
        logger.info('insights_generation received=%d accepted=%d', len(raw), len(recommendations))
        if raw and not recommendations:
            raise ValueError('all recommendations rejected')
    except (ValueError, TypeError, KeyError, AttributeError, httpx.HTTPError, OSError) as exc:
        logger.warning('insights_generation_failed type=%s status=%s', type(exc).__name__,
                       exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None)
        # Re-read current statistics; retain only compatible last successful advice.
        fallback = await _analyze(db,user_id,start,end,zone,classify,calculate_health,False,False)
        if fallback['ai_status'] != 'insufficient_data' and (fallback['ai_status'] != 'available' or fallback['recommendations_generated_at']):
            fallback['ai_status'] = 'unavailable'
            fallback['recommendations_stale'] = bool(fallback['recommendations_generated_at'])
            if fallback['recommendations_stale']:
                fallback['patterns'] = [p for p in fallback['patterns'] if not p.startswith('Расчётный ориентир сокращения')]
        return fallback
    # Do not publish or cache analysis of a row set changed during the AI request.
    fresh = rows_for_period(db,user_id,first,last,zone)
    if fingerprint(fresh, key) != stamp:
        logger.info('insights_generation_discarded reason=data_changed')
        return await _analyze(db,user_id,start,end,zone,classify,calculate_health,False,False)
    savings = sum((Decimal(str(r['savings'])) for r in recommendations), Decimal(0))
    total = Decimal(str(result['summary']['total']))
    potential = {'total':money(savings),'percentage':round(float(savings/total*100),2) if total else 0,
                 'text':'Оценка возможного сокращения необязательных расходов за выбранный период.'}
    completed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    attach_recommendations(result, recommendations, potential, completed_at.isoformat()+'Z')
    # Cache even a valid empty response, but never a failed response.
    values = {'user_id':user_id,'date_from':first,'date_to':last,'timezone':zone,
              'data_fingerprint':stamp,'insights_data':{**result,'analysis_key':key},'created_at':completed_at}
    statement = insert(InsightsCache).values(**values)
    db.execute(statement.on_conflict_do_update(constraint='uq_insights_cache_user_period_zone',
        set_={k:v for k,v in values.items() if k not in ('user_id','date_from','date_to','timezone')}))
    db.commit()
    return result


async def analyze(db,user_id,start,end,zone,classify,calculate_health,force_refresh=False,generate=True):
    if not generate:
        return await _analyze(db,user_id,start,end,zone,classify,calculate_health,False,False)
    # Release the session's read transaction before potentially waiting on another request.
    db.rollback()
    async with generation_lock((str(user_id),start,end,zone)) as waited:
        return await _analyze(db,user_id,start,end,zone,classify,calculate_health,True,force_refresh and not waited)
