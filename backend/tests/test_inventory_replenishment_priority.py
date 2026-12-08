"""Replenishment priority follows store movements, not product metadata edits."""
from datetime import datetime, timedelta
import uuid

import pytest
from sqlalchemy import update

from app.models.inventory import Item, MovementType, StockMovement
from app.models.printing import PrintJob
from app.models.usuario import Usuario
from app.services.inventory_service import create_movement
from test_inventory_replenishment import (
    URL, replenishment_env, label_env, tickets, pdv_app,
    request_body, setup_device, confirm,
)
from test_pdv_unknown_stock import make_item
from test_inventory_replenishment_postgres import replenishment_pg, pdv_pg, pg


BASE = datetime(2026, 10, 20, 10, 30)
_UNSET = object()


@pytest.fixture
def priority_env(replenishment_env):
    factory, client, _ = replenishment_env
    with factory() as db:
        db.execute(update(Item).values(is_active=False))
        db.commit()
    return factory, client


def product(db, name, **balances):
    row = make_item(db, **(dict(current_stock=5, stock_loja=0, stock_deposito=5) | balances))
    row.name = name
    db.flush()
    return row


def movement(db, item_id, *, kind='exit', quantity=1, before=6, after=5,
             location_from='loja', location_to=None, at=BASE, reason='Fixture sintética',
             stock_loja_before=_UNSET, stock_loja_after=_UNSET):
    values = dict(item_id=item_id, movement_type=MovementType[kind],
        quantity=quantity, quantity_before=before, quantity_after=after,
        location_from=location_from, location_to=location_to, created_at=at, reason=reason)
    # Legacy records deliberately omit these snapshots; never infer them from totals.
    if stock_loja_before is not _UNSET:
        values['stock_loja_before'] = stock_loja_before
    if stock_loja_after is not _UNSET:
        values['stock_loja_after'] = stock_loja_after
    row = StockMovement(**values)
    db.add(row)
    db.flush()
    return row


def listing(client, **params):
    response = client.get(URL + '/items', params=params)
    assert response.status_code == 200, response.text
    return response.json()


def parsed_exit(row):
    value = row['last_store_exit_at']
    if value is None:
        return None
    stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
    assert stamp.tzinfo is not None, 'The browser needs an explicit timezone for movement timestamps'
    return stamp


def test_recent_store_exits_precede_known_passage_then_products_without_history(priority_env):
    factory, client = priority_env
    with factory() as db:
        newest = product(db, 'Z — última saída')
        older = product(db, 'A — saída antiga')
        passed = product(db, 'Z — já esteve na loja')
        unknown = product(db, 'A — nunca esteve na loja')
        movement(db, newest.id, at=BASE + timedelta(days=2))
        movement(db, older.id, at=BASE)
        movement(db, passed.id, kind='entry', quantity=2, before=0, after=2,
                 at=BASE + timedelta(days=10))
        ids = [str(row.id) for row in (newest, older, passed, unknown)]
        db.commit()
    data = listing(client)
    assert data['total'] == 4
    assert [row['id'] for row in data['items']] == ids
    assert [row['has_store_history'] for row in data['items']] == [True, True, True, False]
    assert parsed_exit(data['items'][0]).replace(tzinfo=None) == BASE + timedelta(days=2)
    assert parsed_exit(data['items'][1]).replace(tzinfo=None) == BASE
    assert parsed_exit(data['items'][2]) is parsed_exit(data['items'][3]) is None


@pytest.mark.parametrize('changes', [
    dict(kind='exit', quantity=1, location_from='loja'),
    dict(kind='transfer', quantity=1, location_from='loja', location_to='deposito', before=5, after=5),
    # The stock service historically defaults a missing destination to the depot.
    dict(kind='transfer', quantity=1, location_from='loja', location_to=None, before=5, after=5),
    dict(kind='adjustment', quantity=0, location_from='loja', before=7, after=5,
         stock_loja_before=2, stock_loja_after=0),
])
def test_all_real_store_reduction_kinds_can_set_latest_exit(priority_env, changes):
    factory, client = priority_env
    with factory() as db:
        row = product(db, 'Reposição com baixa real')
        movement(db, row.id, at=BASE, **changes)
        db.commit()
    result = listing(client)['items'][0]
    assert result['has_store_history'] is True
    assert parsed_exit(result).replace(tzinfo=None) == BASE


@pytest.mark.parametrize('changes', [
    dict(kind='entry', quantity=3, location_from='loja', before=0, after=3),
    dict(kind='entry', quantity=3, location_from=None, location_to='loja', before=0, after=3),
    dict(kind='transfer', quantity=1, location_from='deposito', location_to='loja', before=5, after=5),
    dict(kind='adjustment', quantity=2, location_from='loja', before=5, after=7),
    dict(kind='adjustment', quantity=2, location_from='loja', before=8, after=7),
    dict(kind='entry', quantity=5, location_from=None, reason='Importação CSV', before=0, after=5),
    dict(kind='entry', quantity=5, location_from=None, reason='Importação NF-e', before=0, after=5),
])
def test_known_store_passage_without_dated_exit_is_not_treated_as_never_stocked(priority_env, changes):
    factory, client = priority_env
    with factory() as db:
        unknown = product(db, 'A — sem histórico')
        passed = product(db, 'Z — passagem conhecida')
        movement(db, passed.id, **changes)
        expected = [str(passed.id), str(unknown.id)]
        db.commit()
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == expected
    assert rows[0]['has_store_history'] is True
    assert parsed_exit(rows[0]) is None
    assert rows[1]['has_store_history'] is False


@pytest.mark.parametrize('changes', [
    dict(kind='exit', quantity=2, location_from='deposito'),
    dict(kind='entry', quantity=2, location_from='deposito', before=3, after=5),
    dict(kind='adjustment', quantity=2, location_from='deposito', before=6, after=5),
    dict(kind='adjustment', quantity=0, location_from='loja', before=5, after=5),
    # A total repair is not evidence that the store had units or sold anything.
    dict(kind='adjustment', quantity=0, location_from='loja', before=7, after=5),
    dict(kind='adjustment', quantity=0, location_from='loja', before=7, after=5,
         stock_loja_before=0, stock_loja_after=0),
    dict(kind='adjustment', quantity=0, location_from='loja', before=7, after=5,
         stock_loja_before=2),
    dict(kind='adjustment', quantity=0, location_from='loja', before=7, after=5,
         stock_loja_after=0),
    dict(kind='exit', quantity=0, location_from='loja', before=5, after=5),
    dict(kind='entry', quantity=0, location_from='loja', before=5, after=5),
    dict(kind='transfer', quantity=0, location_from='loja', location_to='deposito', before=5, after=5),
    dict(kind='entry', quantity=2, location_from=None, before=3, after=5, reason='Cadastro antigo'),
    dict(kind='exit', quantity=2, location_from=None, reason='Venda PDV'),
    dict(kind='entry', quantity=5, location_from='deposito', reason='Importação CSV', before=0, after=5),
    dict(kind='entry', quantity=5, location_from='deposito', reason='Importação NF-e', before=0, after=5),
    dict(kind='entry', quantity=5, location_from=None, location_to='deposito', reason='Importação CSV', before=0, after=5),
    dict(kind='entry', quantity=0, location_from=None, reason='Importação CSV', before=0, after=0),
    dict(kind='entry', quantity=5, location_from=None, reason='Importação CSV manual', before=0, after=5),
])
def test_unrelated_or_zero_movements_do_not_invent_a_store_history(priority_env, changes):
    factory, client = priority_env
    with factory() as db:
        row = product(db, 'Produto sem evidência da loja')
        movement(db, row.id, **changes)
        db.commit()
    result = listing(client)['items'][0]
    assert result['has_store_history'] is False
    assert parsed_exit(result) is None


def test_newer_depot_movement_and_product_edit_do_not_replace_last_store_exit(priority_env):
    factory, client = priority_env
    with factory() as db:
        old = product(db, 'A — antigo editado agora')
        latest = product(db, 'Z — baixa recente')
        movement(db, old.id, at=BASE)
        movement(db, old.id, kind='exit', location_from='deposito', at=BASE + timedelta(days=5))
        movement(db, old.id, kind='adjustment', quantity=0, before=5, after=5, at=BASE + timedelta(days=6))
        movement(db, latest.id, at=BASE + timedelta(days=1))
        old.description = 'Texto alterado após a última venda'
        old.updated_at = BASE + timedelta(days=20)
        expected = [str(latest.id), str(old.id)]
        db.commit()
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == expected
    assert parsed_exit(rows[1]).replace(tzinfo=None) == BASE


def test_priority_is_global_before_pagination_and_stable_for_equal_dates(priority_env):
    factory, client = priority_env
    with factory() as db:
        for index in range(42):
            product(db, f'A sem histórico {index:02}')
        passed = product(db, 'Z passagem sem baixa')
        movement(db, passed.id, kind='entry', quantity=1, before=0, after=1)
        tied = [product(db, 'Z mesma saída') for _ in range(2)]
        for row in tied:
            movement(db, row.id, at=BASE)
        newest = product(db, 'Z saída mais recente')
        movement(db, newest.id, at=BASE + timedelta(days=1))
        expected_front = [str(newest.id), *sorted(str(row.id) for row in tied), str(passed.id)]
        db.commit()
    first = listing(client)
    second = listing(client, page=2)
    assert first['total'] == second['total'] == 46
    assert [row['id'] for row in first['items'][:4]] == expected_front
    assert len(first['items']) == 40 and len(second['items']) == 6
    assert not ({row['id'] for row in first['items']} & {row['id'] for row in second['items']})
    assert listing(client)['items'] == first['items']


def test_literal_search_relevance_precedes_replenishment_recency(priority_env):
    factory, client = priority_env
    with factory() as db:
        exact = product(db, 'Modelo 1HRGZ')
        similar = product(db, 'Modelo 1JRGZ')
        movement(db, similar.id, at=BASE + timedelta(days=10))
        expected = [str(exact.id), str(similar.id)]
        db.commit()
    rows = listing(client, q='1HRGZ')['items']
    assert [row['id'] for row in rows] == expected
    assert rows[0]['last_store_exit_at'] is None
    assert rows[1]['last_store_exit_at'] is not None


def test_replenish_sell_return_and_sell_again_updates_priority_from_real_movements(priority_env):
    factory, client = priority_env
    with factory() as db:
        target = product(db, 'Z item reposto')
        competing = product(db, 'A item vendido ontem')
        movement(db, competing.id, at=BASE + timedelta(days=1))
        target_id, competing_id = str(target.id), str(competing.id)
        user_id = db.query(Usuario).first().id
        db.commit()
    assert [row['id'] for row in listing(client)['items']] == [competing_id, target_id]
    setup_device(client)
    confirm(client, request_body(factory, client, [target_id]))
    assert [row['id'] for row in listing(client)['items']] == [competing_id]
    with factory() as db:
        sold = create_movement(db, uuid.UUID(target_id), 'exit', 1, user_id,
                               reason='Venda sintética', location='loja')
        sold.created_at = BASE
        db.commit()
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == [competing_id, target_id]
    assert rows[1]['current_stock'] == rows[1]['stock_deposito'] == 4
    assert rows[1]['stock_loja'] == 0
    with factory() as db:
        returned = create_movement(db, uuid.UUID(target_id), 'entry', 1, user_id,
                                   reason='Devolução sintética', location='loja')
        returned.created_at = BASE + timedelta(days=2)
        db.commit()
    assert [row['id'] for row in listing(client)['items']] == [competing_id]
    with factory() as db:
        resold = create_movement(db, uuid.UUID(target_id), 'exit', 1, user_id,
                                 reason='Nova venda sintética', location='loja')
        resold.created_at = BASE + timedelta(days=3)
        db.commit()
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == [target_id, competing_id]
    assert parsed_exit(rows[0]).replace(tzinfo=None) == BASE + timedelta(days=3)
    assert rows[0]['has_store_history'] is True
    assert rows[0]['current_stock'] == rows[0]['stock_deposito'] == 4
    with factory() as db:
        # Reordering never prints a second label or changes balances itself.
        assert db.query(PrintJob).count() == 1
        assert db.query(StockMovement).filter_by(item_id=uuid.UUID(target_id)).count() == 4


def test_known_store_exit_without_timestamp_keeps_known_history_tier(priority_env):
    factory, client = priority_env
    with factory() as db:
        unknown = product(db, 'A sem histórico')
        known = product(db, 'Z saída legada sem data')
        recorded = movement(db, known.id)
        db.execute(update(StockMovement).where(StockMovement.id == recorded.id).values(created_at=None))
        expected = [str(known.id), str(unknown.id)]
        db.commit()
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == expected
    assert rows[0]['has_store_history'] is True and rows[0]['last_store_exit_at'] is None


def test_postgres_store_history_aggregation_orders_globally_with_timezone(replenishment_pg):
    factory, client, _, _ = replenishment_pg
    with factory() as db:
        for index in range(41):
            product(db, f'A sem histórico {index:02}')
        oldest = product(db, 'Z antiga')
        newest = product(db, 'Z recente')
        legacy = product(db, 'Z importada')
        movement(db, oldest.id, at=BASE)
        movement(db, oldest.id, location_from='deposito', at=BASE + timedelta(days=20))
        movement(db, newest.id, kind='adjustment', quantity=0, before=7, after=5,
                 stock_loja_before=2, stock_loja_after=0, at=BASE + timedelta(days=1))
        movement(db, legacy.id, kind='entry', quantity=5, location_from=None,
                 reason='Importação NF-e', before=0, after=5)
        expected = [str(newest.id), str(oldest.id), str(legacy.id)]
        db.commit()
    first = listing(client)
    second = listing(client, page=2)
    assert first['total'] == second['total'] == 44
    assert [row['id'] for row in first['items'][:3]] == expected
    assert parsed_exit(first['items'][0]).replace(tzinfo=None) == BASE + timedelta(days=1)
    assert parsed_exit(first['items'][1]).replace(tzinfo=None) == BASE
    assert first['items'][2]['has_store_history'] is True
    assert first['items'][2]['last_store_exit_at'] is None
    assert len(first['items']) == 40 and len(second['items']) == 4


def test_stock_adjustment_snapshots_distinguish_real_depletion_from_total_repair(priority_env):
    factory, client = priority_env
    with factory() as db:
        depleted = product(db, 'Z loja que tinha duas peças', current_stock=7, stock_loja=2, stock_deposito=5)
        repaired = product(db, 'A total incorreto sem peças na loja', current_stock=7, stock_loja=0, stock_deposito=5)
        user_id = db.query(Usuario).first().id
        ids = str(depleted.id), str(repaired.id)
        db.commit()
    with factory() as db:
        actual = create_movement(db, uuid.UUID(ids[0]), 'adjustment', 0, user_id,
                                 reason='Contagem física sintética', location='loja')
        actual.created_at = BASE
        correction = create_movement(db, uuid.UUID(ids[1]), 'adjustment', 0, user_id,
                                     reason='Correção do total sintética', location='loja')
        correction.created_at = BASE + timedelta(days=3)
        db.commit()
        assert (actual.quantity_before, actual.quantity_after) == (7, 5)
        assert (correction.quantity_before, correction.quantity_after) == (7, 5)
        assert (actual.stock_loja_before, actual.stock_loja_after) == (2, 0)
        assert (correction.stock_loja_before, correction.stock_loja_after) == (0, 0)
    rows = listing(client)['items']
    assert [row['id'] for row in rows] == list(ids)
    assert all(row['current_stock'] == row['stock_deposito'] == 5 for row in rows)
    assert rows[0]['has_store_history'] is True
    assert parsed_exit(rows[0]).replace(tzinfo=None) == BASE
    assert rows[1]['has_store_history'] is False
    assert rows[1]['last_store_exit_at'] is None
    assert rows[1]['blocked_reason'] is None


def test_ambiguous_zero_adjustment_never_replaces_an_older_confirmed_store_exit(priority_env):
    factory, client = priority_env
    with factory() as db:
        row = product(db, 'Peça com baixa confirmada e correção legada')
        movement(db, row.id, kind='exit', quantity=1, at=BASE)
        movement(db, row.id, kind='adjustment', quantity=0, before=7, after=5,
                 at=BASE + timedelta(days=7))
        db.commit()
    result = listing(client)['items'][0]
    assert result['has_store_history'] is True
    assert parsed_exit(result).replace(tzinfo=None) == BASE


@pytest.mark.parametrize('env_name', ['priority_env', 'replenishment_pg'])
def test_picking_route_keeps_brands_and_models_together_before_paging(request, env_name):
    factory, client, *_ = request.getfixturevalue(env_name)
    with factory() as db:
        db.execute(update(Item).values(is_active=False))
        rows = []
        for index in range(43):
            row = product(db, 'Camiseta 123 Azul ' + str(index + 30))
            row.brand, row.category, row.size, row.color = 'Boss', 'Camisetas', str(index + 30), 'Azul'
            # Different independent grades must still be adjacent for picking.
            row.group_key = 'grade-' + str(index)
            rows.append(row)
        movement(db, rows[0].id, at=BASE + timedelta(days=5))
        older_model = product(db, 'Camiseta 456 S')
        older_model.brand, older_model.size = 'Boss', 'S'
        movement(db, older_model.id, at=BASE + timedelta(days=4))
        first_brand = product(db, 'Camiseta 999 S')
        first_brand.brand, first_brand.size = 'Armani', 'S'
        movement(db, first_brand.id, at=BASE - timedelta(days=10))
        last_brand = product(db, 'Camiseta 123 Preto M')
        last_brand.brand, last_brand.size, last_brand.color = 'Zegna', 'M', 'Preto'
        movement(db, last_brand.id, at=BASE + timedelta(days=10))
        expected_family = {str(row.id) for row in rows}
        first_id, older_id, last_id = map(lambda row: str(row.id), (first_brand, older_model, last_brand))
        db.commit()
    pages = [listing(client, page=page) for page in (1, 2)]
    all_rows = [row for page in pages for row in page['items']]
    assert pages[0]['total'] == pages[1]['total'] == 46
    assert [all_rows[0]['id'], all_rows[-2]['id'], all_rows[-1]['id']] == [first_id, older_id, last_id]
    assert {row['id'] for row in all_rows[1:44]} == expected_family
    assert len({tuple(row['replenishment_group']) for row in all_rows[1:44]}) == 1
    assert all(row['replenishment_model'] == 'Camiseta 123' for row in all_rows[1:44])
    assert len({row['id'] for row in all_rows}) == 46
    assert all(row['stock_loja'] == 0 and row['stock_deposito'] == 5 for row in all_rows)


def test_picking_model_keeps_different_codes_separate_and_color_suffixes_together(priority_env):
    factory, client = priority_env
    with factory() as db:
        a = product(db, 'Bone 2001020 S Preto')
        b = product(db, 'Bone 2001020 Azul M')
        c = product(db, 'Bone 2001021 L')
        for row in (a, b, c): row.brand = 'Boss'
        a.size, a.color, b.size, b.color, c.size = 'S', 'Preto', 'M', 'Azul', 'L'
        movement(db, a.id, at=BASE + timedelta(days=2))
        movement(db, c.id, at=BASE + timedelta(days=1))
        ids = [str(row.id) for row in (a, b, c)]
        db.commit()
    rows = listing(client)['items']
    assert [r['id'] for r in rows] == ids
    assert rows[0]['replenishment_group'] == rows[1]['replenishment_group']
    assert rows[1]['replenishment_group'] != rows[2]['replenishment_group']


def test_postgres_picking_plan_does_not_expand_nested_model_expressions(replenishment_pg, record_property):
    """Small fixtures can pass even when the planner duplicates megabytes of CASEs."""
    import json
    from sqlalchemy import text
    from app.services import inventory_replenishment as service
    from app.services.replenishment_order import picking_order

    factory, *_ = replenishment_pg
    with factory() as db:
        row = product(db, 'Camiseta 123 Azul M')
        row.brand, row.color, row.size = 'Boss', 'Azul', 'M'
        db.flush()
        candidates = service.labels.items_query(db).filter(
            Item.stock_loja == 0, Item.available_deposito > 0)
        route, order = picking_order(db, candidates, service.store_history(db, candidates), None)
        statement = db.query(Item.id).join(route, route.c.id == Item.id).order_by(*order).limit(40).statement
        compiled = statement.compile(db.get_bind(), compile_kwargs={'literal_binds': True})
        plan = db.execute(text('EXPLAIN (VERBOSE, FORMAT JSON) ' + str(compiled))).scalar_one()
        # A semantic bound on the expanded execution plan, not a wall-clock race.
        # Previously each suffix CASE was copied through every grouping/sort key.
        plan_bytes = len(json.dumps(plan))
        record_property('plan_bytes', plan_bytes)
        assert plan_bytes < 100_000


def test_postgres_large_replenishment_catalog_stays_paged_and_grouped(replenishment_pg, record_property):
    from time import monotonic
    from sqlalchemy import insert, text
    from app.services.inventory_replenishment import list_items

    factory, *_ = replenishment_pg
    count = 50_000
    with factory() as db:
        db.execute(update(Item).values(is_active=False))
        # Deterministic codes avoid random uniqueness collisions in a large fixture.
        codes = str.maketrans('01234567', '23456789')
        for start in range(0, count, 1000):
            db.execute(insert(Item), [dict(
                id=uuid.UUID(int=i + 1), sku_internal=f'synthetic-{i}',
                inventory_code='INV-' + f'{i:06o}'.translate(codes),
                name=f'Camiseta {i // 10:05} Azul {i % 10 + 30}',
                brand=f'Marca {i // 10_000:02}', category='Camisetas',
                color='Azul', size=str(i % 10 + 30), unit='un',
                stock_loja=0, stock_deposito=5, current_stock=5,
                reserved_loja=0, reserved_deposito=0,
            ) for i in range(start, start + 1000)])
            db.execute(insert(StockMovement), [dict(
                item_id=uuid.UUID(int=i + 1), movement_type=MovementType.exit,
                quantity=1, quantity_before=6, quantity_after=5,
                location_from='loja', created_at=BASE + timedelta(seconds=i),
            ) for i in range(start, start + 1000)])
        db.commit()
        db.execute(text('ANALYZE inventory_items'))
        db.execute(text('ANALYZE stock_movements'))
        # Leaves ample CI margin while preventing a return to the 30-second UI timeout.
        db.execute(text("SET LOCAL statement_timeout = '10s'"))
        started = monotonic()
        first = list_items(db)
        record_property('first_page_ms', round((monotonic() - started) * 1000))
        second, last = list_items(db, page=2), list_items(db, page=count // 40)
        assert first['total'] == second['total'] == last['total'] == count
        assert len(first['items']) == len(second['items']) == len(last['items']) == 40
        assert first['items'][0]['id'] == uuid.UUID(int=10_000)
        assert first['items'][0]['replenishment_group'] == ['marca 00', 'camiseta 00999', 'camisetas', 'un']
        assert last['items'][-1]['id'] == uuid.UUID(int=40_001)
        assert not ({row['id'] for row in first['items']} & {row['id'] for row in second['items']})
        assert all(row['stock_loja'] == 0 and row['stock_deposito'] == 5
                   for page in (first, second, last) for row in page['items'])
