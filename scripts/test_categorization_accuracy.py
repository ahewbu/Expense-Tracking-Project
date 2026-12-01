# scripts/test_categorization_accuracy.py
"""
Автоматический тест точности категоризации.
Запуск: docker exec -it glenzhik_api python -m scripts.test_categorization_accuracy
Цель: точность ≥ 85% (43/50 правильных ответов)
"""
import sys
import os
import json
import httpx
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# === НАСТРОЙКИ ===
API_URL = "https://expense-tracking-project-production.up.railway.app/api/v1"
EMAIL = "annatest@example.com"  # Замени на свой email
PASSWORD = "1234verh"     # Замени на свой пароль

# === ТЕСТОВЫЕ ДАННЫЕ (50 фраз) ===
TEST_CASES = [
    # ПРОДУКТЫ (5)
    {"text": "купил молоко и хлеб в магазине за 300", "expected_category": "Продукты", "expected_match": "exact"},
    {"text": "закупился в пятерочке на 1500", "expected_category": "Продукты", "expected_match": "exact"},
    {"text": "купила овощи и фрукты на рынке за 800", "expected_category": "Продукты", "expected_match": "exact"},
    {"text": "взял мясо и сыр в супермаркете за 500", "expected_category": "Продукты", "expected_match": "exact"},
    {"text": "продукты домой на 2000 рублей", "expected_category": "Продукты", "expected_match": "exact"},
    
    # РЕСТОРАНЫ И КАФЕ (5)
    {"text": "пообедал в кафе за 500", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    {"text": "заказал пиццу с доставкой за 800", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    {"text": "выпил кофе в старбаксе за 350", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    {"text": "ужин в ресторане на двоих за 3000", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    {"text": "взял бургер в макдональдсе за 400", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    
    # ТРАНСПОРТ (5)
    {"text": "такси до работы за 350", "expected_category": "Транспорт", "expected_match": "exact"},
    {"text": "заправил машину на 2000", "expected_category": "Транспорт", "expected_match": "exact"},
    {"text": "проехал на метро за 50 рублей", "expected_category": "Транспорт", "expected_match": "exact"},
    {"text": "оплатил парковку на 200", "expected_category": "Транспорт", "expected_match": "exact"},
    {"text": "бензин на 1500 рублей", "expected_category": "Транспорт", "expected_match": "exact"},
    
    # ЖИЛЬЁ И ЖКХ (4)
    {"text": "оплатил коммуналку за 5000", "expected_category": "Жильё и ЖКХ", "expected_match": "exact"},
    {"text": "квартплата за месяц 8000", "expected_category": "Жильё и ЖКХ", "expected_match": "exact"},
    {"text": "свет и вода за 3000", "expected_category": "Жильё и ЖКХ", "expected_match": "exact"},
    {"text": "аренда квартиры 25000", "expected_category": "Жильё и ЖКХ", "expected_match": "exact"},
    
    # СВЯЗЬ И ИНТЕРНЕТ (3)
    {"text": "оплатил мобильную связь за 500", "expected_category": "Связь и интернет", "expected_match": "exact"},
    {"text": "интернет за месяц 700 рублей", "expected_category": "Связь и интернет", "expected_match": "exact"},
    {"text": "пополнил счет телефона на 300", "expected_category": "Связь и интернет", "expected_match": "exact"},
    
    # ЗДОРОВЬЕ (3)
    {"text": "купил лекарства в аптеке за 800", "expected_category": "Здоровье", "expected_match": "exact"},
    {"text": "прием у врача за 2000", "expected_category": "Здоровье", "expected_match": "exact"},
    {"text": "витамины за 1200 рублей", "expected_category": "Здоровье", "expected_match": "exact"},
    
    # ПИТОМЦЫ (3)
    {"text": "корм для кота за 500", "expected_category": "Питомцы", "expected_match": "exact"},
    {"text": "наполнитель для туалета кошки за 400", "expected_category": "Питомцы", "expected_match": "exact"},
    {"text": "игрушка для собаки за 300", "expected_category": "Питомцы", "expected_match": "exact"},
    
    # ФИНАНСЫ (3)
    {"text": "погасил часть кредита на 15000", "expected_category": "Финансы", "expected_match": "exact"},
    {"text": "оплатил ипотеку 30000", "expected_category": "Финансы", "expected_match": "exact"},
    {"text": "комиссия банка за перевод 150", "expected_category": "Финансы", "expected_match": "exact"},
    
    # РАЗВЛЕЧЕНИЯ (3)
    {"text": "билеты в кино за 1000", "expected_category": "Развлечения", "expected_match": "exact"},
    {"text": "подписка на нетфликс за 500", "expected_category": "Развлечения", "expected_match": "exact"},
    {"text": "игра в стиме за 1500", "expected_category": "Развлечения", "expected_match": "exact"},
    
    # ОДЕЖДА И ОБУВЬ (2)
    {"text": "купил кроссовки за 5000", "expected_category": "Одежда и обувь", "expected_match": "exact"},
    {"text": "зимняя куртка за 12000", "expected_category": "Одежда и обувь", "expected_match": "exact"},
    
    # SUGGESTED (5)
    {"text": "подписка на нейросеть за 1000", "expected_match": "suggested"},
    {"text": "курс по машинному обучению за 5000", "expected_match": "suggested"},
    {"text": "урок английского с репетитором за 1500", "expected_match": "suggested"},
    {"text": "донат стримеру за 300", "expected_match": "suggested"},
    {"text": "пожертвование в благотворительный фонд", "expected_match": "suggested"},
    
    # UNKNOWN (2)
    {"text": "просто гулял в парке", "expected_match": "unknown"},
    {"text": "встретился с другом", "expected_match": "unknown"},
    
    # БЫСТРАЯ РЕЧЬ / ASR ОШИБКИ (4)
    {"text": "купил кофе в старбаксе за 300", "expected_category": "Рестораны и кафе", "expected_match": "exact"},
    {"text": "такси до дома 400р", "expected_category": "Транспорт", "expected_match": "exact"},
    {"text": "продукты в магните на 1500", "expected_category": "Продукты", "expected_match": "exact"},
    {"text": "лекарства в аптеке 600", "expected_category": "Здоровье", "expected_match": "exact"},
]


def get_token():
    """Получает JWT токен для авторизации."""
    response = httpx.post(
        f"{API_URL}/auth/login",
        data={"username": EMAIL, "password": PASSWORD}
    )
    response.raise_for_status()
    return response.json()["access_token"]


def run_test(token, test_case):
    """Прогоняет один тест и возвращает результат."""
    try:
        response = httpx.post(
            f"{API_URL}/transactions/parse-and-save",
            headers={"Authorization": f"Bearer {token}"},
            json={"text": test_case["text"]},
            timeout=30.0  # Увеличиваем таймаут
        )
        
        if response.status_code != 201:
            return {
                "status": "ERROR",
                "text": test_case["text"],
                "expected_category": test_case.get("expected_category", "-"),
                "actual_category": "ERROR",
                "expected_match": test_case.get("expected_match", "-"),
                "actual_match": "ERROR",
                "suggested": None,
                "error": f"HTTP {response.status_code}: {response.text[:100]}"
            }
        
        data = response.json()
        actual_category = data["transaction"]["category_name"]
        actual_match = data["category_match"]
        
        # Проверяем совпадение
        category_ok = True
        match_ok = True
        
        if "expected_category" in test_case:
            category_ok = actual_category == test_case["expected_category"]
        
        if "expected_match" in test_case:
            match_ok = actual_match == test_case["expected_match"]
        
        passed = category_ok and match_ok
        
        return {
            "status": "PASS" if passed else "FAIL",
            "text": test_case["text"],
            "expected_category": test_case.get("expected_category", "-"),
            "actual_category": actual_category,
            "expected_match": test_case.get("expected_match", "-"),
            "actual_match": actual_match,
            "suggested": data.get("suggested_new_category")
        }
    
    except Exception as e:
        return {
            "status": "ERROR",
            "text": test_case["text"],
            "expected_category": test_case.get("expected_category", "-"),
            "actual_category": "ERROR",
            "expected_match": test_case.get("expected_match", "-"),
            "actual_match": "ERROR",
            "suggested": None,
            "error": str(e)[:100]
        }


def main():
    print("=" * 80)
    print("🧪 ТЕСТ ТОЧНОСТИ КАТЕГОРИЗАЦИИ")
    print("=" * 80)
    print(f"Всего тестов: {len(TEST_CASES)}")
    print(f"Целевая точность: ≥ 85% ({int(len(TEST_CASES) * 0.85)}/{len(TEST_CASES)})")
    print()
    
    # Получаем токен
    print("🔑 Получаем токен авторизации...")
    try:
        token = get_token()
        print("✅ Токен получен")
    except Exception as e:
        print(f"❌ Ошибка авторизации: {e}")
        print("Проверьте EMAIL и PASSWORD в настройках скрипта")
        return
    
    # Прогоняем тесты
    results = []
    for i, test_case in enumerate(TEST_CASES, 1):
        result = run_test(token, test_case)
        results.append(result)
        
        # Выводим результат
        status_icon = "✅" if result["status"] == "PASS" else ("⚠️" if result["status"] == "ERROR" else "❌")
        print(f"{status_icon} [{i:2d}/{len(TEST_CASES)}] {test_case['text'][:50]:<50} → {result['actual_category']} ({result['actual_match']})")
        
        if result["status"] == "FAIL":
            print(f"      Ожидалось: {result['expected_category']} ({result['expected_match']})")
            if result.get("suggested"):
                print(f"      Предложено: {result['suggested']}")
        elif result["status"] == "ERROR":
            print(f"      Ошибка: {result.get('error', 'Неизвестная ошибка')}")
    
    # Считаем статистику
    passed = sum(1 for r in results if r["status"] == "PASS")
    failed = sum(1 for r in results if r["status"] == "FAIL")
    accuracy = (passed / len(TEST_CASES)) * 100
    
    # Выводим итог
    print()
    print("=" * 80)
    print("📊 ИТОГОВАЯ СТАТИСТИКА")
    print("=" * 80)
    print(f"✅ Пройдено: {passed}/{len(TEST_CASES)}")
    print(f"❌ Провалено: {failed}/{len(TEST_CASES)}")
    print(f"🎯 Точность: {accuracy:.1f}%")
    print(f"🎯 Цель: ≥ 85%")
    
    if accuracy >= 85:
        print(f"\n🏆 ЦЕЛЬ ДОСТИГНУТА! Точность {accuracy:.1f}% ≥ 85%")
    else:
        print(f"\n⚠ ЦЕЛЬ НЕ ДОСТИГНУТА. Нужно ещё {int(len(TEST_CASES) * 0.85) - passed} правильных ответов.")
    
    # Выводим список проваленных тестов
    if failed > 0:
        print()
        print("=" * 80)
        print("❌ СПИСОК ПРОВАЛЕННЫХ ТЕСТОВ")
        print("=" * 80)
        for r in results:
            if r["status"] == "FAIL":
                print(f"• {r['text']}")
                print(f"  Ожидалось: {r['expected_category']} ({r['expected_match']})")
                print(f"  Получено:  {r['actual_category']} ({r['actual_match']})")
                if r.get("suggested"):
                    print(f"  Предложено: {r['suggested']}")
                print()


if __name__ == "__main__":
    main()