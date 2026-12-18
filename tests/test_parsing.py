import json
import uuid
from decimal import Decimal
import pytest
from app.services import llm_adapter
from app.services.llm_adapter import parse_json, tls_context
from app.models.models import Transaction


@pytest.mark.parametrize('raw', ['[]', '{bad', '{"amount":NaN}', 'a'*16001])
def test_invalid_llm_json(raw):
    with pytest.raises(ValueError):
        parse_json(raw)


@pytest.mark.asyncio
@pytest.mark.parametrize('category,match,suggested,expected', [
    ('прочее','exact',None,('Прочее','unknown',None)),
    ('спорт','suggested','спорт',('Прочее','suggested','Спорт')),
    ('Спорт','unknown',None,('Прочее','unknown',None)),
    ('Прочее','suggested','Подписки',('Прочее','suggested','Подписки')),
    (' спорт ','exact',None,('Спорт','exact',None)),
    ('Новая','exact',None,('Прочее','suggested','Новая')),
])
async def test_category_contract(monkeypatch, category, match, suggested, expected):
    async def complete(*args, **kwargs):
        return json.dumps({'amount':250,'description':'Покупка','category':category,'category_match':match,'suggested_new_category':suggested})
    monkeypatch.setattr(llm_adapter,'complete',complete)
    result = await llm_adapter.parse_expense_text('Покупка 250', ['Прочее','Спорт'])
    assert (result.category,result.category_match,result.suggested_new_category) == expected


def test_tls_checks_certificates():
    import ssl
    context=tls_context()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname


def test_idempotent_text_retry_and_conflict(client, accounts, db, monkeypatch):
    async def complete(*args,**kwargs):
        return '{"amount":1250.50,"description":"Билет","category":"Прочее","category_match":"unknown","date":"2026-12-14"}'
    monkeypatch.setattr(llm_adapter,'complete',complete)
    payload={'text':'Билет 1250 рублей 50 копеек вчера','client_operation_id':str(uuid.uuid4()),'captured_at':'2026-12-15T00:10:00+04:00','timezone':'Europe/Samara'}
    first=client.post('/api/v1/transactions/parse-and-save',json=payload,headers=accounts[0][2])
    assert first.status_code == 201, first.text
    second=client.post('/api/v1/transactions/parse-and-save',json=payload,headers=accounts[0][2])
    assert first.json() == second.json()
    assert db.query(Transaction).count() == 1
    assert Decimal(str(first.json()['transaction']['amount'])) == Decimal('1250.50')
    payload['text']='Другая покупка 200'
    assert client.post('/api/v1/transactions/parse-and-save',json=payload,headers=accounts[0][2]).status_code == 409


def test_voice_and_text_same_fallback(client, accounts, monkeypatch):
    from app.services import expenses
    async def fail(*args,**kwargs):
        raise ValueError('bad json')
    async def speech(*args): return 'Тест 100'
    monkeypatch.setattr(llm_adapter,'complete',fail)
    monkeypatch.setattr(expenses,'transcribe_audio_async',speech)
    text=client.post('/api/v1/transactions/parse-and-save',json={'text':'Тест 100'},headers=accounts[0][2])
    voice=client.post('/api/v1/transactions/voice',files={'file':('a.m4a',b'fake-audio','audio/m4a')},headers=accounts[0][2])
    assert text.status_code == voice.status_code == 201
    assert text.json()['transaction']['amount'] == voice.json()['amount'] == 0
    assert text.json()['category_match'] == voice.json()['category_match'] == 'unknown'


def test_recognition_does_not_hold_user_row_lock(client,accounts,monkeypatch):
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models.models import User
    user_id=accounts[0][0].id
    async def complete(*args,**kwargs):
        with SessionLocal.begin() as probe:
            probe.execute(select(User).where(User.id==user_id).with_for_update(nowait=True)).scalar_one()
        return '{"amount":100,"description":"Кофе","category":"Прочее","category_match":"unknown"}'
    monkeypatch.setattr(llm_adapter,'complete',complete)
    result=client.post('/api/v1/transactions/parse-and-save',headers=accounts[0][2],json={'text':'Кофе 100'})
    assert result.status_code==201,result.text
    assert result.json()['transaction']['amount']==100


def test_overlapping_retries_create_one_expense(client,accounts,db,monkeypatch):
    import asyncio
    from concurrent.futures import ThreadPoolExecutor
    ready=asyncio.Event()
    calls=0
    async def complete(*args,**kwargs):
        nonlocal calls
        calls+=1
        if calls==2: ready.set()
        await asyncio.wait_for(ready.wait(),timeout=5)
        return '{"amount":100,"description":"Кофе","category":"Прочее","category_match":"unknown"}'
    monkeypatch.setattr(llm_adapter,'complete',complete)
    payload={'text':'Кофе 100','client_operation_id':str(uuid.uuid4())}
    def submit():
        return client.post('/api/v1/transactions/parse-and-save',headers=accounts[0][2],json=payload)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses=list(pool.map(lambda _:submit(),range(2)))
    assert [response.status_code for response in responses]==[201,201]
    assert len({response.json()['transaction']['id'] for response in responses})==1
    assert db.query(Transaction).count()==1


@pytest.mark.parametrize('path',['transcribe','voice'])
@pytest.mark.parametrize('busy',[False,True])
def test_audio_error_contracts(client,accounts,db,monkeypatch,path,busy):
    from fastapi import HTTPException
    from app.api.v1 import transactions as routes
    from app.services import expenses
    async def unavailable(*args,**kwargs):
        if busy: raise HTTPException(503,'Голосовая обработка занята')
        raise ValueError('Речь не обнаружена')
    monkeypatch.setattr(routes,'transcribe_audio_async',unavailable)
    monkeypatch.setattr(expenses,'transcribe_audio_async',unavailable)
    response=client.post('/api/v1/transactions/'+path,headers=accounts[0][2],files={'file':('a.wav',b'qa-audio','audio/wav')})
    assert response.status_code==(503 if busy else 400)
    assert response.json()['detail']==('Голосовая обработка занята' if busy else 'Речь не обнаружена')
    assert db.query(Transaction).count()==0


@pytest.fixture
def completion_response(monkeypatch):
    import httpx
    real_client = httpx.AsyncClient

    def install(body):
        async def token():
            return 'local-test-token'
        transport = httpx.MockTransport(lambda request: httpx.Response(200, json=body))
        monkeypatch.setattr(llm_adapter, 'get_gigachat_token', token)
        monkeypatch.setattr(llm_adapter.httpx, 'AsyncClient', lambda **kwargs: real_client(transport=transport))
    return install


@pytest.mark.asyncio
@pytest.mark.parametrize('body', [
    None, [], {}, {'choices': []}, {'choices': None}, {'choices': [None]},
    {'choices': [{}]}, {'choices': [{'message': None}]},
    {'choices': [{'message': {}}]}, {'choices': [{'message': {'content': None}}]},
    {'choices': [{'message': {'content': []}}]}, {'choices': [{'message': {'content': '  '}}]},
    {'choices': [{'message': {'content': 'x' * 16001}}]},
])
async def test_malformed_completion_envelope_uses_safe_fallback(completion_response, body):
    completion_response(body)

    result = await llm_adapter.parse_expense_text('Кофе 300 рублей', ['Прочее'])

    assert result.amount is None
    assert result.category_match == 'unknown'
    assert result.date is None


@pytest.mark.asyncio
async def test_valid_completion_envelope_preserves_parsed_expense(completion_response):
    completion_response({'choices': [{'message': {'content': json.dumps({
        'amount': 300, 'category': 'Спорт', 'description': 'Абонемент', 'date': '2026-12-14'})}}]})

    result = await llm_adapter.parse_expense_text('Абонемент 300 рублей', ['Прочее', 'Спорт'], '2026-12-15')

    assert result.amount == 300
    assert result.date == '2026-12-14'
    assert result.category_match == 'exact'


def test_empty_completion_choices_create_safe_pending_for_text_and_voice(client, accounts, completion_response, monkeypatch):
    from app.services import expenses
    async def speech(*args):
        return 'Кофе 300 рублей'
    completion_response({'choices': []})
    monkeypatch.setattr(expenses, 'transcribe_audio_async', speech)

    text = client.post('/api/v1/transactions/parse-and-save', json={'text': 'Кофе 300 рублей'}, headers=accounts[0][2])
    voice = client.post('/api/v1/transactions/voice', files={'file': ('voice.m4a', b'fixture', 'audio/m4a')}, headers=accounts[0][2])

    assert text.status_code == voice.status_code == 201
    assert text.json()['transaction']['status'] == voice.json()['status'] == 'pending'
    assert text.json()['transaction']['amount'] == voice.json()['amount'] == 0


def test_empty_completion_choices_leave_insight_metrics_available(client, accounts, db, completion_response):
    from datetime import datetime, timezone
    completion_response({'choices': []})
    for index in range(3):
        db.add(Transaction(user_id=accounts[0][0].id, category_id=accounts[0][1].id,
            amount=Decimal('400'), status='confirmed', source='manual',
            description='Кофе', transaction_date=datetime.now(timezone.utc)))
    db.commit()

    response = client.get('/api/v1/insights/', headers=accounts[0][2])

    assert response.status_code == 200, response.text
    assert response.json()['ai_status'] == 'unavailable'
    assert response.json()['summary']['total'] == 1200


@pytest.mark.parametrize('path', ['parse-and-save', 'voice'])
def test_missing_amount_keeps_known_category_pending(client, accounts, db, monkeypatch, path):
    from app.models.models import Category
    from app.services import expenses
    user, _, headers = accounts[0]
    category = Category(user_id=user.id, name='Одежда', icon='shirt', color='#DDA0DD')
    db.add(category)
    db.commit()
    async def complete(*args, **kwargs):
        return json.dumps({'amount': None, 'description': 'Ботинки', 'category': 'Одежда',
                           'category_match': 'exact', 'suggested_new_category': None, 'date': None})
    async def speech(*args):
        return 'Купила ботинки'
    monkeypatch.setattr(llm_adapter, 'complete', complete)
    monkeypatch.setattr(expenses, 'transcribe_audio_async', speech)
    kwargs = {'json': {'text': 'Купила ботинки'}} if path == 'parse-and-save' else {
        'files': {'file': ('voice.m4a', b'fixture', 'audio/m4a')}}
    response = client.post('/api/v1/transactions/' + path, headers=headers, **kwargs)
    assert response.status_code == 201, response.text
    row = response.json().get('transaction', response.json())
    assert row['amount'] == 0
    assert row['category_name'] == 'Одежда'
    assert row['category_match'] == 'exact'
    assert row['status'] == 'pending'
    assert client.patch('/api/v1/transactions/' + row['id'], headers=headers,
                        json={'status': 'confirmed'}).status_code == 400
