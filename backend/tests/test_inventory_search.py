"""Real queries on disposable catalogs; no production reads or AI requests."""
from datetime import datetime

import pytest
import sqlalchemy as sa
from sqlalchemy.orm import sessionmaker

from test_assistant import setup
from test_inventory_ocr import stock_app
from test_access_postgres import pg
from app.database import Base
from app.models import Usuario, Vendedor
from app.models.inventory import Item, Supplier
from app.services.inventory_search import search_filter


def seed(db):
    rows = [
        dict(sku_internal='BOSS-40', name='Runner', brand='Boss', category='Calçados > Tênis', size='40', color='Preto', group_key='boss'),
        dict(sku_internal='BOSS-41', name='Runner', brand='Boss', category='Calçados > Tênis', size='41', color='Branco', group_key='boss'),
        dict(sku_internal='ARMANI-7', name='Casual', brand='EA7 Empório Armani', category='Calçados > Tênis', size='7', color='Preto'),
        dict(sku_internal='ARMANI-75', name='Tênis Clássico', brand='Emporio Armani', size='7,5'),
        dict(sku_internal='ARMANI-11', name='Tênis', brand='Emporio Armani', size='11'),
        dict(sku_internal='OTHER-17', name='Tênis modelo 7', brand='Emporio Armani', size='17', barcode='7777777777777'),
        dict(sku_internal='SHIRT-S', name='Camiseta', brand='Boss', size='S'),
        dict(sku_internal='SHIRT-M', name='Essentials', brand='Boss', category='Camisetas', size='m'),
        dict(sku_internal='TSHIRT-M', name='T-Shirt', brand='Prada', size='M'),
        dict(sku_internal='SHIRT-P', name='Camiseta', brand='Boss', size='P'),
        dict(sku_internal='EA7', name='Referência especial', size='XL'),
        dict(sku_internal='41', name='Código curto', size='XL'),
        dict(sku_internal='LITERAL_%', name='Código literal', size='XL'),
        dict(sku_internal='DELETED-11', name='Tênis', size='11', deleted_at=datetime(2026, 1, 1)),
    ]
    db.add_all(Item(**row, current_stock=2, stock_loja=2, stock_deposito=0) for row in rows)
    db.commit()


CASES = [
    ('Tenis tamanho 11', {'ARMANI-11'}),
    ('armani 7', {'ARMANI-7', 'ARMANI-75'}),
    ('Boss 40', {'BOSS-40'}),
    ('Tenis Boss 41', {'BOSS-41'}),
    ('Camiseta tamanho S', {'SHIRT-S', 'SHIRT-P'}),
    ('T-shirt tamanho M', {'SHIRT-M', 'TSHIRT-M'}),
    ('CAMISETAS tam. m', {'SHIRT-M', 'TSHIRT-M'}),
    ('t shirt M', {'SHIRT-M', 'TSHIRT-M'}),
    ('tenis da boss no tamanho: 40', {'BOSS-40'}),
    ('EA7 Empório Armani tamanho 7', {'ARMANI-7', 'ARMANI-75'}),
    ('Tênis classico 7.5', {'ARMANI-75'}),
    ('armani tamanho 7,50', {'ARMANI-7', 'ARMANI-75'}),
    ('boss tamanho 40.0', {'BOSS-40'}),
    ('camiseta size M', {'SHIRT-M', 'TSHIRT-M'}),
    ('sneakers boss talle 41', {'BOSS-41'}),
    ('S', {'SHIRT-S', 'SHIRT-P'}),
    ('7', {'ARMANI-7', 'ARMANI-75', 'BOSS-40'}),
    ('41', {'41'}),
    ('7777777777777', {'OTHER-17'}),
    ('BOSS-41', {'BOSS-41'}),
    ('EA7', {'EA7'}),  # Literal identity, not size 7.
    ('LITERAL_%', {'LITERAL_%'}),
    ('%', {'LITERAL_%'}),
    ('tenis tamanho 12', set()),
    ('tenis boss 7', {'BOSS-40'}),
    ("' OR 1=1 --", set()),
]


@pytest.mark.parametrize('term,expected', CASES)
def test_search_examples_and_literal_codes(stock_app, term, expected):
    factory, client, _ = stock_app
    with factory() as db:
        seed(db)
    response = client.get('/api/inventory/items', params={'search': term})
    assert response.status_code == 200, response.text
    assert {x['sku_internal'] for x in response.json()['items']} == expected
    assert response.json()['total'] == len(expected)


def test_pagination_facets_and_groups_require_one_matching_variant(stock_app):
    factory, client, _ = stock_app
    with factory() as db:
        seed(db)
    result = client.get('/api/inventory/items', params={'search': 'camiseta M', 'page_size': 1, 'page': 2}).json()
    assert result['total'] == 2 and len(result['items']) == 1
    assert client.get('/api/inventory/items', params={'search': 'camiseta M', 'brand': 'Prada'}).json()['total'] == 1
    # Black exists, and 41 exists, but not on the same item in this grade.
    assert client.get('/api/inventory/groups', params={'search': 'tenis boss preto 41'}).json() == []
    assert client.get('/api/inventory/groups', params={'search': 'tenis boss 41', 'brand': 'Prada'}).json() == []
    groups = client.get('/api/inventory/groups', params={'search': 'tenis boss 41'}).json()
    assert len(groups) == 1
    assert {item['size'] for item in groups[0]['items']} == {'40', '41'}
    assert groups[0]['matching_count'] == 1  # The other size is context, not another match.
    assert client.get('/api/inventory/groups').json()[0]['matching_count'] == 2
    assert client.get('/api/inventory/groups', params={'brand': 'Boss'}).json()[0]['matching_count'] == 2
    assert client.get('/api/inventory/groups', params={'search': 'calçados'}).json()[0]['matching_count'] == 2
    for path in ('items', 'groups'):
        assert client.get(f'/api/inventory/{path}', params={'search': 'a' * 257}).status_code == 422


def test_uncategorized_filter_handles_legacy_blanks_and_group_variant_matching(stock_app):
    factory, client, _ = stock_app
    with factory() as db:
        db.add_all([
            Item(sku_internal='UNCAT-NULL', name='Sem categoria null', brand='Boss', group_key='no-category'),
            Item(sku_internal='UNCAT-BLANK', name='Sem categoria vazia', brand='Boss', group_key='no-category'),
            Item(sku_internal='UNCAT-SPACES', name='Sem categoria espaços', brand='Prada', group_key='mixed'),
            Item(sku_internal='CAT-ONE', name='Com categoria', brand='Boss', category='Camisetas', group_key='mixed'),
            Item(sku_internal='UNCAT-DELETED', name='Excluído', deleted_at=datetime(2026, 1, 1)),
        ])
        db.commit()
        # Preserve historical blank categories that normal ORM writes normalize away.
        db.execute(sa.text("UPDATE inventory_items SET category='' WHERE sku_internal='UNCAT-BLANK'"))
        db.execute(sa.text("UPDATE inventory_items SET category='   ' WHERE sku_internal='UNCAT-SPACES'"))
        db.commit()

    uncategorized = {'category': '__uncategorized__', 'include_images': False}
    listed = client.get('/api/inventory/items', params=uncategorized)
    assert listed.status_code == 200, listed.text
    assert listed.json()['total'] == 3
    assert {item['sku_internal'] for item in listed.json()['items']} == {
        'UNCAT-NULL', 'UNCAT-BLANK', 'UNCAT-SPACES',
    }
    groups = client.get('/api/inventory/groups', params=uncategorized)
    assert groups.status_code == 200, groups.text
    by_key = {group['group_key']: group for group in groups.json()}
    assert {key: group['matching_count'] for key, group in by_key.items()} == {
        'no-category': 2, 'mixed': 1,
    }
    assert {item['sku_internal'] for item in by_key['mixed']['items']} == {'UNCAT-SPACES', 'CAT-ONE'}

    # Category and brand must match the same variant in a grade.
    boss = {**uncategorized, 'brand': 'Boss'}
    assert client.get('/api/inventory/items', params=boss).json()['total'] == 2
    assert {group['group_key'] for group in client.get('/api/inventory/groups', params=boss).json()} == {'no-category'}
    assert client.get('/api/inventory/items', params={'category': 'Camisetas'}).json()['total'] == 1


def test_inactive_group_filter_returns_only_inactive_members(stock_app):
    factory, client, _ = stock_app
    with factory() as db:
        db.add_all([
            Item(sku_internal='MIX-ACTIVE', name='Misto ativo', group_key='mixed', is_active=True, current_stock=5),
            Item(sku_internal='MIX-INACTIVE', name='Misto inativo', group_key='mixed', is_active=False, current_stock=2),
            Item(sku_internal='ONLY-INACTIVE', name='Somente inativo', group_key='inactive', is_active=False, current_stock=3),
            Item(sku_internal='ONLY-ACTIVE', name='Somente ativo', group_key='active', is_active=True, current_stock=7),
            Item(sku_internal='DELETED-INACTIVE', name='Excluído', group_key='deleted', is_active=False,
                 deleted_at=datetime(2026, 1, 1)),
        ])
        db.commit()

    response = client.get('/api/inventory/groups', params={'status': 'inactive', 'include_images': False})
    assert response.status_code == 200, response.text
    groups = {group['group_key']: group for group in response.json()}
    assert set(groups) == {'mixed', 'inactive'}
    assert {key: group['matching_count'] for key, group in groups.items()} == {'mixed': 1, 'inactive': 1}
    assert {key: [item['sku_internal'] for item in group['items']] for key, group in groups.items()} == {
        'mixed': ['MIX-INACTIVE'], 'inactive': ['ONLY-INACTIVE'],
    }
    assert {key: group['total_stock'] for key, group in groups.items()} == {'mixed': 2, 'inactive': 3}

    normal_groups = {group['group_key']: group for group in client.get('/api/inventory/groups').json()}
    assert set(normal_groups) == {'mixed', 'active'}
    assert [item['sku_internal'] for item in normal_groups['mixed']['items']] == ['MIX-ACTIVE']


def test_assistant_combines_attributes_without_broadening_stock_totals(stock_app):
    from app.services.assistant_queries import StockArgs, query_stock
    factory, _, _ = stock_app
    with factory() as db:
        seed(db)
        result = query_stock(db, StockArgs(termo='Tênis Boss 41'))
        assert [row['sku'] for row in result['resultados']] == ['BOSS-41']
        assert result['unidades'] == 2


def test_postgresql_search_matches_sqlite_semantics(pg):
    engine, schema = pg
    isolated = sa.create_engine(engine.url, connect_args={'options': f'-csearch_path={schema}'})
    try:
        Base.metadata.create_all(isolated, tables=[m.__table__ for m in (Usuario, Vendedor, Supplier, Item)])
        factory = sessionmaker(bind=isolated)
        with factory() as db:
            seed(db)
            # The inventory list must accept a printed QR identity on PostgreSQL.
            # A constant numeric rank in ORDER BY used to be parsed as an
            # invalid column position, while the PDV barcode route still worked.
            from app.api.endpoints.inventory import list_items
            code = db.query(Item.inventory_code).filter(Item.sku_internal == 'BOSS-40').scalar()
            result = list_items(
                receiving_lot_id=None, search=code, category=None, brand=None,
                location=None, size=None, color=None, item_status=None,
                supplier_id=None, sort_by=None, ungrouped_only=False,
                location_stock=None, page=1, page_size=50, include_images=False,
                db=db, current_user=None,
            )
            assert result.total == 1
            assert result.items[0].inventory_code == code
            from app.api.endpoints.inventory import get_groups
            matching_groups = get_groups(
                search=code, brand=None, category=None, item_status=None,
                location_stock=None, include_images=False, db=db, current_user=None,
            )
            assert len(matching_groups) == 1
            assert matching_groups[0].matching_count == 1
            for term, expected in CASES:
                rows = db.query(Item.sku_internal).filter(Item.deleted_at.is_(None), search_filter(db, term)).all()
                assert {row[0] for row in rows} == expected, term
            from app.api.endpoints.inventory import get_groups, get_alerts_summary
            groups = get_groups(search='tenis boss 41', brand=None, category=None, item_status=None,
                                location_stock=None, include_images=False, db=db, current_user=None)
            assert len(groups) == 1 and groups[0].matching_count == 1 and len(groups[0].items) == 2
            summary = get_alerts_summary(db=db, current_user=None)
            assert summary.total_active_items == 13 and summary.grouped_items_count == 2
    finally:
        isolated.dispose()


def test_recent_order_preserves_default_and_is_stable_across_pages(stock_app):
    import uuid
    factory, client, _ = stock_app
    with factory() as db:
        for index, name, day in [(1, 'Alpha', 1), (2, 'Zulu', 3), (3, 'Beta', 3), (4, 'Other', 4)]:
            db.add(Item(id=uuid.UUID(f'aaaaaaaa-0000-0000-0000-{index:012d}'), sku_internal=f'NEW-{index}', name=name,
                        category='Camisetas' if index < 4 else 'Calçados',
                        created_at=datetime(2026, 10, day), current_stock=0, stock_loja=0, stock_deposito=0))
        db.commit()
    params = {'category': 'Camisetas', 'page_size': 1, 'include_images': False}
    default = client.get('/api/inventory/items', params=params).json()
    assert default['items'][0]['name'] == 'Alpha'
    ids = []
    for page in range(1, 4):
        response = client.get('/api/inventory/items', params={**params, 'sort_by': 'created_at', 'page': page})
        assert response.status_code == 200, response.text
        assert response.json()['total'] == 3
        ids.append(response.json()['items'][0]['sku_internal'])
    assert ids == ['NEW-3', 'NEW-2', 'NEW-1']


def test_search_counts_in_one_scan_and_preserves_empty_page_total(stock_app):
    factory, client, _ = stock_app
    with factory() as db:
        seed(db)
        engine = db.bind
    statements = []
    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)
    sa.event.listen(engine, 'before_cursor_execute', capture)
    try:
        result = client.get('/api/inventory/items', params={'search': 'camiseta', 'include_images': False, 'page_size': 1})
    finally:
        sa.event.remove(engine, 'before_cursor_execute', capture)
    assert result.status_code == 200
    assert result.json()['total'] == 4
    assert len([sql for sql in statements if 'count(' in sql.lower()]) == 1
    assert any('OVER ()' in sql for sql in statements)
    beyond = client.get('/api/inventory/items', params={'search': 'camiseta', 'include_images': False, 'page': 10, 'page_size': 1}).json()
    assert beyond['total'] == 4 and beyond['items'] == []
    empty = client.get('/api/inventory/items', params={'search': 'inexistentezzzz', 'include_images': False}).json()
    assert empty['total'] == 0 and empty['items'] == [] and empty['total_pages'] == 1
    statements.clear()
    sa.event.listen(engine, 'before_cursor_execute', capture)
    try:
        originals = client.get('/api/inventory/items', params={'search': 'camiseta', 'include_images': True})
    finally:
        sa.event.remove(engine, 'before_cursor_execute', capture)
    assert originals.status_code == 200 and originals.json()['total'] == 4
    assert not any('OVER ()' in sql for sql in statements)
