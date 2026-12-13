"""Gallery/reference management. No image generation, stock changes or paid calls."""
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
from ..models.product_studio import ProductStudioJob
from ..schemas.product_photo_manager import PhotoPlan
from . import product_studio as studio
from .product_studio_photos import summary
from .user_audit import bind_actor

TTL = 900


def authorize(user):
    if not studio.can_generate(user):
        raise HTTPException(403, 'Operação não permitida para seu perfil.')


def rows(db, ids, lock=False):
    # Stream one product's originals at a time; do not hydrate 100 galleries.
    query = db.query(Item).options(load_only(Item.id, Item.name, Item.color, Item.size,
        Item.group_key, Item.inventory_code, Item.sku_internal, Item.deleted_at,
        Item.image_data, Item.additional_images, Item.photo_references, Item.photo_references_explicit))
    query = query.filter(Item.id.in_(ids)).order_by(Item.id).populate_existing()
    if lock:
        query = query.with_for_update()
    return query.yield_per(1)


def gallery(item):
    return list(dict.fromkeys(p for p in [item.image_data, *(item.additional_images or [])] if p))


def version(item):
    return studio.digest(json.dumps({**summary(item), 'gallery': [studio.digest(p) for p in gallery(item)],
        'references': [studio.digest(p) for p in item.photo_references or []],
        'explicit': bool(item.photo_references_explicit)}, sort_keys=True))


def view(db, identity, user):
    authorize(user)
    item = next(iter(rows(db, [identity])), None)
    if not item or item.deleted_at:
        raise HTTPException(404, 'image_not_found')
    photos, refs = gallery(item), studio.original_photos(db, item)
    generated = [row[0] for row in db.query(ProductStudioJob.gallery_sha256).filter(
        ProductStudioJob.gallery_sha256.in_([studio.digest(p) for p in photos])).distinct()]
    return {**summary(item), 'version': version(item),
            'generated': generated,
            'gallery': [studio.digest(p) for p in photos],
            'references': [studio.digest(p) for p in refs],
            'assets': {studio.digest(p): p for p in [*photos, *refs]}}


def fingerprint(request):
    # Store only the fingerprint in the receipt, never private image contents.
    return studio.digest(json.dumps(request.model_dump(mode='json', include=set(PhotoPlan.model_fields)), sort_keys=True))


def assets_for(db, request):
    source = next(iter(rows(db, [request.source_id])), None)
    if not source or source.deleted_at or version(source) != request.source_version:
        raise HTTPException(409, 'photo_manager_changed')
    assets = {studio.digest(p): p for p in [*gallery(source), *studio.original_photos(db, source), *request.uploads]}
    required = {*request.gallery, *request.references}
    if not required <= assets.keys():
        raise HTTPException(422, 'photo_manager_unknown_image')
    if request.mode != 'remove' and request.references and db.query(ProductStudioJob.id).filter(
            ProductStudioJob.gallery_sha256.in_(request.references)).first():
        raise HTTPException(422, 'photo_manager_generated_reference')
    return {key: assets[key] for key in required}


def result_for(db, row, request, assets):
    photos = [assets[key] for key in request.gallery]
    refs = [assets[key] for key in request.references]
    if request.mode == 'replace':
        return photos, refs
    old, originals = gallery(row), studio.original_photos(db, row)
    if request.mode == 'remove':
        removed = {*request.gallery, *request.references}
        return ([p for p in old if studio.digest(p) not in removed],
                [p for p in originals if studio.digest(p) not in removed])
    if request.mode == 'references':
        return old, refs
    # A shared save merges only the chosen photos into each item's own gallery.
    # Only the first shared photo can move an existing photo to the front.
    if request.mode == 'primary':
        photos = list(dict.fromkeys([photos[0], *old, *photos[1:]]))
    else:
        photos = list(dict.fromkeys([*old, *photos]))
    # Keep each item's AI details and exclusions. New originals fill free slots
    # only, so a full reference strip never prevents changing the cover.
    new_refs = [photo for photo in refs if photo not in old and photo not in originals]
    return photos, [*originals, *new_refs[:max(0, 5 - len(originals))]]


def preview(db, request, user):
    authorize(user)
    assets = assets_for(db, request)
    versions, items = {}, []
    for row in rows(db, request.item_ids):
        if row.deleted_at:
            raise HTTPException(409, 'photo_manager_changed')
        photos, refs = result_for(db, row, request, assets)
        versions[str(row.id)] = version(row)
        items.append({**summary(row), 'gallery_count': len(photos), 'reference_count': len(refs),
                      'removed_count': len(set(gallery(row)) - set(photos)),
                      'removed_reference_count': len(set(studio.original_photos(db, row)) - set(refs)),
                      'changed': photos != gallery(row) or refs != studio.original_photos(db, row),
                      'full': len(photos) > 5 or len(refs) > 5})
    if len(items) != len(request.item_ids):
        raise HTTPException(409, 'photo_manager_changed')
    issued = int(time.time())
    token = jwt.encode({'purpose': 'product-photo-manager', 'sub': str(user.id), 'jti': str(uuid.uuid4()),
        'iat': issued, 'exp': issued + TTL, 'fingerprint': fingerprint(request), 'versions': versions},
        settings.SECRET_KEY, algorithm='HS256')
    return {'preview_token': token, 'items': items, 'can_apply': not any(i['full'] for i in items)}


def apply(db, request, user):
    authorize(user)
    try:
        data = jwt.decode(request.preview_token, settings.SECRET_KEY, algorithms=['HS256'],
                          options={'require': ['exp', 'iat', 'sub', 'jti']})
        if (data['purpose'] != 'product-photo-manager' or data['sub'] != str(user.id)
                or data['fingerprint'] != fingerprint(request) or data['exp'] - data['iat'] != TTL
                or set(data['versions']) != {str(i) for i in request.item_ids}):
            raise ValueError()
        operation = uuid.uuid5(uuid.NAMESPACE_URL, f'eleven:photo-manager:{user.id}:{uuid.UUID(data["jti"])}')
    except (jwt.InvalidTokenError, KeyError, ValueError, TypeError):
        raise HTTPException(409, 'photo_preview_expired') from None
    try:
        if db.bind.dialect.name == 'postgresql':
            key = int.from_bytes(hashlib.sha256(str(operation).encode()).digest()[:8], 'big', signed=True)
            db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': key})
        previous = db.get(AuditEvent, operation)
        if previous:
            if previous.user_id != user.id or previous.changes.get('fingerprint') != data['fingerprint']:
                raise HTTPException(409, 'photo_preview_expired')
            db.commit()
            return {**previous.changes['result'], 'already_applied': True}
        ids = set(request.item_ids) | {request.source_id}
        found = set()
        # Lock source and destinations in the same order, then check ALL versions
        # before changing anything. Stock fields are deliberately never assigned.
        for row in rows(db, ids, lock=True):
            found.add(row.id)
            expected = data['versions'].get(str(row.id), request.source_version)
            if row.deleted_at or version(row) != expected:
                raise HTTPException(409, 'photo_manager_changed')
        if found != ids:
            raise HTTPException(409, 'photo_manager_changed')
        assets = assets_for(db, request)
        bind_actor(db, user, route='/api/product-studio/product-photos/apply', method='POST')
        changed_ids = []
        for row in rows(db, request.item_ids):
            photos, refs = result_for(db, row, request, assets)
            if len(photos) > 5 or len(refs) > 5:
                raise HTTPException(422, 'photo_manager_full')
            if request.mode in ('remove', 'add', 'primary') and photos == gallery(row) and refs == studio.original_photos(db, row):
                continue  # Do not touch unrelated photos or legacy reference behavior.
            row.image_data = photos[0] if photos else None
            row.additional_images = photos[1:]
            row.photo_references, row.photo_references_explicit = refs, True
            changed_ids.append(str(row.id))
            db.flush()  # Release dirty ORM image snapshots between products.
        result = {'item_ids': changed_ids, 'applied_count': len(changed_ids), 'already_applied': False}
        db.add(AuditEvent(id=operation, user_id=user.id, actor_name=user.nome, action='update',
            module='inventory', entity='product_photo_manager', entity_id=str(request.source_id),
            request_id=db.info.get('audit_actor', {}).get('request_id') or data['jti'], source='web',
            changes={'fingerprint': data['fingerprint'], 'mode': request.mode, 'result': result}))
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
