"""The shared PDV composes orders without silently receiving or selling."""
import uuid
from decimal import Decimal
from app.models import Pedido
from app.models.inventory import Item, StockMovement
from app.models.pdv import PdvSale
from app.models.pedido_reserva import PedidoPayment
from test_order_reservations import orders, body, command, payment, balances


def compose(cid, iid, **overrides):
    result = body(cid, iid)
    result.update(action='save', mode='quote', payments=[], print_receipt=False)
    result.update(overrides)
    return result


def test_quote_saves_without_customer_stock_or_sale_and_can_be_sold_once(orders):
    factory, client, cid, iid, _, _ = orders
    original = balances(factory, iid)
    payload = compose(cid, iid, pdv_cliente_id=None)
    response = client.post('/api/pedidos/atendimento', json=payload)
    assert response.status_code == 200, response.text
    order = response.json()['order']
    assert order['commerce_status'] == 'quote' and order['pdv_cliente_id'] is None
    assert order['reserved_at'] is None and order['paid_gs'] == '0.00'
    assert client.post('/api/pedidos/atendimento', json=payload).json()['order']['id'] == order['id']
    assert balances(factory, iid) == original
    assert client.get('/api/pedidos/pagina?commerce_status=quote').status_code == 200
    with factory() as db:
        assert db.query(Pedido).count() == 1
        assert db.query(PdvSale).count() == db.query(PedidoPayment).count() == db.query(StockMovement).count() == 0
    checkout = compose(cid, iid, order_id=order['id'], expected_version=1, action='checkout', payments=[payment(60000)])
    result = client.post('/api/pedidos/atendimento', json=checkout)
    assert result.status_code == 200, result.text
    sale = result.json()['sale']
    assert sale and result.json()['order']['commerce_status'] == 'completed'
    replay = client.post('/api/pedidos/atendimento', json=checkout)
    assert replay.status_code == 200 and replay.json()['sale']['id'] == sale['id']
    with factory() as db:
        assert db.query(PdvSale).count() == db.query(StockMovement).count() == 1


def test_quote_without_stock_cannot_reserve_or_sell_unavailable_units(orders):
    factory, client, cid, iid, _, _ = orders
    with factory() as db:
        item = db.get(Item, iid); item.current_stock = item.stock_loja = item.stock_deposito = 0; db.commit()
    draft = compose(cid, iid)
    order = client.post('/api/pedidos/atendimento', json=draft).json()['order']
    for action in ('save', 'checkout'):
        payload = compose(cid, iid, mode='reserved', order_id=order['id'], expected_version=1, action=action, payments=[payment(60000)] if action == 'checkout' else [])
        response = client.post('/api/pedidos/atendimento', json=payload)
        assert response.status_code == 409, response.text
    assert client.get('/api/pedidos/' + order['id'] + '/reserva').json()['commerce_status'] == 'quote'
    assert balances(factory, iid) == (0, 0, 0, 0, 0)


def test_partial_payments_and_catalog_and_miscellaneous_share_atomic_confirmation(orders):
    factory, client, cid, iid, _, _ = orders
    payload = compose(cid, iid, mode='reserved', payments=[payment(10000)])
    payload['items'].append(dict(is_avulso=True, item_name='Ajuste da peça', quantity=1.5, unit_price_gs=10000, discount_gs=500, location='loja'))
    response = client.post('/api/pedidos/atendimento', json=payload)
    assert response.status_code == 200, response.text
    order = response.json()['order']
    assert Decimal(order['total_gs']) == 74500 and Decimal(order['paid_gs']) == 10000
    assert order['items'][1]['item_id'] is None and order['items'][1]['quantity'] == 1.5
    assert client.get('/api/pedidos/pagina').status_code == 200
    invalid = compose(cid, iid, mode='reserved', payments=[payment(999999)])
    assert client.post('/api/pedidos/atendimento', json=invalid).status_code == 422
    with factory() as db:
        assert db.query(Pedido).count() == db.query(PedidoPayment).count() == 1
    updated = {**payload, **command(order['commerce_version']), 'order_id': order['id'], 'action': 'checkout', 'payments': [payment(64500)]}
    result = client.post('/api/pedidos/atendimento', json=updated)
    assert result.status_code == 200, result.text
    assert result.json()['sale']['total_gs'] == 74500
    with factory() as db:
        assert db.query(PedidoPayment).count() == 2
        assert db.query(StockMovement).count() == 1


def test_quote_rejects_deposits_and_cannot_release_another_reservation(orders):
    factory, client, cid, iid, _, _ = orders
    assert client.post('/api/pedidos/atendimento', json=compose(cid, iid, payments=[payment()])).status_code == 422
    reserved = client.post('/api/pedidos/atendimento', json=compose(cid, iid, mode='reserved')).json()['order']
    quote = client.post('/api/pedidos/atendimento', json=compose(cid, iid)).json()['order']
    original = balances(factory, iid)
    assert client.post(f"/api/pedidos/{quote['id']}/cancelar", json=command(1, reason='Orçamento não aceito')).status_code == 200
    assert balances(factory, iid) == original
    assert client.post('/api/pedidos/atendimento', json=compose(cid, iid, order_id=reserved['id'], expected_version=1)).status_code == 409


def test_catalog_identity_avulso_quantity_and_sales_scope_enforced(orders):
    factory, client, cid, iid, control, other = orders
    payload = compose(cid, iid)
    payload['items'][0]['item_name'] = 'Nome forjado'
    order = client.post('/api/pedidos/atendimento', json=payload).json()['order']
    assert order['items'][0]['item_name'] != 'Nome forjado'
    control['user_id'] = other
    assert client.get(f"/api/pedidos/{order['id']}/reserva").status_code == 404
    assert client.post('/api/pedidos/atendimento', json=compose(cid, iid, order_id=order['id'], expected_version=1)).status_code == 404
    control.clear()
    for bad in (dict(item_id=str(iid), is_avulso=True, item_name='Bypass', quantity=1), dict(item_id=str(iid), quantity=1.5), dict(is_avulso=True, item_name=' ', quantity=1)):
        assert client.post('/api/pedidos/atendimento', json=compose(cid, iid, items=[dict(unit_price_gs=100, **bad)])).status_code == 422


def test_fractional_miscellaneous_return_preserves_cent_without_negative_discount(orders):
    factory, client, cid, iid, _, _ = orders
    payload = compose(cid, iid, mode='reserved', items=[dict(is_avulso=True,item_name='Avulso fracionado',quantity=1.5,unit_price_gs=.01)])
    order = client.post('/api/pedidos/atendimento',json=payload).json()['order']
    route = '/api/pedidos/' + order['id']
    order = client.post(route + '/condicional',json=command(order['commerce_version'])).json()
    order = client.post(route + '/devolver-itens',json=command(order['commerce_version'],reason='Devolução parcial',lines=[dict(line_id=order['items'][0]['id'],quantity=.2)])).json()
    assert order['subtotal_gs'] == order['total_gs'] == '0.02'
    assert order['desconto_gs'] == '0.00'
    response = client.post(route + '/checkout',json=command(order['commerce_version'],payments=[payment(.02)]))
    assert response.status_code == 200, response.text
    assert response.json()['total_gs'] == .02
    with factory() as db:
        assert db.query(StockMovement).count() == 0
