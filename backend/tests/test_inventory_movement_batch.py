"""Atomic movement UI path, with synthetic stock and no printing."""
import uuid
import pytest
from test_assistant import setup
from test_inventory_ocr import stock_app, item
from app.models.access import AuditEvent
from app.models.inventory import Item, StockMovement


def payload(factory, kind='transfer', quantity=2):
    with factory() as db:
        AuditEvent.__table__.create(db.bind, checkfirst=True)
        rows = [item(db), item(db)]
        db.commit()
        return {'request_key': str(uuid.uuid4()), 'confirmed': True, 'items': [
            {'item_id': str(row.id), 'movement_type': kind, 'quantity': quantity,
             'reason': 'Contagem física' if kind == 'adjustment' else 'Conferido',
             'location': 'deposito', 'location_from': 'deposito', 'location_to': 'loja',
             'expected_loja': 3, 'expected_deposito': 7, 'expected_total': 10,
             'expected_reserved_loja': 0, 'expected_reserved_deposito': 0} for row in rows]}


@pytest.mark.parametrize('kind,quantity,expected', [
    ('transfer', 2, (5, 5, 10)), ('entry', 2, (3, 9, 12)),
    ('exit', 2, (3, 5, 8)), ('adjustment', 0, (3, 0, 3))])
def test_all_operations_are_atomic_and_retry_does_not_duplicate(stock_app, kind, quantity, expected):
    factory, client, _ = stock_app
    body = payload(factory, kind, quantity)
    for replay in (False, True):
        result = client.post('/api/inventory/movements/reviewed-batch', json=body)
        assert result.status_code == 200, result.text
        assert result.json() == {'count': 2, 'already_applied': replay}
    with factory() as db:
        assert db.query(StockMovement).count() == 2
        assert all((row.stock_loja, row.stock_deposito, row.current_stock) == expected for row in db.query(Item))
    body['items'][0]['quantity'] += 1
    assert client.post('/api/inventory/movements/reviewed-batch', json=body).status_code == 409


@pytest.mark.parametrize('problem', ['stale', 'reserved', 'insufficient', 'duplicate', 'unknown', 'reason'])
def test_entire_batch_rolls_back_when_any_member_is_invalid(stock_app, problem):
    factory, client, _ = stock_app
    body = payload(factory)
    if problem == 'stale': body['items'][1]['expected_loja'] = 4
    if problem == 'insufficient': body['items'][1]['quantity'] = 8
    if problem == 'duplicate': body['items'].append(body['items'][0])
    if problem == 'reason': body['items'][1].update(movement_type='adjustment', reason=' ')
    with factory() as db:
        row = db.get(Item, uuid.UUID(body['items'][1]['item_id']))
        if problem == 'reserved': row.reserved_deposito = 6
        if problem == 'unknown': row.stock_deposito = None
        db.commit()
    result = client.post('/api/inventory/movements/reviewed-batch', json=body)
    assert result.status_code in (409, 422), result.text
    with factory() as db:
        assert db.query(StockMovement).count() == 0
        assert all(row.stock_loja == 3 and row.current_stock == 10 for row in db.query(Item))
