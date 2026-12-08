"""A picking route over lightweight SQL columns, before paging or loading photos."""
from sqlalchemy import and_, case, func, literal, select

from ..models.inventory import Item
from .inventory_grade_management import LEGACY_NAME_SIZES
from .inventory_search import normalizer


def picking_order(db, query, history, search):
    normalize = normalizer(db)
    clean = lambda column: func.trim(normalize(column))
    brand = clean(Item.brand)
    compact_brand = func.replace(brand, ' ', '')
    brand = case(
        (compact_brand.in_(['dg', 'd&g', 'dolcegabbana', 'dolce&gabbana']), 'dolce & gabbana'),
        (brand == 'ea7 emporio armani', 'emporio armani'), else_=brand)
    base = query.outerjoin(history, history.c.item_id == Item.id).with_entities(
        Item.id.label('id'), brand.label('brand'), clean(Item.name).label('model'),
        clean(Item.size).label('size'), clean(Item.color).label('color'),
        clean(Item.category).label('category'), clean(Item.unit).label('unit'),
        history.c.last_store_exit_at.label('last_exit'),
        case((history.c.item_id.isnot(None), 1), else_=0).label('has_history'),
        (search.rank if search else literal(0)).label('rank'),
    ).cte('replenishment_candidates').prefix_with('MATERIALIZED', dialect='postgresql')
    # Strip only whole suffixes confirmed by structured fields, in either order.
    # PostgreSQL inlines single-use CTEs by default. Each suffix refers to the
    # previous model repeatedly, expanding exponentially through sort/window keys.
    # Fence these metadata-only stages to bound planning memory and evaluate each
    # transformation once per candidate. SQLite keeps its existing CTE syntax.
    for index, field in enumerate(('size', 'color', 'size', 'color')):
        name, suffix = base.c.model, literal(' ') + base.c[field]
        length = func.length(name) - func.length(suffix)
        stem = case((and_(base.c[field] != '', length > 0,
                          func.substr(name, length + 1) == suffix),
                     func.rtrim(func.substr(name, 1, length))), else_=name)
        base = select(*(stem.label('model') if c.key == 'model' else c for c in base.c)).cte(
            f'replenishment_stem_{index}').prefix_with('MATERIALIZED', dialect='postgresql')
    # Legacy letter sizes are safe to remove; model numbers are never stripped.
    name = base.c.model
    legacy = case(*[(and_(base.c.size == '', func.length(name) > len(size) + 1,
                         func.substr(name, func.length(name) - len(size)) == ' ' + size.lower()),
                    func.rtrim(func.substr(name, 1, func.length(name) - len(size) - 1)))
                   for size in sorted(LEGACY_NAME_SIZES)], else_=name)
    base = select(*(legacy.label('model') if c.key == 'model' else c for c in base.c)).cte(
        'replenishment_models').prefix_with('MATERIALIZED', dialect='postgresql')
    family = [base.c.brand, base.c.model, base.c.category, base.c.unit]
    ranked = select(*base.c,
        func.min(base.c.rank).over(partition_by=base.c.brand).label('brand_rank'),
        func.min(base.c.rank).over(partition_by=family).label('model_rank'),
        func.max(base.c.last_exit).over(partition_by=family).label('model_last_exit'),
        func.max(base.c.has_history).over(partition_by=family).label('model_history'),
    ).cte('replenishment_route')
    c = ranked.c
    order = [c.brand_rank, (c.brand == '').asc(), c.brand,
             c.model_rank, c.model_last_exit.desc().nullslast(), c.model_history.desc(),
             c.model, c.category, c.unit, c.rank,
             c.last_exit.desc().nullslast(), c.has_history.desc(),
             func.lower(Item.name), Item.id]
    return ranked, order
