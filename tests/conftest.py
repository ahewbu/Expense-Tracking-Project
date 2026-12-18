import os
import sys
import types
import uuid

import pytest

# Только изолированная локальная база. Никаких production URL и вызовов LLM.
os.environ['DATABASE_URL'] = os.environ.get('TEST_DATABASE_URL', 'postgresql+psycopg://expense_test:local-test-only@127.0.0.1:55439/expense_test')
os.environ['SECRET_KEY'] = 'isolated-test-key-with-more-than-32-characters'
os.environ['ENV'] = 'test'
from sqlalchemy.engine import make_url
test_target=make_url(os.environ['DATABASE_URL'])
if test_target.host!='127.0.0.1' or test_target.port!=55439 or test_target.database!='expense_test':
    raise RuntimeError('Тесты допускаются только в expense_test')
try:
    import faster_whisper
except ImportError:
    whisper_stub = types.ModuleType('faster_whisper')
    whisper_stub.WhisperModel = None
    sys.modules['faster_whisper'] = whisper_stub

from fastapi.testclient import TestClient
from app.main import app
from app.db import Base, engine, SessionLocal
from app.models.models import User, Category
from app.core.security import get_password_hash, create_access_token
from app.core.rate_limiter import limiter


@pytest.fixture
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as session:
        yield session


@pytest.fixture
def client(db):
    limiter.enabled = False
    with TestClient(app) as client:
        yield client
    limiter.enabled = True


@pytest.fixture
def accounts(db):
    result = []
    for i in range(2):
        user = User(id=uuid.uuid4(), email=f'user{i}@example.org', full_name=f'User {i}', hashed_password=get_password_hash('Strong!123'))
        db.add(user)
        db.flush()
        category = Category(id=uuid.uuid4(), user_id=user.id, name='Прочее', icon='cube-outline', color='#6C5CE7')
        db.add(category)
        db.commit()
        token = create_access_token({'sub': str(user.id)})
        result.append((user, category, {'Authorization': f'Bearer {token}'}))
    return result
