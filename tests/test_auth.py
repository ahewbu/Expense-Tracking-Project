import jwt
import pytest
from datetime import datetime, timedelta, timezone
from app.core.security import SECRET_KEY, ALGORITHM, get_password_hash, verify_password


@pytest.mark.parametrize('password', ['short', 'abcdefgh', 'ABCDEFGH1!', 'abcdefgh1!', 'Password!', 'A1!' + 'я' * 36])
def test_invalid_passwords(client, password):
    assert client.post('/api/v1/auth/register', json={'email':'new@example.org', 'full_name':'Имя', 'password':password}).status_code == 422


def test_register_defaults_and_case_insensitive_login(client):
    response = client.post('/api/v1/auth/register', json={'email':'New@example.org','full_name':'Имя','password':'Strong!123'})
    assert response.status_code == 201
    token = client.post('/api/v1/auth/login', data={'username':'NEW@example.org','password':'Strong!123'}).json()['access_token']
    rows = client.get('/api/v1/transactions/categories', headers={'Authorization': f'Bearer {token}'}).json()
    assert len(rows) == 20
    assert len({c['name'] for c in rows}) == 20


def test_password_change_invalidates_sessions(client, accounts):
    headers = accounts[0][2]
    assert client.patch('/api/v1/auth/me', headers=headers, json={'old_password':'wrong','new_password':'Another!123'}).status_code == 401
    assert client.patch('/api/v1/auth/me', headers=headers, json={'old_password':'Strong!123','new_password':'Another!123'}).status_code == 200
    assert client.get('/api/v1/auth/me', headers=headers).status_code == 401
    assert client.post('/api/v1/auth/login', data={'username':accounts[0][0].email, 'password':'Another!123'}).status_code == 200


@pytest.mark.parametrize('claims', [{'sub':'invalid-id'}, {'sub':'invalid-id', 'exp':0}, {'sub':'invalid-id','exp':4102444800}])
def test_invalid_claims(client, claims):
    token = jwt.encode(claims, SECRET_KEY, algorithm=ALGORITHM)
    assert client.get('/api/v1/auth/me', headers={'Authorization':f'Bearer {token}'}).status_code == 401


def test_logout_revokes_token(client, accounts):
    headers=accounts[0][2]
    assert client.post('/api/v1/auth/logout', headers=headers).status_code == 204
    assert client.get('/api/v1/auth/me', headers=headers).status_code == 401


@pytest.mark.parametrize('kind',['malformed','unsigned','wrong_signature','expired'])
def test_untrusted_tokens_are_rejected(client,accounts,kind):
    claims={'sub':str(accounts[0][0].id),'exp':datetime.now(timezone.utc)+timedelta(minutes=1)}
    if kind=='malformed': token='not-a-jwt'
    elif kind=='unsigned': token=jwt.encode(claims,'',algorithm='none')
    elif kind=='wrong_signature': token=jwt.encode(claims,'different-signing-key-with-at-least-32-characters',algorithm=ALGORITHM)
    else:
        claims['exp']=datetime.now(timezone.utc)-timedelta(seconds=1)
        token=jwt.encode(claims,SECRET_KEY,algorithm=ALGORITHM)
    assert client.get('/api/v1/auth/me',headers={'Authorization':f'Bearer {token}'}).status_code==401


def test_password_not_silently_truncated():
    with pytest.raises(ValueError):
        get_password_hash('A1!'+'я'*36)
    assert not verify_password('A1!'+'я'*36, get_password_hash('Strong!123'))
