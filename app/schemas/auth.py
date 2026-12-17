from typing import Optional
import re
from pydantic import BaseModel, EmailStr, Field, field_validator
from uuid import UUID

class UserRegister(BaseModel):
    """Схема для регистрации нового пользователя."""
    email: EmailStr = Field(..., description="Email пользователя")
    password: str = Field(..., min_length=8, max_length=100, description="Пароль (мин. 8 символов)")
    full_name: str = Field(..., max_length=150, description="Полное имя")

    @field_validator('full_name')
    @classmethod
    def valid_name(cls, value):
        value = ' '.join(value.split())
        if not value:
            raise ValueError('Введите имя')
        return value

    @field_validator('password')
    @classmethod
    def password_must_be_strong(cls, v: str) -> str:
        if len(v.encode('utf-8')) > 72:
            raise ValueError('Пароль должен занимать не более 72 байт UTF-8')
        if len(v) < 8:
            raise ValueError('Пароль должен содержать минимум 8 символов')
        if not re.search(r'[A-Z]', v):
            raise ValueError('Пароль должен содержать хотя бы одну заглавную букву')
        if not re.search(r'[a-z]', v):
            raise ValueError('Пароль должен содержать хотя бы одну строчную букву')
        if not re.search(r'[0-9]', v):
            raise ValueError('Пароль должен содержать хотя бы одну цифру')
        if not re.search(r'[^A-Za-z0-9]', v):
            raise ValueError('Пароль должен содержать хотя бы один спецсимвол')
        common_passwords = {'qwerty', 'password', '12345678', '11111111', '123456789', 'qwertyuiop'}
        if v.lower() in common_passwords:
            raise ValueError('Пароль слишком распространён, выберите другой')
        return v

class UserLogin(BaseModel):
    """Схема для входа пользователя."""
    email: EmailStr
    password: str

class TokenResponse(BaseModel):
    """Ответ с JWT токеном."""
    access_token: str
    token_type: str = "bearer"

class UserResponse(BaseModel):
    """Информация о пользователе (без пароля!)."""
    id: UUID
    email: str
    full_name: str
    
    class Config:
        from_attributes = True

class UserUpdate(BaseModel):
    """Схема для обновления профиля (PATCH /auth/me)."""
    full_name: Optional[str] = Field(None, max_length=150, description="Новое имя")
    old_password: Optional[str] = Field(None, description="Текущий пароль (нужен для смены)")
    new_password: Optional[str] = Field(None, min_length=8, max_length=100, description="Новый пароль")

    @field_validator('full_name')
    @classmethod
    def valid_name(cls, value):
        if value is None or not value.strip():
            raise ValueError('Введите имя')
        return ' '.join(value.split())

    @field_validator('new_password')
    @classmethod
    def new_password_must_be_strong(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if len(v.encode('utf-8')) > 72:
            raise ValueError('Пароль должен занимать не более 72 байт UTF-8')
        if len(v) < 8:
            raise ValueError('Пароль должен содержать минимум 8 символов')
        if not re.search(r'[A-Z]', v):
            raise ValueError('Пароль должен содержать хотя бы одну заглавную букву')
        if not re.search(r'[a-z]', v):
            raise ValueError('Пароль должен содержать хотя бы одну строчную букву')
        if not re.search(r'[0-9]', v):
            raise ValueError('Пароль должен содержать хотя бы одну цифру')
        if not re.search(r'[^A-Za-z0-9]', v):
            raise ValueError('Пароль должен содержать хотя бы один спецсимвол')
        common_passwords = {'qwerty', 'password', '12345678', '11111111', '123456789', 'qwertyuiop'}
        if v.lower() in common_passwords:
            raise ValueError('Пароль слишком распространён, выберите другой')
        return v
