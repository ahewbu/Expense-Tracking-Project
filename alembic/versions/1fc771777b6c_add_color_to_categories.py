"""add color to categories

Revision ID: 1fc771777b6c
Revises: 882e034c1553
Create Date: 2026-11-22 14:12:02.947656

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '1fc771777b6c'
down_revision: Union[str, None] = '882e034c1553'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = [c["name"] for c in sa.inspect(bind).get_columns("categories")]
    if "color" not in columns:
        op.add_column("categories", sa.Column("color", sa.String(length=7), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    columns = [c["name"] for c in sa.inspect(bind).get_columns("categories")]
    if "color" in columns:
        op.drop_column("categories", "color")
