"""Quotes migration and concurrent atomic PDV composition on isolated PostgreSQL."""
import uuid
import sqlalchemy as sa
from app.models.pedido import Pedido
from app.models.pedido_reserva import PedidoPayment
from app.models.pdv import PdvSale
from test_access_postgres import pg, upgrade
from test_order_reservations_postgres import orders_pg, race
from test_order_reservations import balances, payment
from test_order_quotes import compose


def test_migration_preserves_existing_reservations_and_rejects_ambiguous_identity(pg):
    engine, schema = pg
    with engine.begin() as conn:
        conn.exec_driver_sql(f'SET LOCAL search_path TO {schema}')
        conn.exec_driver_sql("CREATE TABLE pedidos(id uuid PRIMARY KEY, commerce_status text, CONSTRAINT ck_pedidos_commerce_status CHECK(commerce_status IN ('reserved','conditional','returned','completed','cancelled')))")
        conn.exec_driver_sql('CREATE TABLE pdv_sales(id uuid PRIMARY KEY)')
        conn.exec_driver_sql('CREATE TABLE inventory_items(id uuid PRIMARY KEY)')
        conn.exec_driver_sql('CREATE TABLE pedido_items(id uuid PRIMARY KEY,item_id uuid NOT NULL REFERENCES inventory_items(id), quantity integer NOT NULL, returned_quantity integer NOT NULL DEFAULT 0, unit_price_gs numeric(15,2) NOT NULL)')
        product=uuid.uuid4();line=uuid.uuid4()
        conn.execute(sa.text('INSERT INTO inventory_items VALUES(:id)'),dict(id=product))
        conn.execute(sa.text('INSERT INTO pedido_items VALUES(:id,:item,2,1,6000)'),dict(id=line,item=product))
        upgrade(conn,'e3n4o5p6q7r8_order_quotes.py')
        assert conn.exec_driver_sql('SELECT quantity,returned_quantity,discount_gs,is_avulso FROM pedido_items').one()==(2,1,0,False)
        conn.execute(sa.text("INSERT INTO pedidos VALUES(:id,'quote')"),dict(id=uuid.uuid4()))
        conn.execute(sa.text('INSERT INTO pedido_items(id,quantity,returned_quantity,unit_price_gs,is_avulso) VALUES(:id,1.5,0,6000,true)'),dict(id=uuid.uuid4()))
    for sql in ('UPDATE pedido_items SET item_id=NULL WHERE NOT is_avulso', 'UPDATE pedido_items SET quantity=1.5 WHERE NOT is_avulso', 'UPDATE pedido_items SET discount_gs=999999'):
        try:
            with engine.begin() as conn:
                conn.exec_driver_sql(f'SET LOCAL search_path TO {schema}');conn.exec_driver_sql(sql)
        except sa.exc.IntegrityError:
            pass
        else:
            raise AssertionError('Constraint did not reject invalid row')


def test_retried_composition_does_not_duplicate_deposit_or_reservation(orders_pg):
    factory, client, cid, iid, control, _ = orders_pg
    payload=compose(cid,iid,mode='reserved',payments=[payment(10000)])
    responses=race(client,[('POST','/api/pedidos/atendimento',payload)]*2,control)
    assert [r.status_code for r in responses]==[200,200], [r.text for r in responses]
    assert responses[0].json()['order']['id']==responses[1].json()['order']['id']
    with factory() as db:
        assert db.query(Pedido).count()==db.query(PedidoPayment).count()==1
    assert balances(factory,iid)==(10,6,4,1,0)


def test_same_quote_cannot_be_checked_out_twice_from_two_devices(orders_pg):
    factory, client, cid, iid, control, _ = orders_pg
    order=client.post('/api/pedidos/atendimento',json=compose(cid,iid)).json()['order']
    requests=[('POST','/api/pedidos/atendimento',compose(cid,iid,order_id=order['id'],expected_version=1,action='checkout',payments=[payment(60000)])) for _ in range(2)]
    responses=race(client,requests,control)
    assert sorted(r.status_code for r in responses)==[200,409], [r.text for r in responses]
    with factory() as db:
        assert db.query(PdvSale).count()==1
    assert balances(factory,iid)==(9,5,4,0,0)


def test_cloned_or_retried_pdv_basket_creates_one_sale(orders_pg):
    factory, client, cid, iid, control, _ = orders_pg
    payload=dict(request_id=str(uuid.uuid4()),usd_rate_gs=6000,items=[dict(item_id=str(iid),item_name='Catalog item',quantity=1,unit_price_gs=60000,location='loja')],payments=[payment(60000)],print_receipt=False)
    responses=race(client,[('POST','/api/pdv/sales',payload)]*2,control)
    assert [r.status_code for r in responses]==[201,201], [r.text for r in responses]
    assert responses[0].json()['id']==responses[1].json()['id']
    assert balances(factory,iid)==(9,5,4,0,0)
    changed={**payload,'cliente_nome':'Different confirmation'}
    assert client.post('/api/pdv/sales',json=changed).status_code==409
    with factory() as db:
        assert db.query(PdvSale).count()==1
