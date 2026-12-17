"""Нормализация категорий с сохранением связанных расходов.

Revision ID: a01_category_integrity
Revises: f6d3c6c73dc6
"""
from alembic import op
import sqlalchemy as sa

revision = 'a01_category_integrity'
down_revision = 'f6d3c6c73dc6'
branch_labels = None
depends_on = None


def upgrade():
    connection = op.get_bind()
    aliases = {'Одежда и обувь': 'Одежда', 'Красота и уход': 'Красота', 'Электроника': 'Техника'}
    categories = connection.execute(sa.text('SELECT id,user_id,name FROM categories ORDER BY created_at,id')).mappings().all()
    existing = {}
    for row in categories:
        name = ' '.join(row['name'].split())
        name = aliases.get(name, name)
        name = name[:1].upper() + name[1:]
        key = (row['user_id'], name.lower())
        if key in existing:
            connection.execute(sa.text('UPDATE transactions SET category_id=:target WHERE category_id=:old'), {'target': existing[key], 'old': row['id']})
            connection.execute(sa.text('DELETE FROM categories WHERE id=:old'), {'old': row['id']})
        else:
            existing[key] = row['id']
            connection.execute(sa.text('UPDATE categories SET name=:name WHERE id=:id'), {'id': row['id'], 'name': name})
    op.create_index('uq_category_user_name', 'categories', ['user_id', sa.text('lower(trim(name))')], unique=True)
    connection.execute(sa.text('DELETE FROM insights_cache'))


def downgrade():
    # Объединение дублей не обращается автоматически, расходы сохраняются.
    op.drop_index('uq_category_user_name', table_name='categories')
