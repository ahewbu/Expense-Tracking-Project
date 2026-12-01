# scripts/create_insights_trap_user.py
"""
Диагностика financial_health: создаёт тестового пользователя с "ловушечными"
данными через API (parse-and-save), чтобы проверить, как система оценит
ситуацию, когда optional >> mandatory.

Сценарий-ловушка:
  Обязательные: ~20 000 RUB (≈30%)  → текущий алгоритм скажет "excellent"
  Опциональные: ~47 000 RUB (≈70%)  → но это перерасход в 2.35 раза!

Запуск: python scripts/create_insights_trap_user.py
"""
import sys
import os
import time

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import httpx

API_URL = "https://expense-tracking-project-production.up.railway.app/api/v1"
TRAP_EMAIL = "trap.insights@example.com"
TRAP_PASSWORD = "TrapPass123!"

# === ФРАЗЫ, КОТОРЫЕ LLM ТОЧНО РАСПОЗНАЕТ В НУЖНЫЕ КАТЕГОРИИ ===
# (проверено на 50-тестовом прогоне)
# Формат: (фраза для parse-and-save, ожидаемая категория, тип)
TRANSACTIONS = [
    # ОБЯЗАТЕЛЬНЫЕ (~20 000 RUB)
    ("оплатил аренду квартиры за 15000 рублей", "Жильё и ЖКХ", "mandatory"),
    ("проездной на метро за 3000", "Транспорт", "mandatory"),
    ("купил продукты в магазине за 2000 рублей", "Продукты", "mandatory"),
    
    # ОПЦИОНАЛЬНЫЕ (~47 000 RUB) — перерасход в 2.35 раза!
    ("ужин в ресторане на двоих за 8000", "Рестораны и кафе", "optional"),
    ("заказал доставку еды за 4000", "Рестораны и кафе", "optional"),
    ("поход в ресторан за 3000 рублей", "Рестораны и кафе", "optional"),
    ("билеты на концерт за 7000", "Развлечения", "optional"),
    ("подписка на нетфликс и игры за 5000", "Развлечения", "optional"),
    ("купил кроссовки за 8000 рублей", "Одежда и обувь", "optional"),
    ("зимняя куртка за 7000", "Одежда и обувь", "optional"),
]


def register(client):
    resp = client.post(f"{API_URL}/auth/register", json={
        "email": TRAP_EMAIL,
        "full_name": "Trap User",
        "password": TRAP_PASSWORD,
    })
    if resp.status_code == 201:
        print("✅ Тестовый пользователь зарегистрирован (20 категорий созданы)")
    elif resp.status_code == 400:
        print("ℹ️  Пользователь уже существует, продолжаем")
    else:
        raise Exception(f"Ошибка регистрации: {resp.status_code} {resp.text}")


def login(client):
    resp = client.post(f"{API_URL}/auth/login", data={
        "username": TRAP_EMAIL,
        "password": TRAP_PASSWORD,
    })
    resp.raise_for_status()
    return resp.json()["access_token"]


def create_transaction(client, token, text):
    """Создаёт транзакцию через parse-and-save и возвращает её ID."""
    resp = client.post(
        f"{API_URL}/transactions/parse-and-save",
        headers={"Authorization": f"Bearer {token}"},
        json={"text": text},
        timeout=30.0,
    )
    if resp.status_code != 201:
        return None, f"HTTP {resp.status_code}: {resp.text[:100]}"
    data = resp.json()
    tx_id = data["transaction"]["id"]
    category = data["transaction"]["category_name"]
    match = data["category_match"]
    return tx_id, {"category": category, "match": match}


def confirm_transaction(client, token, tx_id):
    """Подтверждает транзакцию через PATCH."""
    resp = client.patch(
        f"{API_URL}/transactions/{tx_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"status": "confirmed"},
    )
    return resp.status_code in (200, 204)


def main():
    print("=" * 70)
    print("🧪 ДИАГНОСТИКА ФИНАНСОВОГО ЗДОРОВЬЯ — ТЕСТ-ЛОВУШКА")
    print("=" * 70)
    print()
    print("📐 СЦЕНАРИЙ:")
    print("   Обязательные: ~20 000 RUB (≈30%)")
    print("   Опциональные: ~47 000 RUB (≈70%)")
    print("   Отношение optional/mandatory = 2.35x  (>2 = перерасход!)")
    print()

    with httpx.Client(timeout=30.0) as client:
        # 1. Регистрация и логин
        print("🔑 Регистрация / логин...")
        register(client)
        token = login(client)
        print("✅ Токен получен")
        print()

        # 2. Создаём транзакции
        print("📝 Создание транзакций через parse-and-save...")
        created_ids = []
        failed = []
        
        for text, expected_cat, tx_type in TRANSACTIONS:
            tx_id, result = create_transaction(client, token, text)
            
            if tx_id is None:
                failed.append((text, result))
                print(f"   ❌ {text[:40]:<40} → ОШИБКА: {result}")
                continue
            
            # Проверяем, что LLM правильно категоризировал
            actual_cat = result["category"] if isinstance(result, dict) else result
            if isinstance(result, dict):
                actual_cat = result["category"]
                actual_match = result["match"]
            else:
                actual_cat = "unknown"
                actual_match = "unknown"
            
            ok = actual_cat == expected_cat
            status = "✅" if ok else "⚠️"
            print(f"   {status} {text[:40]:<40} → {actual_cat} ({actual_match})")
            
            if ok:
                created_ids.append((tx_id, tx_type, expected_cat))
            else:
                failed.append((text, f"ожидалось {expected_cat}, получено {actual_cat}"))

        print()
        print(f"✅ Успешно создано: {len(created_ids)}/{len(TRANSACTIONS)}")
        if failed:
            print(f"⚠️  Не удалось: {len(failed)}")
            for text, err in failed:
                print(f"   • {text}: {err}")
        print()

        # 3. Подтверждаем транзакции (иначе insights их не увидит)
        print("✔️  Подтверждаем транзакции (status=confirmed)...")
        confirmed = 0
        for tx_id, tx_type, cat in created_ids:
            if confirm_transaction(client, token, tx_id):
                confirmed += 1
        print(f"   Подтверждено: {confirmed}/{len(created_ids)}")
        print()

        # 4. Считаем фактические суммы
        mand_total = sum(
            amount for (_, _, cat), amount in 
            [(t, {"Жильё и ЖКХ": 15000, "Транспорт": 3000, "Продукты": 2000}.get(t[2], 0))
             for t in TRANSACTIONS if t[2] == "mandatory"]
        )
        opt_total = sum(
            amount for (_, _, cat), amount in 
            [(t, {"Рестораны и кафе": 15000, "Развлечения": 12000, 
                   "Одежда и обувь": 15000}.get(t[2], 0))
             for t in TRANSACTIONS if t[2] == "optional"]
        )
        total = mand_total + opt_total
        
        print("=" * 70)
        print("📊 ОЖИДАЕМЫЕ ЦИФРЫ В БД:")
        print(f"   Обязательные: {mand_total} RUB ({mand_total/total*100:.1f}%)")
        print(f"   Опциональные: {opt_total} RUB ({opt_total/total*100:.1f}%)")
        print(f"   Отношение opt/mand: {opt_total/mand_total:.2f}x")
        print()
        print("🎯 ЧТО МЫ ПРОВЕРЯЕМ В /insights/:")
        print("   1. financial_health.score — сейчас будет 'excellent' (это баг)")
        print("   2. financial_health.explanation — будет позитивным (это баг)")
        print("   3. recommendations — нет совета по накоплениям (это баг)")
        print()
        print("👉 СЛЕДУЮЩИЙ ШАГ:")
        print(f"   1. Залогинься в Swagger как {TRAP_EMAIL}")
        print(f"   2. Пароль: {TRAP_PASSWORD}")
        print(f"   3. Дёрни GET /api/v1/insights/ за текущий месяц")
        print(f"   4. Пришли мне полный JSON-ответ")
        print("=" * 70)


if __name__ == "__main__":
    main()