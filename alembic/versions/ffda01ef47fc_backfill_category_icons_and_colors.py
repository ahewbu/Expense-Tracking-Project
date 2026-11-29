"""backfill category icons and colors

Revision ID: ffda01ef47fc
Revises: 1fc771777b6c
Create Date: 2026-11-29 20:54:15.405444

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'ffda01ef47fc'
down_revision: Union[str, None] = '1fc771777b6c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PALETTE = {
    # 20 базовых категорий
    "Продукты": ("🛒", "#FF6B6B"),
    "Рестораны и кафе": ("🍽️", "#FFA07A"),
    "Транспорт": ("🚗", "#4ECDC4"),
    "Жильё и ЖКХ": ("🏠", "#45B7D1"),
    "Связь и интернет": ("📱", "#98D8C8"),
    "Здоровье": ("💊", "#FFEAA7"),
    "Страхование": ("🛡️", "#A29BFE"),
    "Развлечения": ("🎬", "#96CEB4"),
    "Одежда и обувь": ("👕", "#DDA0DD"),
    "Красота и уход": ("💄", "#F78FB3"),
    "Электроника": ("💻", "#74B9FF"),
    "Дом и ремонт": ("🔧", "#E17055"),
    "Образование": ("📚", "#FDCB6E"),
    "Путешествия": ("✈️", "#55EFC4"),
    "Спорт": ("🏋️", "#00B894"),
    "Подарки": ("🎁", "#E84393"),
    "Дети": ("🧸", "#FAB1A0"),
    "Питомцы": ("🐾", "#FF7675"),
    "Финансы": ("💳", "#6C5CE7"),
    "Прочее": ("📦", "#F7DC6F"),
    # Легаси-имена из старой восьмёрки (на всякий случай)
    "Еда": ("🍔", "#FF6B6B"),
    "Жилье": ("🏠", "#45B7D1"),
    "Одежда": ("👕", "#DDA0DD"),
    "Связь": ("📱", "#98D8C8"),
}


def upgrade() -> None:
    bind = op.get_bind()
    for name, (icon, color) in PALETTE.items():
        bind.execute(
            sa.text(
                "UPDATE categories "
                "SET icon = COALESCE(NULLIF(icon, ''), :icon), "
                "    color = COALESCE(NULLIF(color, ''), :color) "
                "WHERE name = :name"
            ),
            {"icon": icon, "color": color, "name": name},
        )


def downgrade() -> None:
    # Данные не откатываем: заполненные иконки/цвета безопасно оставить
    pass