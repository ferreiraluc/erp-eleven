"""Quotes and explicit miscellaneous lines share the commercial order lifecycle."""
from alembic import op
import sqlalchemy as sa

revision = 'e3n4o5p6q7r8'
down_revision = 'd2m3n4o5p6q7'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('pdv_sales', sa.Column('checkout_request_id', sa.UUID(), nullable=True))
    op.add_column('pdv_sales', sa.Column('checkout_fingerprint', sa.String(64), nullable=True))
    op.create_unique_constraint('uq_pdv_sales_checkout_request_id', 'pdv_sales', ['checkout_request_id'])
    op.drop_constraint('ck_pedidos_commerce_status', 'pedidos', type_='check')
    op.create_check_constraint('ck_pedidos_commerce_status', 'pedidos',
        "commerce_status IS NULL OR commerce_status IN ('quote','reserved','conditional','returned','completed','cancelled')")
    op.alter_column('pedido_items', 'item_id', nullable=True)
    op.add_column('pedido_items', sa.Column('is_avulso', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('pedido_items', sa.Column('discount_gs', sa.Numeric(15, 2), nullable=False, server_default='0'))
    op.alter_column('pedido_items', 'quantity', type_=sa.Numeric(10, 3), postgresql_using='quantity::numeric(10,3)')
    op.alter_column('pedido_items', 'returned_quantity', type_=sa.Numeric(10, 3), postgresql_using='returned_quantity::numeric(10,3)')
    op.create_check_constraint('ck_pedido_item_identity', 'pedido_items',
        '(is_avulso AND item_id IS NULL) OR (NOT is_avulso AND item_id IS NOT NULL AND quantity = floor(quantity))')
    op.create_check_constraint('ck_pedido_item_discount', 'pedido_items',
        'discount_gs >= 0 AND discount_gs <= quantity * unit_price_gs')


def downgrade():
    raise RuntimeError('Preserve os orçamentos e itens avulsos. Use uma migração corretiva para avançar.')
