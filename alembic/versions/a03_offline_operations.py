"""Идемпотентность и исходное время ввода офлайн-расходов."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID
revision = 'a03_offline_operations'
down_revision = 'a02_session_version'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('transactions', sa.Column('client_operation_id', UUID(as_uuid=True)))
    op.add_column('transactions', sa.Column('request_digest', sa.String(64)))
    op.add_column('transactions', sa.Column('captured_at', sa.DateTime(timezone=True)))
    op.add_column('transactions', sa.Column('timezone', sa.String(100), nullable=False, server_default='UTC'))
    op.add_column('transactions', sa.Column('category_match', sa.String(20)))
    op.add_column('transactions', sa.Column('suggested_new_category', sa.String(100)))
    op.create_unique_constraint('uq_transaction_user_operation', 'transactions', ['user_id', 'client_operation_id'])


def downgrade():
    op.drop_constraint('uq_transaction_user_operation', 'transactions', type_='unique')
    for column in ('suggested_new_category','category_match','timezone','captured_at','request_digest','client_operation_id'):
        op.drop_column('transactions', column)
