"""Record committed mutations without passwords, documents, payloads or query strings."""
import uuid
from decimal import Decimal
from datetime import date, datetime
from enum import Enum
from sqlalchemy import event, inspect, select
from sqlalchemy.orm import Session
from ..models.access import AuditEvent, now

INTERNAL = {'audit_events', 'activity_spans', 'auth_sessions', 'assistant_messages',
            'assistant_deliveries', 'assistant_knowledge', 'sales_bi_workbooks',
            'login_throttles', 'scheduled_runs', 'assistant_whatsapp_bridges', 'assistant_whatsapp_media'}
SAFE_VALUES = {'status', 'state', 'ativo', 'active', 'is_active', 'role', 'sales_scope',
               'current_stock', 'stock_loja', 'stock_deposito', 'quantity', 'quantity_before',
               'quantity_after', 'total_gs', 'valor_bruto', 'valor_liquido', 'moeda',
               'sale_price', 'cost_price', 'label_status', 'tipo', 'aprovada',
               'group_key', 'stock_loja_before', 'stock_loja_after'}  # Grade moves retain before/after identities in product history.
SECRET_FIELDS = {'senha_hash', 'auth_version', 'token_hash', 'token', 'webhook_secret',
                 'document_pdf', 'pdf', 'image_data', 'additional_images', 'photo_references', 'snapshot', 'payload', 'response', 'text',
                 'content', 'data', 'raw_data', 'lines', 'config'}
MODULES = {
    'usuarios': 'usuarios', 'users': 'usuarios', 'access': 'usuarios', 'auth': 'conta',
    'vendedores': 'vendors', 'funcionarios': 'vendors', 'folgas': 'vendors',
    'inventory_items': 'inventory', 'stock_movements': 'inventory', 'suppliers': 'inventory',
    'inventory_sessions': 'inventory', 'inventory_session_items': 'inventory',
    'inventory_receiving_lots': 'inventory', 'inventory_receiving_lot_items': 'inventory',
    'inventory-labels': 'inventory', 'label_templates': 'inventory', 'ocr': 'inventory', 'product-photo': 'inventory',
    'rastreamentos': 'rastreamento', 'pedido_anexos': 'pedidos', 'tags_status': 'pedidos', 'tags': 'pedidos',
    'pedido_items': 'pedidos', 'pedido_payments': 'pedidos', 'pedido_operations': 'pedidos',
    'pedido_payment_refunds': 'pedidos', 'pedido_archive_operations': 'pedidos',
    'saved_addresses': 'enderecos', 'print_layouts': 'enderecos', 'print_jobs': 'enderecos',
    'print_devices': 'enderecos', 'print_senders': 'enderecos', 'freight_orders': 'enderecos',
    'freight_webhooks': 'enderecos', 'address-manager': 'enderecos', 'printing': 'enderecos', 'freight': 'enderecos',
    'assistant_identities': 'assistente', 'assistant_notes': 'assistente', 'assistant_actions': 'assistente', 'assistant': 'assistente',
    'sales_bi_config': 'bi-vendas', 'sales-bi': 'bi-vendas',
    'exchange_rates': 'exchange-rates', 'money_transfers': 'vendas', 'money-transfers': 'vendas',
    'excel-import': 'vendas', 'comprovantes': 'vendas', 'cambistas': 'vendas',
    'pdv_clientes': 'pdv', 'pdv_sales': 'pdv', 'pdv_sale_items': 'pdv', 'pdv_payments': 'pdv', 'pdv_fiado_movements': 'fiado',
    'pdv_sale_events': 'pdv',
}


def module_name(value):
    return MODULES.get(value, value)


def actor(user, source='web', **context):
    return {'user_id': user.id, 'actor_name': user.nome, 'source': source, **context}


def bind_actor(db, user, source=None, **context):
    previous = db.info.get('audit_actor', {})
    same_user = previous.get('user_id') == user.id
    # Services may rebind the authenticated user inside a confirmed operation.
    # Keep its exact correlation/channel; never carry another actor's context.
    inherited = {key: previous[key] for key in ('request_id', 'route', 'method')
                 if same_user and key in previous}
    channel = source if source is not None else previous.get('source', 'web') if same_user else 'web'
    value = actor(user, channel, **{**inherited, **context})
    db.info['audit_actor'] = value
    return value


def record(db, action, module, **details):
    db.add(AuditEvent(**{**db.info.get('audit_actor', {}), 'action': action,
                        'module': module_name(module), 'changes': {}, **details}))


def scalar(value):
    if isinstance(value, Enum): return value.value
    if isinstance(value, (date, datetime)): return value.isoformat()
    if isinstance(value, Decimal): return str(value)
    if isinstance(value, uuid.UUID): return str(value)
    if isinstance(value, (str, int, float, bool)) or value is None: return value
    return None


def sale_snapshots(db, objects):
    """Freeze safe sale facts in this transaction, without loading private ORM fields."""
    sales_by_table = {}
    for obj in objects:
        table = inspect(obj).mapper.local_table.name
        if table in ('pdv_sales', 'vendas'):
            sales_by_table.setdefault(table, {})[obj.id] = obj
    snapshots = {}
    for table, sales in sales_by_table.items():
        if table == 'pdv_sales':
            from ..models.pdv import PdvSale as Sale
            from ..models.usuario import Usuario as Seller
            fields = {'seller_id': 'vendedor_id', 'total_gs': 'total_gs',
                      'usd_rate_gs': 'usd_rate_gs', 'status': 'status'}
        else:
            from ..models.venda import Venda as Sale
            from ..models.vendedor import Vendedor as Seller
            fields = {'seller_id': 'vendedor_id', 'amount': 'valor_bruto', 'currency': 'moeda'}
        # A deleted row is no longer in the table. Only its already loaded facts
        # can be retained; never lazy-load relationships or private sale details.
        facts = {sale_id: {key: inspect(obj).dict.get(attr) for key, attr in fields.items()}
                 for sale_id, obj in sales.items()}
        sale_ids = list(sales)
        for offset in range(0, len(sale_ids), 250):
            rows = db.connection().execute(select(Sale.id, *(getattr(Sale, attr).label(key)
                for key, attr in fields.items())).where(Sale.id.in_(sale_ids[offset:offset + 250])))
            for row in rows:
                facts[row.id] = {key: row._mapping[key] for key in fields}
        seller_ids = list({values['seller_id'] for values in facts.values() if values['seller_id'] is not None})
        names = {}
        for offset in range(0, len(seller_ids), 250):
            rows = db.connection().execute(select(Seller.id, Seller.nome)
                .where(Seller.id.in_(seller_ids[offset:offset + 250])))
            names.update({row.id: row.nome for row in rows})
        snapshots[table] = {sale_id: {**{key: scalar(value) for key, value in values.items()},
                                   'seller_name': names.get(values['seller_id'])}
                            for sale_id, values in facts.items()}
    return snapshots


def operation_context(obj, table, products, sales):
    """Persist only structural IDs and product/quantity facts, never private payloads."""
    context = {}
    sale_id = None
    if table == 'pdv_sales':
        sale_id = obj.id
    elif table in ('pdv_sale_items', 'pdv_payments', 'pdv_fiado_movements', 'pdv_sale_events'):
        sale_id = obj.sale_id
    elif table == 'stock_movements' and obj.reference_type == 'pdv_sale':
        sale_id = obj.reference_id
    elif table == 'print_jobs' and obj.source == 'pdv_receipt':
        sale_id = (obj.snapshot or {}).get('sale_id')
    if sale_id:
        try: context['sale_id'] = str(uuid.UUID(str(sale_id)))
        except (ValueError, TypeError, AttributeError): pass
    if table in sales:
        context['sale' if table == 'pdv_sales' else 'operational_sale'] = sales[table][obj.id]
    if table == 'pdv_sale_items':
        context['product'] = {'id': str(obj.item_id) if obj.item_id else None, 'name': obj.item_name, 'code': obj.item_sku}
    if table == 'pdv_payments':
        context['payment'] = {key: scalar(getattr(obj, key)) for key in ('method', 'currency', 'amount_original', 'amount_gs', 'card_fee_percent', 'card_fee_gs')}
    if table == 'inventory_items':
        context['product'] = products.get(obj.id) or {'id': str(obj.id), 'name': obj.name, 'code': obj.inventory_code or obj.sku_internal}
    if table == 'stock_movements':
        context['movement'] = {key: scalar(getattr(obj, key)) for key in (
            'item_id', 'movement_type', 'quantity', 'quantity_before', 'quantity_after',
            'stock_loja_before', 'stock_loja_after')}
        for key in ('location_from', 'location_to'):
            value = getattr(obj, key)
            if value in ('loja', 'deposito'): context['movement'][key] = value
        product = products.get(obj.item_id)
        if product: context['product'] = product
    return context


@event.listens_for(Session, 'after_flush')
def audit_flush(db, context):
    if not db.info.get('audit_enabled') or not db.info.get('audit_actor'):
        return
    objects = list(db.new) + list(db.dirty) + list(db.deleted)
    product_ids = set()
    for obj in objects:
        table = inspect(obj).mapper.local_table.name
        if table == 'stock_movements': product_ids.add(obj.item_id)
        elif table == 'inventory_items': product_ids.add(obj.id)
    products = {}
    if product_ids:
        from ..models.inventory import Item
        # One bounded projection also covers products loaded with load_only;
        # don't trigger a lazy query per item or fetch any image/description.
        rows = db.connection().execute(select(Item.id, Item.name, Item.inventory_code, Item.sku_internal)
                                       .where(Item.id.in_(product_ids)))
        products = {row.id: {'id': str(row.id), 'name': row.name, 'code': row.inventory_code or row.sku_internal} for row in rows}
    sales = sale_snapshots(db, objects)
    for action, objects in [('create', db.new), ('update', db.dirty), ('delete', db.deleted)]:
        for obj in list(objects):
            state = inspect(obj)
            table = state.mapper.local_table.name
            if table in INTERNAL or table.startswith(('notification', 'quality_')):
                continue
            if table == 'usuarios' and action == 'update':
                changed = {col.key for col in state.mapper.column_attrs if state.attrs[col.key].history.has_changes()}
                if changed <= {'ultimo_login', 'updated_at'}:
                    continue  # The explicit login event already records this access.
            changes = {}
            for col in state.mapper.column_attrs:
                if col.key in SECRET_FIELDS or any(s in col.key.lower() for s in ('password','secret','token')):
                    continue
                history = state.attrs[col.key].history
                if action == 'update' and not history.has_changes():
                    continue
                if col.key in SAFE_VALUES:
                    changes[col.key] = {'before': scalar(history.deleted[0]) if history.deleted else None,
                                        'after': scalar(getattr(obj, col.key)) if action != 'delete' else None}
                else:
                    changes[col.key] = {'changed': True}
            if action == 'update' and not changes:
                continue
            operation_info = operation_context(obj, table, products, sales)
            if operation_info: changes['_context'] = operation_info
            db.connection().execute(AuditEvent.__table__.insert().values(
                id=uuid.uuid4(), occurred_at=now(), **db.info['audit_actor'], action=action,
                module=module_name(table), entity=table, entity_id=str(getattr(obj, 'id', ''))[:100], changes=changes))


@event.listens_for(Session, 'do_orm_execute', retval=True)
def audit_bulk(state):
    result = state.invoke_statement()
    db = state.session
    if (state.is_update or state.is_delete) and db.info.get('audit_enabled') and db.info.get('audit_actor'):
        table = getattr(getattr(state.statement, 'table', None), 'name', '')
        if table and table not in INTERNAL and not table.startswith(('notification', 'quality_')):
            db.connection().execute(AuditEvent.__table__.insert().values(
                id=uuid.uuid4(), occurred_at=now(), **db.info['audit_actor'],
                action='bulk_update' if state.is_update else 'bulk_delete', module=module_name(table),
                entity=table, changes={'affected_rows': max(0, getattr(result, 'rowcount', 0))}))
    return result
