from datetime import datetime, timezone
from decimal import Decimal
import pytest
from app.models.models import Transaction


def seed(db,account,amount,day,status='confirmed',description='Кофе'):
    row=Transaction(user_id=account[0].id,category_id=account[1].id,amount=Decimal(amount),
        transaction_date=datetime(2026,12,day,19,tzinfo=timezone.utc),status=status,description=description,source='manual')
    db.add(row);db.commit()
    return row


def test_full_history_filter_sum_and_csv(client,db,accounts):
    for i in range(7):seed(db,accounts[0],'0.10',14)
    seed(db,accounts[1],'999',14)
    url='/api/v1/transactions/?limit=2&q=Кофе'
    page=client.get(url,headers=accounts[0][2]).json()
    assert len(page['items'])==2
    assert page['total']==7
    assert page['total_amount']==0.7
    following=client.get(url+'&skip=2',headers=accounts[0][2]).json()
    assert {r['id'] for r in page['items']}.isdisjoint(r['id'] for r in following['items'])
    response=client.get('/api/v1/transactions/export?q=Кофе',headers=accounts[0][2])
    assert len(response.text.splitlines())==8
    assert '999' not in response.text


def test_csv_formula_injection(client,db,accounts):
    seed(db,accounts[0],'100',14,description='=HYPERLINK("bad")')
    response=client.get('/api/v1/transactions/export',headers=accounts[0][2])
    assert "'=HYPERLINK" in response.text


def test_foreign_category_filter(client,accounts):
    response=client.get('/api/v1/transactions/',params={'category_ids':str(accounts[1][1].id)},headers=accounts[0][2])
    assert response.status_code==404


def test_timezone_date_boundary_and_zero_days(client,db,accounts):
    seed(db,accounts[0],'0.10',13)
    seed(db,accounts[0],'0.20',14)
    seed(db,accounts[0],'99',14,status='pending')
    response=client.get('/api/v1/stats/summary?date_from=2026-12-13&date_to=2026-12-14&timezone=Europe/Samara',headers=accounts[0][2])
    data=response.json()
    assert data['total']==0.3
    assert sum(Decimal(str(v['total'])) for v in data['series'])==Decimal('0.30')
    assert data['average_daily']==0.15
    assert data['delta_percent'] is None


def test_empty_insights_are_valid_and_cached(client,accounts):
    first=client.get('/api/v1/insights/',headers=accounts[0][2])
    assert first.status_code==200,first.text
    assert first.json()['financial_health']['score']=='unknown'
    assert first.json()['summary']['total']==0
    assert client.get('/api/v1/insights/',headers=accounts[0][2]).json()==first.json()


@pytest.mark.parametrize('url', ['/api/v1/stats/summary?date_from=2026-12-20&date_to=2026-12-01', '/api/v1/transactions/?min_amount=200&max_amount=1'])
def test_invalid_ranges(client,accounts,url):
    assert client.get(url,headers=accounts[0][2]).status_code==422


@pytest.mark.parametrize('zone_name', ['UTC', 'Europe/Samara', 'America/Los_Angeles', 'Pacific/Kiritimati'])
def test_future_legacy_expenses_are_preserved_but_excluded_from_analytics(client, db, accounts, monkeypatch, zone_name):
    from datetime import time, timedelta
    from zoneinfo import ZoneInfo
    from app.services import analytics

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            instant = datetime(2026, 12, 15, 1, tzinfo=timezone.utc)
            return instant.astimezone(tz) if tz else instant.replace(tzinfo=None)

    monkeypatch.setattr(analytics, 'datetime', FrozenDateTime)
    zone = ZoneInfo(zone_name)
    today = FrozenDateTime.now(zone).date()
    for offset, amount in [(-1, '100'), (0, '200'), (1, '900')]:
        db.add(Transaction(user_id=accounts[0][0].id, category_id=accounts[0][1].id,
            amount=Decimal(amount), status='confirmed', source='manual',
            description='Legacy expense', transaction_date=datetime.combine(today + timedelta(days=offset), time(12), zone)))
    db.commit()
    params = {'date_from': (today-timedelta(days=1)).isoformat(),
              'date_to': (today+timedelta(days=1)).isoformat(), 'timezone': zone_name}

    stats = client.get('/api/v1/stats/summary', params=params, headers=accounts[0][2]).json()
    insights = client.get('/api/v1/insights/', params=params, headers=accounts[0][2]).json()

    assert stats['total'] == insights['summary']['total'] == 300
    assert stats['elapsed_days'] == 2
    assert stats['average_daily'] == 150
    assert [point['total'] for point in stats['series']] == [100, 200, 0]
    assert db.query(Transaction).count() == 3
    history = client.get('/api/v1/transactions/', headers=accounts[0][2]).json()
    assert history['total'] == 3

    future_params = {**params, 'date_from': (today+timedelta(days=1)).isoformat()}
    future = client.get('/api/v1/stats/summary', params=future_params, headers=accounts[0][2]).json()
    assert future['total'] == future['average_daily'] == future['elapsed_days'] == 0


def test_all_time_with_only_future_legacy_expenses_returns_empty_statistics(client, db, accounts):
    from datetime import timedelta
    db.add(Transaction(user_id=accounts[0][0].id, category_id=accounts[0][1].id,
        amount=Decimal('300'), status='confirmed', source='manual',
        transaction_date=datetime.now(timezone.utc)+timedelta(days=3)))
    db.commit()

    response = client.get('/api/v1/stats/summary?preset=all', headers=accounts[0][2])

    assert response.status_code == 200, response.text
    assert response.json()['total'] == 0
    assert db.query(Transaction).count() == 1
