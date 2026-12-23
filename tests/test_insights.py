"""Проверка реального адаптера GigaChat на искусственных расходах, без БД."""
import asyncio
import json
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from app.services.insights_context import build_context
from app.services.llm_adapter import MODEL, generate_expense_insights_json


async def main():
    expenses = [('Техника', 'Наушники', 15000), ('Техника', 'Компьютерная мышь', 8000),
                ('Путешествия', 'Билет на поезд', 6000), ('Путешествия', 'Отель', 14000),
                ('Игры', 'Компьютерная игра', 7000), ('Рестораны и кафе', 'Ужин в ресторане', 2100),
                ('Развлечения', 'Кино', 400)]
    totals = {}
    rows = []
    for i, (name, description, amount) in enumerate(expenses):
        totals[name] = totals.get(name, 0) + amount
        rows.append(SimpleNamespace(id=i, category=SimpleNamespace(name=name), amount=Decimal(amount),
                                    transaction_date=datetime(2026, 12, i+1, tzinfo=timezone.utc),
                                    status='confirmed', description=description))
    candidates = [{'category': n, 'total': a, 'optional_total': a} for n, a in totals.items()]
    data = build_context(rows, candidates, lambda r: 'optional', timezone.utc)
    optional = sum(totals.values())
    mandatory = 36520
    print('MODEL:', MODEL)
    print('===== CONTEXT =====')
    print(json.dumps(data, ensure_ascii=False, indent=2))
    result = await generate_expense_insights_json(
        total=mandatory+optional, mandatory_total=mandatory, optional_total=optional,
        start_date='2026-12-01', end_date='2026-12-16',
        category_stats_text=json.dumps(data, ensure_ascii=False))
    print('===== PARSED JSON =====')
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    raw = result.get('recommendations')
    if not isinstance(raw, list):
        raise SystemExit('FAIL: recommendations must be a list')
    accepted = set()
    canonical = {' '.join(n.split()).casefold(): n for n in totals}
    for rec in raw[:12]:
        name = rec.get('category') if isinstance(rec, dict) else None
        text = rec.get('text') if isinstance(rec, dict) else None
        name = canonical.get(' '.join(name.split()).casefold()) if isinstance(name, str) else None
        if (name and name not in accepted and isinstance(text, str) and text.strip()
                and len(text) <= 500 and not any(c.isdigit() for c in text)):
            accepted.add(name)
            print('PASSED:', name)
        else:
            print('REJECTED:', rec)
        if len(accepted) == 4:
            break
    print(f'received={len(raw)} accepted={len(accepted)}')
    if not accepted:
        raise SystemExit('FAIL: no accepted recommendations for this fixture')


if __name__ == '__main__':
    asyncio.run(main())
