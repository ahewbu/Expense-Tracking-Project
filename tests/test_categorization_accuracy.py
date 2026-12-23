"""Испытание реального GigaChat в отдельном окружении без записи расходов."""
import argparse
import asyncio
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from app.services.llm_adapter import parse_expense_text
from app.core.default_categories import DEFAULT_CATEGORIES

CASES = [
    ('Кофе 300 рублей', '300', 'Рестораны и кафе', None),
    ('Кофе 300 рублей вчера', '300', 'Рестораны и кафе', -1),
    ('Потратила 1250 рублей на продукты', '1250', 'Продукты', None),
    ('Купил корм для кошки за 500 рублей', '500', 'Питомцы', None),
    ('Погашение кредита 15000 рублей', '15000', 'Финансы', None),
    ('Подписка на нейросеть 500 рублей', '500', 'Прочее', None),
    ('Купил билет за 1250 рублей 50 копеек', '1250.50', 'Транспорт', None),
    ('Книги для учёбы за восемьсот рублей', '800', 'Образование', None),
    ('Бензин 2700 рублей позавчера', '2700', 'Транспорт', -2),
    ('Молоко и хлеб двести рублей', '200', 'Продукты', None),
    ('Оплата интернета 700 рублей', '700', 'Связь и интернет', None),
    ('Аптека 550,50 рублей', '550.50', 'Здоровье', None),
    ('Кроссовки за 4500 рублей', '4500', 'Одежда', None),
    ('Абонемент в спортзал за 2500 рублей', '2500', 'Спорт', None),
    ('Парикмахер 1200 рублей', '1200', 'Красота', None),
    ('Купил ноутбук за 45000', '45000', 'Техника', None),
    ('Подарок маме 3500 рублей', '3500', 'Подарки', None),
    ('Детский сад 5000 рублей', '5000', 'Дети', None),
    ('Кино 700 рублей', '700', 'Развлечения', None),
    ('Кофэ двести п ятьдесят рублей', '250', 'Рестораны и кафе', None),
    ('Обед 450 рублей 5 декабря', '450', 'Рестораны и кафе', '12-05'),
]


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=Path('artifacts/accuracy/text-results.json'))
    parser.add_argument('--reference-date', default=date.today().isoformat())
    arguments = parser.parse_args()
    import os
    if not os.getenv('GIGACHAT_AUTH_KEY'):
        raise SystemExit('BLOCKED: GIGACHAT_AUTH_KEY не настроен. Точность не измерена.')
    from datetime import timedelta
    reference = date.fromisoformat(arguments.reference_date)
    results = []
    cases = [(*case, [], None) for case in CASES] + [
        ('Подписка на нейросеть 500 рублей', '500', 'Подписки', None, ['Подписки'], 'exact'),
        ('Купил фигурку для коллекции за 900 рублей', '900', 'Коллекция', None, ['Коллекция'], 'exact'),
        ('Купил неизвестную штуку за 100 рублей', '100', 'Прочее', None, [], 'unknown'),
    ]
    for phrase, amount, category, day, custom_categories, expected_match in cases:
        december = date(reference.year, 12, 5)
        if december > reference: december = date(reference.year - 1, 12, 5)
        expected_date = reference + timedelta(days=day) if isinstance(day, int) else december if day == '12-05' else reference
        result = await parse_expense_text(phrase, [c['name'] for c in DEFAULT_CATEGORIES] + custom_categories, reference.isoformat())
        match = expected_match or ('suggested' if category == 'Прочее' else 'exact')
        checks = {'amount': result.amount == Decimal(amount), 'date': result.date == expected_date.isoformat(),
                  'category': result.category == category, 'category_match': result.category_match == match}
        results.append({'input': phrase, 'expected': {'amount': amount, 'date': expected_date.isoformat(),
                        'category': category, 'category_match': match}, 'actual': result.model_dump(mode='json'),
                        'checks': checks, 'fully_correct': all(checks.values())})
    metrics = {key: round(sum(row['checks'][key] for row in results) / len(results) * 100, 2) for key in ('amount','date','category','category_match')}
    metrics['fully_correct'] = round(sum(row['fully_correct'] for row in results) / len(results) * 100, 2)
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text(json.dumps({'reference_date': reference.isoformat(), 'kind': 'real_text_only', 'metrics': metrics, 'results': results}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(metrics, ensure_ascii=False))
    if any(value < 85 for value in metrics.values()):
        raise SystemExit(1)


if __name__ == '__main__':
    asyncio.run(main())
