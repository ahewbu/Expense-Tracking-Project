"""Ограниченный контекст для рекомендаций и локальные статистические наблюдения."""
import re
from collections import defaultdict, deque
from decimal import Decimal

CONTEXT_LIMIT = 24
DESCRIPTION_LIMIT = 120


def clean_description(value):
    """Минимизация очевидных контактных данных, не полная анонимизация."""
    text = ' '.join((value or '').split())
    text = re.sub(r'https?://\S+|www\.\S+', '[ссылка]', text, flags=re.I)
    text = re.sub(r'[\w.+-]+@[\w.-]+\.[\w-]+', '[контакт]', text)
    text = re.sub(r'(?<!\w)\+?\d(?:[\s().-]*\d){6,}(?!\w)', '[номер]', text)
    return text[:DESCRIPTION_LIMIT]


def build_context(rows, candidates, classify, zone):
    """Только подтверждённые необязательные покупки допустимых категорий.

    По одному крупному расходу из каждой категории за проход; внутри
    категории сначала наиболее крупные, при равенстве — более свежие.
    """
    names = [entry['category'] for entry in candidates]
    allowed = set(names)
    buckets = defaultdict(list)
    for row in rows:
        name = row.category.name if row.category else 'Прочее'
        if (row.status != 'confirmed' or name not in allowed
                or classify(row) != 'optional' or Decimal(row.amount) <= 0):
            continue
        buckets[name].append(row)
    queues = {
        name: deque(sorted(buckets[name], key=lambda r: (
            Decimal(r.amount), r.transaction_date, str(r.id)), reverse=True))
        for name in names
    }
    sample = []
    while len(sample) < CONTEXT_LIMIT:
        before = len(sample)
        for name in names:
            if not queues[name]:
                continue
            row = queues[name].popleft()
            sample.append({
                'category': name,
                'date': row.transaction_date.astimezone(zone).date().isoformat(),
                'amount': float(Decimal(row.amount)),
                'description': clean_description(row.description),
            })
            if len(sample) >= CONTEXT_LIMIT:
                break
        if len(sample) == before:
            break
    return {'categories': candidates, 'transactions': sample,
            'sample_limit': CONTEXT_LIMIT}


def rubles(value):
    number = f'{Decimal(str(value)):,.2f}'.replace(',', ' ').replace('.', ',')
    return number.removesuffix(',00') + ' ₽'


def build_patterns(stats, top, mandatory, optional, health, savings):
    if not stats['transactions_count'] or not stats['total']:
        return [health['explanation']]
    total = Decimal(str(stats['total']))
    result = []
    if top:
        largest = top[0]
        result.append(f'«{largest["name"]}» — крупнейшая категория расходов за выбранный период: '
                      f'{rubles(largest["total"])} ({largest["percentage"]:.0f}% всех трат).')
    result.append(f'На обязательные расходы приходится {mandatory / total * 100:.0f}%, '
                  f'на необязательные — {optional / total * 100:.0f}%.')
    result.append(f'За выбранный период подтверждено {stats["transactions_count"]} расходов. '
                  f'Средняя сумма покупки — {rubles(stats["average_check"])}.')
    if savings > 0:
        result.append(f'Расчётный ориентир сокращения необязательных расходов — '
                      f'{rubles(savings)}. Это оценка, а не гарантированная экономия.')
    if health['score'] == 'unknown':
        result.append(health['explanation'])
    return result
