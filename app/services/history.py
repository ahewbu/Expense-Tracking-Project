"""Общие фильтры полной истории и безопасный CSV."""
import csv
import io
from decimal import Decimal
from fastapi import HTTPException, Query
from sqlalchemy import func
from app.models.models import Transaction, Category
from app.services.periods import date_bounds


def history_filters(q: str = Query('', max_length=100), category_ids: list[str] = Query(default=[]),
                    min_amount: Decimal | None = Query(None, ge=0), max_amount: Decimal | None = Query(None, ge=0),
                    date_from: str | None = None, date_to: str | None = None, timezone: str = 'UTC',
                    status: str | None = Query(None, pattern='^(pending|confirmed|rejected)$')):
    if min_amount is not None and max_amount is not None and min_amount > max_amount:
        raise HTTPException(422, 'Минимальная сумма больше максимальной')
    return locals()


def filtered_history(db, user_id, options):
    query = db.query(Transaction).filter(Transaction.user_id == user_id)
    if options['q']:
        query = query.filter(Transaction.description.icontains(options['q'], autoescape=True))
    ids = options['category_ids']
    if ids:
        from uuid import UUID
        try:
            ids = {UUID(value) for value in ids}
        except ValueError:
            raise HTTPException(422, 'Некорректный идентификатор категории')
        owned = {row.id for row in db.query(Category.id).filter(Category.user_id == user_id, Category.id.in_(ids))}
        if owned != ids:
            raise HTTPException(404, 'Категория не найдена')
        query = query.filter(Transaction.category_id.in_(ids))
    for key, operator in (('min_amount', Transaction.amount.__ge__), ('max_amount', Transaction.amount.__le__)):
        if options[key] is not None:
            query = query.filter(operator(options[key]))
    _, _, lower, upper = date_bounds(options['date_from'], options['date_to'], options['timezone'])
    if lower:
        query = query.filter(Transaction.transaction_date >= lower)
    if upper:
        query = query.filter(Transaction.transaction_date < upper)
    if options['status']:
        query = query.filter(Transaction.status == options['status'])
    return query


def csv_cell(value):
    value = str(value or '')
    if value.lstrip().startswith(('=', '+', '-', '@', '\t', '\r', '\n')):
        value = "'" + value
    return value


def export_csv(rows):
    output = io.StringIO(newline='')
    writer = csv.writer(output, delimiter=';')
    writer.writerow(['Дата', 'Описание', 'Категория', 'Сумма', 'Валюта', 'Статус'])
    for row in rows:
        writer.writerow([row.transaction_date.isoformat(), csv_cell(row.description),
                         csv_cell(row.category.name if row.category else 'Прочее'), str(row.amount),
                         row.currency, row.status])
    return '\ufeff' + output.getvalue()
