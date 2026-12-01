from sqlalchemy.orm import Session
from uuid import UUID
from app.models.models import Category

DEFAULT_CATEGORIES = [
    {"name": "Продукты", "icon": "cart", "color": "#FF6B6B"},
    {"name": "Рестораны и кафе", "icon": "fast-food", "color": "#FFA07A"},
    {"name": "Транспорт", "icon": "car", "color": "#4ECDC4"},
    {"name": "Жильё и ЖКХ", "icon": "home", "color": "#45B7D1"},
    {"name": "Связь и интернет", "icon": "wifi", "color": "#98D8C8"},
    {"name": "Здоровье", "icon": "medkit", "color": "#FFEAA7"},
    {"name": "Страхование", "icon": "shield-checkmark", "color": "#A29BFE"},
    {"name": "Развлечения", "icon": "game-controller", "color": "#96CEB4"},
    {"name": "Одежда и обувь", "icon": "shirt", "color": "#DDA0DD"},
    {"name": "Красота и уход", "icon": "sparkles", "color": "#F78FB3"},
    {"name": "Электроника", "icon": "laptop", "color": "#74B9FF"},
    {"name": "Дом и ремонт", "icon": "hammer", "color": "#E17055"},
    {"name": "Образование", "icon": "school", "color": "#FDCB6E"},
    {"name": "Путешествия", "icon": "airplane", "color": "#55EFC4"},
    {"name": "Спорт", "icon": "bicycle", "color": "#00B894"},
    {"name": "Подарки", "icon": "gift", "color": "#E84393"},
    {"name": "Дети", "icon": "happy", "color": "#FAB1A0"},
    {"name": "Питомцы", "icon": "paw", "color": "#FF7675"},
    {"name": "Финансы", "icon": "card", "color": "#6C5CE7"},
    {"name": "Прочее", "icon": "cube-outline", "color": "#F7DC6F"},
]


def ensure_default_categories(db: Session, user_id: UUID) -> None:
    """Досоздаёт отсутствующие дефолтные категории. Идемпотентно."""
    existing_names = {
        c.name for c in db.query(Category).filter(Category.user_id == user_id).all()
    }
    added = False
    for cat in DEFAULT_CATEGORIES:
        if cat["name"] not in existing_names:
            db.add(Category(
                user_id=user_id,
                name=cat["name"],
                icon=cat["icon"],
                color=cat["color"],
            ))
            added = True
    if added:
        db.commit()


def create_default_categories(db: Session, user_id: UUID) -> None:
    """Совместимость со старым вызовом из auth.py."""
    ensure_default_categories(db, user_id)