# scripts/add_default_categories.py
"""
Скрипт для добавления дефолтных категорий существующим пользователям.
Запуск: docker exec -it glenzhik_api python -m scripts.add_default_categories
"""
import sys
import os
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.db import SessionLocal
from app.models.models import User
from app.core.default_categories import create_default_categories

def main():
    db = SessionLocal()
    try:
        users = db.query(User).all()
        print(f"Найдено пользователей: {len(users)}")
        
        for user in users:
            print(f"\nОбработка пользователя: {user.email}")
            create_default_categories(db, user.id)
        
        print("\n✅ Готово! Дефолтные категории добавлены всем пользователям.")
    finally:
        db.close()

if __name__ == "__main__":
    main()