"""Index model/color generation identities without rewriting historical jobs."""
from alembic import op
import sqlalchemy as sa

revision = 'i7r8s9t0u1v2'
down_revision = 'h6q7r8s9t0u1'
branch_labels = None
depends_on = None


def upgrade():
    op.create_index('ix_product_studio_generation', 'product_studio_jobs', [
        sa.column('product_snapshot', sa.JSON)['generation_key'].as_string(), 'style', 'status'])


def downgrade():
    op.drop_index('ix_product_studio_generation', table_name='product_studio_jobs')
