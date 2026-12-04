"""One atomic receipt for reviewed movements; never retry a partial stock write."""
import hashlib
import uuid
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import defer
from ..models.inventory import Item
from ..models.access import AuditEvent
from .inventory_service import create_movement, StockMovementError
from .user_audit import bind_actor


def apply(db, request, user):
    operation = uuid.uuid5(uuid.NAMESPACE_URL, f'eleven:movement:{user.id}:{request.request_key}')
    fingerprint = hashlib.sha256(request.model_dump_json().encode()).hexdigest()
    try:
        if db.bind.dialect.name == 'postgresql':
            key = int.from_bytes(hashlib.sha256(operation.bytes).digest()[:8], 'big', signed=True)
            db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': key})
        previous = db.get(AuditEvent, operation)
        if previous:
            if previous.user_id != user.id or previous.changes.get('request_hash') != fingerprint:
                raise HTTPException(409, 'A solicitação já existe com outros dados.')
            result = {**previous.changes['result'], 'already_applied': True}
            db.commit()
            return result
        entries = sorted(request.items, key=lambda row: str(row.item_id))
        rows = db.query(Item).options(defer(Item.image_data)).filter(
            Item.id.in_([row.item_id for row in entries])).order_by(Item.id).with_for_update().populate_existing().all()
        if len(rows) != len(entries) or any(row.deleted_at for row in rows):
            raise HTTPException(409, 'Um produto não está mais disponível. Atualize a seleção.')
        by_id = {row.id: row for row in rows}
        for entry in entries:
            row = by_id[entry.item_id]
            actual = (row.stock_loja, row.stock_deposito, row.current_stock, row.reserved_loja, row.reserved_deposito)
            expected = (entry.expected_loja, entry.expected_deposito, entry.expected_total,
                        entry.expected_reserved_loja, entry.expected_reserved_deposito)
            if actual != expected:
                raise HTTPException(409, f'O saldo ou reserva de {row.name} mudou. Feche e confira novamente; nada foi movimentado.')
        bind_actor(db, user, route='/api/inventory/movements/reviewed-batch', method='POST')
        for entry in entries:
            payload = entry.model_dump(exclude={key for key in type(entry).model_fields if key.startswith('expected_')})
            payload.update(reference_type='inventory_movement_batch', reference_id=str(operation))
            create_movement(db=db, created_by=user.id, **payload)
        result = {'count': len(entries), 'already_applied': False}
        db.add(AuditEvent(id=operation, user_id=user.id, actor_name=user.nome, action='update',
            module='inventory', entity='inventory_movement_batch', entity_id=str(operation),
            request_id=str(request.request_key), source='web',
            changes={'request_hash': fingerprint, 'result': result}))
        db.commit()
        return result
    except StockMovementError as exc:
        db.rollback()
        raise HTTPException(exc.status_code, str(exc)) from None
    except Exception:
        db.rollback()
        raise
