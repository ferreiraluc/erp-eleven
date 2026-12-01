"""A basket confirmation is one sale, including cloned tabs and network retries."""
import hashlib
import json
from fastapi import HTTPException
from sqlalchemy import text
from ..models.pdv import PdvSale
from .access_policy import require_sale_owner


def previous_checkout(db, body, user):
    if not body.request_id:
        return None, None  # Existing installed clients remain compatible.
    fingerprint = hashlib.sha256(json.dumps(body.model_dump(mode='json', exclude={'request_id'}),
        sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()).hexdigest()
    if db.bind.dialect.name == 'postgresql':
        key = int.from_bytes(hashlib.sha256(b'pdv-checkout:' + body.request_id.bytes).digest()[:8], 'big', signed=True)
        db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': key})
    previous = db.query(PdvSale).filter(PdvSale.checkout_request_id == body.request_id).first()
    if previous:
        if previous.created_by != user.id or previous.checkout_fingerprint != fingerprint:
            raise HTTPException(409, 'Este atendimento já foi concluído com outra confirmação. Confira a venda antes de abrir um novo atendimento.')
        require_sale_owner(user, previous.vendedor_id, pdv=True)
    return previous, fingerprint
