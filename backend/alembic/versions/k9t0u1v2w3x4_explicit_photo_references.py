"""Remember explicit reference exclusions without changing legacy galleries."""
from alembic import op
import sqlalchemy as sa

revision = 'k9t0u1v2w3x4'
down_revision = 'j8s9t0u1v2w3'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('inventory_items', sa.Column('photo_references_explicit', sa.Boolean(),
                                             nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column('inventory_items', 'photo_references_explicit')
