"""Единый атомарный конвейер текстовых и голосовых расходов."""
import hashlib
from decimal import Decimal
import anyio
from datetime import datetime, timezone, timedelta
from fastapi import HTTPException
from app.models.models import User, Category, Transaction
from app.services.llm_adapter import parse_expense_text
from app.services.asr import transcribe_audio_async
from app.services.periods import get_timezone



def serialize_transaction(row):
    category = row.category
    return {
        'id': row.id, 'user_id': row.user_id, 'amount': float(row.amount), 'currency': row.currency,
        'category_id': row.category_id, 'category_name': category.name if category else 'Прочее',
        'category_color': category.color if category else None, 'category_icon': category.icon if category else None,
        'description': row.description, 'source': row.source, 'transaction_date': row.transaction_date,
        'status': row.status, 'created_at': row.created_at, 'category_match': row.category_match,
        'suggested_new_category': row.suggested_new_category,
    }


async def process_expense(db, user, *, text=None, audio=None, operation_id=None, captured_at=None, timezone_name='UTC'):
    user_id = user.id
    zone = get_timezone(timezone_name)
    now = datetime.now(timezone.utc)
    if captured_at and (captured_at.tzinfo is None or captured_at > now + timedelta(minutes=5)):
        raise HTTPException(422, 'captured_at должен содержать часовой пояс и не находиться в будущем')
    reference = (captured_at or now).astimezone(zone)
    digest = hashlib.sha256((audio if audio is not None else text.encode('utf-8')) +
                            f'|{captured_at}|{timezone_name}'.encode()).hexdigest()
    def previous_result():
        if not operation_id:
            return None
        previous = db.query(Transaction).filter(Transaction.user_id == user_id, Transaction.client_operation_id == operation_id).first()
        if previous is None:
            return None
        if previous.request_digest != digest:
            raise HTTPException(409, 'Идентификатор операции уже использован для другого содержимого')
        return serialize_transaction(previous)

    # Чтение использует уже открытое auth-подключение. Внешние вызовы не держат
    # транзакцию, соединение пула или блокировку строки пользователя.
    try:
        previous = previous_result()
        names = [name for (name,) in db.query(Category.name).filter(Category.user_id == user_id).all()]
    finally:
        db.rollback()
    if previous is not None:
        return previous
    if audio is not None:
        text = await transcribe_audio_async(audio)

    parsed = await parse_expense_text(
        text, names, reference.date().isoformat()
    )

    def persist():
        try:
            # После распознавания блокируем только короткую запись и повторно
            # проверяем operation ID. Ожидание блокировки не блокирует event loop.
            owner = db.query(User).filter(User.id == user_id).with_for_update().first()
            if owner is None:
                raise HTTPException(401, 'Учётная запись недоступна')
            previous = previous_result()
            if previous is not None:
                db.rollback()
                return previous
            categories = db.query(Category).filter(Category.user_id == user_id).all()
            category = next((c for c in categories if c.name == parsed.category), None)
            match = parsed.category_match
            if category is None:
                category = next((c for c in categories if c.name == 'Прочее'), None)
                if match == 'exact': match = 'unknown'
            if category is None:
                category = Category(user_id=user_id, name='Прочее', icon='cube-outline', color='#F7DC6F')
                db.add(category)
                db.flush()
            transaction_date = reference
            if parsed.date:
                transaction_date = datetime.combine(datetime.fromisoformat(parsed.date).date(), reference.timetz(), zone)
            row = Transaction(user_id=user_id, amount=parsed.amount if parsed.amount is not None else Decimal("0.00"), currency='RUB', category_id=category.id,
                              description=parsed.description, source='voice' if audio is not None else 'llm',
                              transaction_date=transaction_date, status='pending', client_operation_id=operation_id,
                              request_digest=digest, captured_at=reference, timezone=timezone_name,
                              category_match=match, suggested_new_category=parsed.suggested_new_category)
            db.add(row)
            db.commit()
            db.refresh(row)
            result = serialize_transaction(row)
            db.rollback()
            return result
        except Exception:
            db.rollback()
            raise

    return await anyio.to_thread.run_sync(persist)
