"""Persist safe Wonca response diagnostics independently of tracking writes."""
from alembic import op
import sqlalchemy as sa

revision = 'f4o5p6q7r8s9'
down_revision = 'e3n4o5p6q7r8'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('wonca_api_observations',
        sa.Column('channel', sa.String(20), primary_key=True),
        sa.Column('status', sa.String(20), nullable=False),
        sa.Column('reason', sa.String(40), nullable=False),
        sa.Column('http_status', sa.Integer()),
        sa.Column('checked_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('last_success_at', sa.DateTime(timezone=True)),
        sa.Column('last_failure_at', sa.DateTime(timezone=True)))


def downgrade():
    raise RuntimeError('Preserve os diagnósticos. Use uma migração corretiva para avançar.')
