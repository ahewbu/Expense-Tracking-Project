from datetime import datetime, timezone
from app.models.models import Transaction, Category


def expense(db, account, amount=100, status='pending', when=None):
    user, category, _ = account
    row = Transaction(user_id=user.id, category_id=category.id, amount=amount, status=status,
                      source='manual', transaction_date=when or datetime.now(timezone.utc))
    db.add(row)
    db.commit()
    return row


def test_confirm_uses_final_state(client, db, accounts):
    row = expense(db, accounts[0], amount=0)
    response = client.patch(f'/api/v1/transactions/{row.id}', json={'amount': 250, 'status': 'confirmed'}, headers=accounts[0][2])
    assert response.status_code == 200, response.text
    assert response.json()['status'] == 'confirmed'


def test_foreign_category_rejected_atomically(client, db, accounts):
    row = expense(db, accounts[0])
    response = client.patch(f'/api/v1/transactions/{row.id}', json={'category_id': str(accounts[1][1].id), 'description': 'must not persist'}, headers=accounts[0][2])
    assert response.status_code == 404
    db.refresh(row)
    assert row.category_id == accounts[0][1].id
    assert row.description is None


def test_other_is_not_deletable(client, accounts):
    response = client.delete(f'/api/v1/transactions/categories/{accounts[0][1].id}', headers=accounts[0][2])
    assert response.status_code == 400


def test_deleted_category_not_recreated_by_get(client, db, accounts):
    user, _, headers = accounts[0]
    category = Category(user_id=user.id, name='Спорт', icon='bicycle', color='#6C5CE7')
    db.add(category)
    db.commit()
    assert client.delete(f'/api/v1/transactions/categories/{category.id}', headers=headers).status_code == 204
    assert 'Спорт' not in [c['name'] for c in client.get('/api/v1/transactions/categories', headers=headers).json()]


def test_stats_includes_last_day(client, db, accounts):
    expense(db, accounts[0], status='confirmed', when=datetime(2026, 12, 14, 23, 59, tzinfo=timezone.utc))
    response = client.get('/api/v1/stats/summary?date_from=2026-12-14&date_to=2026-12-14', headers=accounts[0][2])
    assert response.status_code == 200
    assert float(response.json()['total']) == 100


def test_other_user_cannot_modify_expense(client, db, accounts):
    row = expense(db, accounts[0])
    assert client.patch(f'/api/v1/transactions/{row.id}', json={'amount': 200}, headers=accounts[1][2]).status_code == 404
    assert client.delete(f'/api/v1/transactions/{row.id}', headers=accounts[1][2]).status_code == 404


def test_categories_case_insensitive(client, accounts):
    headers = accounts[0][2]
    assert client.post('/api/v1/transactions/categories', json={'name': 'Спорт'}, headers=headers).status_code == 201
    assert client.post('/api/v1/transactions/categories', json={'name': 'спорт'}, headers=headers).status_code in (400,409)


def test_transcribe_requires_authentication(client):
    response = client.post('/api/v1/transactions/transcribe', files={'file': ('voice.m4a', b'not audio', 'audio/m4a')})
    assert response.status_code == 401
