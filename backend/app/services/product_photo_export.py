"""Authenticated media exports. Only attached gallery images are included in batches."""
import base64
import binascii
import re

from fastapi import HTTPException
from sqlalchemy.orm import load_only

from ..models.product_studio import ProductStudioJob as Job
from . import product_photo_manager as manager
from . import product_media_onedrive as archive

MAX_FILES = 50


def filename(item, index, extension):
    stem = re.sub(r'[^a-zA-Z0-9_-]+', '-', f'{item.inventory_code or item.id}-{item.name}-{item.color or ""}')[:110]
    return f'{stem}-{index}.{extension}'


def manifest(db, request, user):
    manager.authorize(user)
    identities = set(request.item_ids)
    found, seen, files, missing = set(), set(), [], []
    for item in manager.rows(db, identities):
        if item.deleted_at:
            raise HTTPException(409, 'photo_manager_changed')
        found.add(item.id)
        photos = manager.gallery(item)
        if not photos:
            missing.append({'id': str(item.id), 'name': item.name})
        for index, photo in enumerate(photos[:1] if request.scope == 'primary' else photos, 1):
            key = manager.studio.digest(photo)
            if key in seen:
                continue
            seen.add(key)
            if len(seen) > MAX_FILES:
                raise HTTPException(422, 'photo_export_limit')
            files.append({'item_id': str(item.id), 'key': key, 'name': filename(item, index, 'jpg')})
    if found != identities:
        raise HTTPException(409, 'photo_manager_changed')
    return {'files': files, 'without_photos': missing, 'limit': MAX_FILES}


def image(db, identity, key, user):
    manager.authorize(user)
    item = next(iter(manager.rows(db, [identity])), None)
    if not item or item.deleted_at:
        raise HTTPException(404, 'image_not_found')
    # References are available only through an explicit single-image selection.
    photos = list(dict.fromkeys([*manager.gallery(item), *manager.studio.original_photos(db, item)]))
    photo = next((p for p in photos if manager.studio.digest(p) == key), None)
    if not photo:
        raise HTTPException(409, 'photo_manager_changed')
    job = db.query(Job).options(load_only(Job.id, Job.image_bytes, Job.archive_drive_id,
        Job.archive_item_id, Job.image_sha256)).filter(Job.gallery_sha256 == key,
        Job.status == 'approved').order_by(Job.created_at.desc(), Job.id).first()
    if job:
        raw = job.image_bytes
        if not raw and job.archive_item_id:
            drive, remote, checksum = job.archive_drive_id, job.archive_item_id, job.image_sha256
            db.rollback()
            try:
                raw = archive.download(drive, remote, checksum)
            except archive.MediaArchiveError:
                raise HTTPException(503, 'archive_unavailable') from None
        if raw:
            return raw, 'image/jpeg'
    try:
        prefix, encoded = photo.split(',', 1)
        mime = {'data:image/jpeg;base64': 'image/jpeg', 'data:image/png;base64': 'image/png',
                'data:image/webp;base64': 'image/webp'}[prefix]
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > 5 * 1024 * 1024:
            raise ValueError()
    except (ValueError, KeyError, binascii.Error):
        raise HTTPException(422, 'invalid_image') from None
    return raw, mime
