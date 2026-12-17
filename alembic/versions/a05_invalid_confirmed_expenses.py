"""Сохраняет старые некорректные записи для ручного исправления."""
from alembic import op
revision='a05_invalid_confirmed_expenses'
down_revision='a04_cache_timezone'
branch_labels=None
depends_on=None


def upgrade():
    op.execute("UPDATE transactions SET status='pending' WHERE status='confirmed' AND (amount<=0 OR amount>1000000)")
    op.execute('DELETE FROM insights_cache')


def downgrade():
    # Некорректные расходы не подтверждаются обратно автоматически.
    pass
