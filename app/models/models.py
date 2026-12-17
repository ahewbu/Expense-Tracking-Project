import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    ForeignKey,
    String,
    Numeric,
    DateTime,
    Date,
    Text,
    func,
    Column,
    UniqueConstraint,
    Index, 
    Integer,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB  
from sqlalchemy.orm import relationship

from app.db import Base


# === МОДЕЛЬ: ПОЛЬЗОВАТЕЛЬ ===
class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(150))
    hashed_password = Column(String(255), nullable=False)
    token_version = Column(Integer, nullable=False, default=0, server_default='0')
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Связи с другими таблицами
    categories = relationship(
        "Category", 
        back_populates="user", 
        cascade="all, delete-orphan"
    )
    transactions = relationship(
        "Transaction", 
        back_populates="user", 
        cascade="all, delete-orphan"
    )


# === МОДЕЛЬ: КАТЕГОРИЯ ===
class Category(Base):
    __tablename__ = "categories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    icon = Column(String(50))
    color = Column(String(7), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index('uq_category_user_name', 'user_id', func.lower(func.trim(name)), unique=True),)

    # Связи
    user = relationship("User", back_populates="categories")
    transactions = relationship("Transaction", back_populates="category")


# === МОДЕЛЬ: ТРАНЗАКЦИЯ ===
class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    amount = Column(Numeric(12, 2), nullable=False)
    currency = Column(String(3), nullable=False, default="RUB")
    category_id = Column(ForeignKey("categories.id", ondelete="SET NULL"), index=True)
    description = Column(Text)
    source = Column(String(20), nullable=False, default="text")
    transaction_date = Column(DateTime(timezone=True), nullable=False, default=func.now(), index=True) 
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    status = Column(String(20), nullable=False, default="pending", index=True) 
    client_operation_id = Column(UUID(as_uuid=True), nullable=True)
    request_digest = Column(String(64), nullable=True)
    captured_at = Column(DateTime(timezone=True), nullable=True)
    timezone = Column(String(100), nullable=False, default='UTC', server_default='UTC')
    category_match = Column(String(20), nullable=True)
    suggested_new_category = Column(String(100), nullable=True)

    # Связи
    user = relationship("User", back_populates="transactions")
    category = relationship("Category", back_populates="transactions")

    # Составные индексы для частых запросов
    __table_args__ = (
        UniqueConstraint('user_id', 'client_operation_id', name='uq_transaction_user_operation'),
        Index('idx_transaction_user_date', 'user_id', 'transaction_date'),
        Index('idx_transaction_user_status_date', 'user_id', 'status', 'transaction_date'),
    )


class InsightsCache(Base):
    __tablename__ = "insights_cache"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date_from = Column(Date, nullable=False)
    date_to = Column(Date, nullable=False)
    insights_data = Column(JSONB, nullable=False)  # Храним весь JSON инсайта
    timezone = Column(String(100), nullable=False, default='UTC', server_default='UTC')
    data_fingerprint = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Уникальный ключ: один кэш на пользователя на период
    __table_args__ = (
        UniqueConstraint('user_id', 'date_from', 'date_to', 'timezone', name='uq_insights_cache_user_period_zone'),
    )
