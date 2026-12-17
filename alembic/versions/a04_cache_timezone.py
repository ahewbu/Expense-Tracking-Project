"""Изоляция кэша по часовому поясу и отпечатку исходных данных."""
from alembic import op
import sqlalchemy as sa
revision='a04_cache_timezone'
down_revision='a03_offline_operations'
branch_labels=None
depends_on=None


def upgrade():
    op.add_column('insights_cache',sa.Column('timezone',sa.String(100),server_default='UTC',nullable=False))
    op.add_column('insights_cache',sa.Column('data_fingerprint',sa.String(64)))
    op.drop_constraint('uq_insights_cache_user_period','insights_cache',type_='unique')
    op.create_unique_constraint('uq_insights_cache_user_period_zone','insights_cache',['user_id','date_from','date_to','timezone'])


def downgrade():
    # Удаляется только производный кэш. Пользовательские расходы не затрагиваются.
    op.execute('DELETE FROM insights_cache')
    op.drop_constraint('uq_insights_cache_user_period_zone','insights_cache',type_='unique')
    op.create_unique_constraint('uq_insights_cache_user_period','insights_cache',['user_id','date_from','date_to'])
    op.drop_column('insights_cache','data_fingerprint')
    op.drop_column('insights_cache','timezone')
