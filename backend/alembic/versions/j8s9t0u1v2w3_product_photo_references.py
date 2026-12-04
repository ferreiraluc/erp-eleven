"""Persist bounded product photo references without loading them in catalog reads."""
from alembic import op
import sqlalchemy as sa

revision = 'j8s9t0u1v2w3'
down_revision = 'i7r8s9t0u1v2'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('inventory_items', sa.Column('photo_references', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('inventory_items', 'photo_references')
