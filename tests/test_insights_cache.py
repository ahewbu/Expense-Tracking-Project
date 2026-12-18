from datetime import datetime, timedelta, timezone
from decimal import Decimal
import pytest
from app.models.models import Category, Transaction, InsightsCache
from app.services import insights


def seed(db,account):
    for amount in (Decimal('1000'),Decimal('1000'),Decimal('1000')):
        db.add(Transaction(user_id=account[0].id,category_id=account[1].id,amount=amount,
                           transaction_date=datetime.now(timezone.utc),status='confirmed',source='manual',description='Тест'))
    db.commit()


def test_expired_cache_is_updated_without_unique_conflict(client,db,accounts,monkeypatch):
    async def advice(**kwargs): return {'recommendations': []}
    monkeypatch.setattr(insights,'generate_expense_insights_json',advice)
    seed(db,accounts[0])
    response=client.get('/api/v1/insights/',headers=accounts[0][2])
    assert response.status_code==200
    cache=db.query(InsightsCache).one()
    cache.created_at=datetime.utcnow()-timedelta(days=2);db.commit()
    assert client.get('/api/v1/insights/',headers=accounts[0][2]).status_code==200
    assert db.query(InsightsCache).count()==1


def test_recommendations_have_server_calculated_bounds(client,db,accounts,monkeypatch):
    async def advice(**kwargs):
        return {'recommendations': [{'category':'Прочее','text':'Проверьте необязательные покупки','suggested':-10000,'savings':999999},
                                   {'category':'Прочее','text':'Повтор'},
                                   {'category':'Чужая','text':'Некорректная категория'}]}
    monkeypatch.setattr(insights,'generate_expense_insights_json',advice)
    seed(db,accounts[0])
    response=client.get('/api/v1/insights/',headers=accounts[0][2])
    assert response.status_code==200,response.text
    result=response.json()
    assert len(result['recommendations'])==1
    rec=result['recommendations'][0]
    assert 0<=rec['savings']<=rec['current']
    assert rec['suggested']>=0
    assert rec['savings']+rec['suggested']==rec['current']


def test_mutations_keep_cache_and_only_confirmed_data_marks_stale(client,db,accounts,monkeypatch):
    calls=[]
    async def advice(**kwargs):
        calls.append(kwargs)
        return {'recommendations':[{'category':'Прочее','text':'Сравнивайте цены'}]}
    monkeypatch.setattr(insights,'generate_expense_insights_json',advice)
    user, category, headers=accounts[0]
    seed(db,accounts[0])
    first=client.get('/api/v1/insights/',headers=headers).json()
    assert len(calls)==1 and first['recommendations']
    response=client.post('/api/v1/transactions/',headers=headers,json={
        'category_id':str(category.id),'amount':1000,'description':'Черновик'})
    assert response.status_code==201,response.text
    row_id=response.json()['id']
    response=client.patch('/api/v1/transactions/'+row_id,headers=headers,json={'amount':2000})
    assert response.status_code==200
    snapshot=client.get('/api/v1/insights/snapshot',headers=headers).json()
    assert snapshot['summary']['total']==3000 and not snapshot['recommendations_stale']
    assert len(calls)==1
    assert client.patch('/api/v1/transactions/'+row_id,headers=headers,json={'status':'confirmed'}).status_code==200
    snapshot=client.get('/api/v1/insights/snapshot',headers=headers).json()
    assert snapshot['summary']['total']==5000 and snapshot['recommendations_stale']
    assert snapshot['recommendations']==first['recommendations']
    assert len(calls)==1
    assert client.delete('/api/v1/transactions/'+row_id,headers=headers).status_code==204
    snapshot=client.get('/api/v1/insights/snapshot',headers=headers).json()
    assert snapshot['summary']['total']==3000 and not snapshot['recommendations_stale']
    assert db.query(InsightsCache).count()==1
    assert len(calls)==1


def test_category_cosmetic_edit_does_not_invalidate_cache(client,db,accounts,monkeypatch):
    async def advice(**kwargs): return {'recommendations': []}
    monkeypatch.setattr(insights,'generate_expense_insights_json',advice)
    seed(db,accounts[0])
    assert client.get('/api/v1/insights/',headers=accounts[0][2]).status_code==200
    assert db.query(InsightsCache).count()==1
    response=client.patch('/api/v1/transactions/categories/'+str(accounts[0][1].id),headers=accounts[0][2],json={'name':'Прочее','color':'#10B981'})
    assert response.status_code==200
    assert db.query(InsightsCache).count()==1
    assert not client.get('/api/v1/insights/snapshot',headers=accounts[0][2]).json()['recommendations_stale']


def test_snapshot_never_generates_and_cache_is_user_scoped(client,db,accounts,monkeypatch):
    calls=[]
    async def advice(**kwargs):
        calls.append(kwargs)
        return {'recommendations':[{'category':'Прочее','text':'Сравнивайте цены'}]}
    monkeypatch.setattr(insights,'generate_expense_insights_json',advice)
    for account in accounts: seed(db,account)
    for account in accounts:
        data=client.get('/api/v1/insights/snapshot',headers=account[2]).json()
        assert data['ai_status']=='not_generated' and not data['recommendations']
    assert not calls
    assert client.get('/api/v1/insights/',headers=accounts[0][2]).json()['recommendations']
    second=client.get('/api/v1/insights/snapshot',headers=accounts[1][2]).json()
    assert second['ai_status']=='not_generated' and not second['recommendations']
    assert len(calls)==1
