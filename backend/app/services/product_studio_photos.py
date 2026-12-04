"""Reuse approved images with a bounded, user-bound preview and atomic receipt."""
import hashlib
import json
import time
import uuid

import jwt
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import load_only

from ..config import settings
from ..models.access import AuditEvent
from ..models.inventory import Item
from ..models.product_studio import ProductStudioJob as Job
from . import product_studio as studio
from . import product_media_onedrive as archive
from .inventory_colors import color_key
from .user_audit import bind_actor

MAX_ITEMS = 100
TTL = 900


def approved(db, identity):
    job = db.query(Job).join(Item, Job.item_id == Item.id).filter(
        Job.id == identity, Item.deleted_at.is_(None)).first()
    if not job:
        raise HTTPException(404, 'image_not_found')
    if job.status != 'approved' or not job.gallery_sha256:
        raise HTTPException(409, 'photo_approval_required')
    return job


def summary(item):
    return {'id': str(item.id), 'name': item.name, 'color': item.color, 'size': item.size,
            'inventory_code': item.inventory_code or item.sku_internal, 'group_key': item.group_key}


def grade(db, identity):
    job = approved(db, identity)
    item = db.get(Item, job.item_id)
    query = db.query(Item).options(load_only(Item.id, Item.name, Item.color, Item.size,
        Item.inventory_code, Item.sku_internal, Item.group_key)).filter(Item.deleted_at.is_(None))
    query = query.filter(Item.group_key == item.group_key) if item.group_key else query.filter(Item.id == item.id)
    count = query.count()
    rows = query.order_by(Item.color, Item.size, Item.id).limit(MAX_ITEMS).all()
    return {'group_key': item.group_key, 'total': count, 'limit': MAX_ITEMS,
            'items': [{**summary(row), 'same_color': bool(color_key(item.color)) and
                       color_key(row.color) == color_key(item.color)} for row in rows]}


def targets(db, ids, *, lock=False):
    query = db.query(Item).options(load_only(Item.id, Item.name, Item.color, Item.size,
        Item.group_key, Item.inventory_code, Item.sku_internal, Item.deleted_at,
        Item.image_data, Item.additional_images)).filter(Item.id.in_(ids)).order_by(Item.id)
    if lock:
        query = query.with_for_update().populate_existing()
    rows = query.all()
    if len(rows) != len(ids) or any(row.deleted_at for row in rows):
        raise HTTPException(409, 'photo_targets_changed')
    return rows


def version(item):
    return studio.digest(json.dumps({'name': item.name, 'color': item.color, 'size': item.size,
        'group': item.group_key, 'primary': studio.digest(item.image_data or ''),
        'additional': [studio.digest(p) for p in item.additional_images or []]}, sort_keys=True))


def placement(item, photo_hash, mode):
    photos = [p for p in [item.image_data, *(item.additional_images or [])] if p]
    matches = [p for p in photos if studio.digest(p) == photo_hash]
    if (mode == 'additional' and matches) or (mode == 'primary' and item.image_data and
                                            studio.digest(item.image_data) == photo_hash):
        return 'unchanged'
    if not matches and len(photos) >= 5:
        return 'full'
    if mode == 'additional' and not item.image_data:
        return 'needs_primary'
    return 'ready'


def preview(db, identity, request, user):
    job = approved(db, identity)
    rows = targets(db, request.item_ids)
    issued = int(time.time())
    claims = {'purpose': 'studio-photo-apply', 'sub': str(user.id), 'jti': str(uuid.uuid4()),
              'iat': issued, 'exp': issued + TTL, 'job': str(job.id),
              'photo': job.gallery_sha256, 'placement': request.placement,
              'items': {str(row.id): version(row) for row in rows}}
    results = [{**summary(row), 'status': placement(row, job.gallery_sha256, request.placement),
                'different_color': color_key(row.color) != color_key(job.product_snapshot.get('color'))}
               for row in rows]
    return {'preview_token': jwt.encode(claims, settings.SECRET_KEY, algorithm='HS256'),
            'placement': request.placement, 'items': results,
            'ready_count': sum(row['status'] == 'ready' for row in results),
            'skipped_count': sum(row['status'] != 'ready' for row in results)}


def claims(token, identity, user):
    try:
        data = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'])
        if (data['purpose'] != 'studio-photo-apply' or data['sub'] != str(user.id)
                or data['job'] != str(identity) or data['placement'] not in ('primary', 'additional')
                or not 1 <= len(data['items']) <= MAX_ITEMS or data['exp'] - data['iat'] != TTL):
            raise ValueError()
        uuid.UUID(data['jti'])
        for identity in data['items']:
            uuid.UUID(identity)
        return data
    except (jwt.InvalidTokenError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(409, 'photo_preview_expired') from None


def compact_photo(db, job):
    # Usually reuse the exact compact bytes already approved, even after archiving.
    item = db.get(Item, job.item_id)
    for photo in [item.image_data, *(item.additional_images or [])]:
        if photo and studio.digest(photo) == job.gallery_sha256:
            return photo
    raw = job.image_bytes
    if not raw and job.archive_item_id:
        drive, remote, checksum = job.archive_drive_id, job.archive_item_id, job.image_sha256
        db.rollback()  # No open transaction while contacting external storage.
        try:
            raw = archive.download(drive, remote, checksum)
        except archive.MediaArchiveError:
            raise HTTPException(503, 'archive_unavailable') from None
    if not raw:
        raise HTTPException(404, 'image_not_found')
    return studio.data_url(studio.compress_image(raw, edge=1200, limit=250_000))


def apply(db, identity, request, user):
    data = claims(request.preview_token, identity, user)
    operation = uuid.uuid5(uuid.NAMESPACE_URL, f'eleven:studio-photo:{user.id}:{data["jti"]}')
    fingerprint = studio.digest(request.preview_token)

    def previous():
        receipt = db.get(AuditEvent, operation)
        if receipt:
            if receipt.user_id != user.id or receipt.changes.get('preview_hash') != fingerprint:
                raise HTTPException(409, 'photo_preview_expired')
            return {**receipt.changes['result'], 'already_applied': True}

    result = previous()
    if result:
        return result
    photo = compact_photo(db, approved(db, identity))
    if studio.digest(photo) != data['photo']:
        raise HTTPException(409, 'photo_targets_changed')
    try:
        if db.bind.dialect.name == 'postgresql':
            key = int.from_bytes(hashlib.sha256(str(operation).encode()).digest()[:8], 'big', signed=True)
            db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': key})
        result = previous()
        if result:
            db.commit()
            return result
        job = approved(db, identity)
        if job.gallery_sha256 != data['photo']:
            raise HTTPException(409, 'photo_targets_changed')
        rows = targets(db, [uuid.UUID(i) for i in data['items']], lock=True)
        if {str(row.id): version(row) for row in rows} != data['items']:
            raise HTTPException(409, 'photo_targets_changed')
        bind_actor(db, user, route='/api/product-studio/jobs/apply-photo', method='POST')
        changed, skipped = [], []
        for row in rows:
            state = placement(row, data['photo'], data['placement'])
            if state != 'ready':
                skipped.append({'id': str(row.id), 'status': state})
                continue
            if data['placement'] == 'primary':
                # Promotion keeps all prior photos, without duplicating this image.
                previous_photos = [p for p in [row.image_data, *(row.additional_images or [])]
                                   if p and studio.digest(p) != data['photo']]
                row.image_data, row.additional_images = photo, previous_photos
            else:
                row.additional_images = [*(row.additional_images or []), photo]
            changed.append(str(row.id))
        result = {'applied_count': len(changed), 'item_ids': changed, 'skipped': skipped,
                  'already_applied': False}
        db.add(AuditEvent(id=operation, user_id=user.id, actor_name=user.nome,
            action='update', module='inventory', entity='product_studio_photo', entity_id=str(identity),
            request_id=db.info.get('audit_actor', {}).get('request_id') or data['jti'], source='web',
            changes={'preview_hash': fingerprint, 'placement': data['placement'], 'result': result}))
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
