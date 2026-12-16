"""Конфигурация сервера загружается до создания подключений."""
import os
import secrets
from dotenv import load_dotenv

load_dotenv()
ENV = os.getenv('ENV', 'development')
SECRET_KEY = os.getenv('SECRET_KEY', '')
if ENV == 'production' and (len(SECRET_KEY) < 32 or len(set(SECRET_KEY)) < 12 or any(x in SECRET_KEY.lower() for x in ('fallback', 'change-in-production', 'changeme', 'your-secret'))):
    raise RuntimeError('Для production требуется безопасный SECRET_KEY')
if not SECRET_KEY:
    SECRET_KEY = secrets.token_urlsafe(48)
if len(SECRET_KEY) < 32:
    raise RuntimeError('SECRET_KEY должен содержать минимум 32 символа')
