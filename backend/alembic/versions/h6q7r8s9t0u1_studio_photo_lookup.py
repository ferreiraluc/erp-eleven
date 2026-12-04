"""Recognize replicated studio photos without scanning the image archive."""
from alembic import op

revision = 'h6q7r8s9t0u1'
down_revision = 'g5p6q7r8s9t0'
branch_labels = None
depends_on = None


def upgrade():
    op.create_index('ix_product_studio_gallery_sha256', 'product_studio_jobs', ['gallery_sha256'])


def downgrade():
    op.drop_index('ix_product_studio_gallery_sha256', table_name='product_studio_jobs')
