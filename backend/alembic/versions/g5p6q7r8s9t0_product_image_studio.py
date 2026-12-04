"""Durable, reviewed product-image generation; no catalog backfill."""
from alembic import op
import sqlalchemy as sa

revision = 'g5p6q7r8s9t0'
down_revision = 'f4o5p6q7r8s9'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('product_studio_batches',
        sa.Column('id', sa.UUID(), primary_key=True),
        sa.Column('request_key', sa.UUID(), nullable=False, unique=True),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('user_id', sa.UUID(), sa.ForeignKey('usuarios.id'), nullable=False),
        sa.Column('status', sa.String(20), nullable=False),
        sa.Column('style', sa.String(20), nullable=False),
        sa.Column('model', sa.String(80), nullable=False),
        sa.Column('quality', sa.String(12), nullable=False),
        sa.Column('budget_usd', sa.Numeric(12, 6), nullable=False),
        sa.Column('estimated_usd', sa.Numeric(12, 6), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True)),
        sa.Column('cancelled_at', sa.DateTime(timezone=True)))
    op.create_table('product_studio_jobs',
        sa.Column('id', sa.UUID(), primary_key=True),
        sa.Column('batch_id', sa.UUID(), sa.ForeignKey('product_studio_batches.id'), nullable=False),
        sa.Column('item_id', sa.UUID(), sa.ForeignKey('inventory_items.id'), nullable=False),
        sa.Column('status', sa.String(20), nullable=False),
        sa.Column('source_version', sa.String(64), nullable=False),
        sa.Column('product_snapshot', sa.JSON(), nullable=False),
        sa.Column('reference_count', sa.Integer(), nullable=False),
        sa.Column('style', sa.String(20), nullable=False),
        sa.Column('references', sa.JSON()),
        sa.Column('reference_bytes', sa.Integer(), nullable=False),
        sa.Column('estimated_usd', sa.Numeric(12, 6), nullable=False),
        sa.Column('actual_usd', sa.Numeric(12, 6)),
        sa.Column('usage', sa.JSON()),
        sa.Column('error_code', sa.String(60)),
        sa.Column('claim_token', sa.UUID()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True)),
        sa.Column('finished_at', sa.DateTime(timezone=True)),
        sa.Column('reviewed_at', sa.DateTime(timezone=True)),
        sa.Column('reviewed_by', sa.UUID(), sa.ForeignKey('usuarios.id')),
        sa.Column('image_bytes', sa.LargeBinary()),
        sa.Column('thumbnail', sa.Text()),
        sa.Column('byte_size', sa.Integer(), nullable=False),
        sa.Column('image_sha256', sa.String(64)),
        sa.Column('gallery_sha256', sa.String(64)),
        sa.Column('archive_drive_id', sa.String(200)),
        sa.Column('archive_item_id', sa.String(200)),
        sa.Column('archive_attempted_at', sa.DateTime(timezone=True)),
        sa.Column('archive_error', sa.String(60)))
    op.create_index('ix_product_studio_queue', 'product_studio_jobs', ['status', 'created_at'])
    op.create_index('ix_product_studio_item', 'product_studio_jobs', ['item_id', 'status'])
    op.create_index('ix_product_studio_batch', 'product_studio_jobs', ['batch_id', 'created_at'])


def downgrade():
    raise RuntimeError('Preserve image jobs, review history and costs; disable the worker to roll back application behavior.')
