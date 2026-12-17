"""Отзыв сессий при смене пароля и выходе."""
from alembic import op
import sqlalchemy as sa
revision = 'a02_session_version'
down_revision = 'a01_category_integrity'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('token_version', sa.Integer(), server_default='0', nullable=False))


def downgrade():
    op.drop_column('users', 'token_version')
