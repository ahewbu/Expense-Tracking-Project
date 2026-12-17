import os
from datetime import datetime, timedelta
from typing import Optional

import jwt
from passlib.context import CryptContext
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.models import User
from app.core.config import SECRET_KEY
from uuid import UUID

# === НАСТРОЙКИ (читаем из переменных окружения) ===
# Конфигурация проверяется до запуска приложения.

# Проверка длины ключа (минимум 32 символа для HS256)
if len(SECRET_KEY) < 32:
    raise ValueError(
        f"SECRET_KEY слишком короткий ({len(SECRET_KEY)} символов). "
        "Минимум 32 символа. Сгенерируй через: python -c \"import secrets; print(secrets.token_urlsafe(32))\""
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # Токен живёт 7 дней

# === ХЕШИРОВАНИЕ ПАРОЛЕЙ ===
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# === OAUTH2 SCHEME (для кнопки Authorize в Swagger) ===
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Проверяет, совпадает ли пароль с хешем."""
    if len(plain_password.encode('utf-8')) > 72:
        return False
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except (ValueError, TypeError):
        return False


def get_password_hash(password: str) -> str:
    """Хеширует пароль."""
    if len(password.encode('utf-8')) > 72:
        raise ValueError('Пароль должен занимать не более 72 байт UTF-8')
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Создаёт JWT токен."""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    
    to_encode.update({"exp": expire})
    to_encode.setdefault('ver', 0)
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> User:
    """
    Middleware: получает текущего пользователя из JWT токена.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Не удалось проверить учетные данные",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={'require': ['exp', 'sub']})
        user_id = UUID(payload['sub'])
    except (jwt.PyJWTError, ValueError, TypeError, AttributeError):
        raise credentials_exception
    
    user = db.query(User).filter(User.id == user_id).first()
    if user is None or payload.get('ver', 0) != user.token_version:
        raise credentials_exception
    
    return user
