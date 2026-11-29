from app.models.models import Category
import logging

logger = logging.getLogger(__name__)

DEFAULT_CATEGORIES = [
    {"name": "Продукты", "icon": "🛒", "color": "#FF6B6B"},
    {"name": "Рестораны и кафе", "icon": "🍽️", "color": "#FFA07A"},
    {"name": "Транспорт", "icon": "🚗", "color": "#4ECDC4"},
    {"name": "Жильё и ЖКХ", "icon": "🏠", "color": "#45B7D1"},
    {"name": "Связь и интернет", "icon": "📱", "color": "#98D8C8"},
    {"name": "Здоровье", "icon": "💊", "color": "#FFEAA7"},
    {"name": "Страхование", "icon": "🛡️", "color": "#A29BFE"},
    {"name": "Развлечения", "icon": "🎬", "color": "#96CEB4"},
    {"name": "Одежда и обувь", "icon": "👕", "color": "#DDA0DD"},
    {"name": "Красота и уход", "icon": "💄", "color": "#F78FB3"},
    {"name": "Электроника", "icon": "💻", "color": "#74B9FF"},
    {"name": "Дом и ремонт", "icon": "🔧", "color": "#E17055"},
    {"name": "Образование", "icon": "📚", "color": "#FDCB6E"},
    {"name": "Путешествия", "icon": "✈️", "color": "#55EFC4"},
    {"name": "Спорт", "icon": "🏋️", "color": "#00B894"},
    {"name": "Подарки", "icon": "🎁", "color": "#E84393"},
    {"name": "Дети", "icon": "🧸", "color": "#FAB1A0"},
    {"name": "Питомцы", "icon": "🐾", "color": "#FF7675"},
    {"name": "Финансы", "icon": "💳", "color": "#6C5CE7"},
    {"name": "Прочее", "icon": "📦", "color": "#F7DC6F"},
]


def create_default_categories(db, user_id):
    created_count = 0
    for cat_data in DEFAULT_CATEGORIES:
        exists = db.query(Category).filter(
            Category.name == cat_data["name"],
            Category.user_id == user_id
        ).first()
        if not exists:
            db.add(Category(
                name=cat_data["name"],
                user_id=user_id,
                icon=cat_data["icon"],
                color=cat_data["color"],
            ))
            created_count += 1
    if created_count > 0:
        db.commit()
        logger.info(f"Создано {created_count} категорий для пользователя {user_id}")