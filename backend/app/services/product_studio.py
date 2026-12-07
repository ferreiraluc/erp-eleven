"""Explicit, bounded catalog-image batches with durable at-most-once dispatch.

No automatic regeneration after an uncertain provider outcome. The image API is
called outside the DB transaction; only a reviewed job may append to the gallery.
"""
import base64
import hashlib
import io
import json
import logging
import uuid
from datetime import timedelta, timezone
from decimal import Decimal

from fastapi import HTTPException
from PIL import Image
from sqlalchemy import func, text, or_
from sqlalchemy.orm import load_only

from ..config import settings
from ..database import SessionLocal
from ..models.access import now
from ..models.inventory import Item
from ..models.product_studio import ProductStudioBatch as Batch, ProductStudioJob as Job
from ..models.usuario import Usuario
from .access_policy import is_reseller
from .inventory_grade_management import same_model, model_name
from .inventory_taxonomy import key as facet_key
from .inventory_search import text_key
from .inventory_colors import color_key
from .ocr_images import OcrImageError, prepare_label_image
from .product_photo import PhotoError, edit_catalog, image_settings
from .user_audit import bind_actor
from . import product_media_onedrive as archive

log = logging.getLogger(__name__)
RESERVE_USD = Decimal('2.00')
MAX_IMAGE_BYTES = 2 * 1024 * 1024
ACTIVE = ('queued', 'generating', 'review', 'approved')
CATALOG_FIELDS = ('name', 'brand', 'color', 'category')


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def can_generate(user):
    return bool(user and user.ativo and not is_reseller(user) and user.role.value in ('ADMIN', 'GERENTE'))


def queue_lock(db):
    if db.bind.dialect.name == 'postgresql':
        db.execute(text('SELECT pg_advisory_xact_lock(731923841)'))


def ensure_enabled():
    if not settings.PRODUCT_STUDIO_ENABLED:
        raise HTTPException(503, 'studio_disabled')
    try:
        return image_settings()
    except PhotoError:
        raise HTTPException(503, 'edit_unavailable') from None


def original_photos(db, item):
    sources = (item.photo_references or []) if item.photo_references_explicit else (
        item.photo_references or [item.image_data, *(item.additional_images or [])])
    photos = list(dict.fromkeys(photo for photo in sources if photo))
    # Replicated studio photos are still AI outputs, not new original references.
    generated = {row[0] for row in db.query(Job.gallery_sha256).filter(
        Job.gallery_sha256.in_([digest(photo) for photo in photos])).all()}
    return [photo for photo in photos if digest(photo) not in generated]


def source(db, item):
    photos = original_photos(db, item)
    metadata = {field: getattr(item, field) or '' for field in CATALOG_FIELDS}
    version = digest(json.dumps({'metadata': metadata, 'photos': [digest(p) for p in photos]}, sort_keys=True))
    return photos, metadata, version


def reference_plan(db, item, extra=()):
    """Keep identity/details plus the destination's own real gallery as color evidence."""
    originals = original_photos(db, item)
    if not originals:
        return [], []
    gallery = list(dict.fromkeys(p for p in [item.image_data, *(item.additional_images or [])] if p))
    generated = {row[0] for row in db.query(Job.gallery_sha256).filter(
        Job.gallery_sha256.in_([digest(p) for p in gallery])).all()}
    own = [p for p in gallery if digest(p) not in generated]
    # Reserve a slot for actual destination color before any extra close-ups.
    photos = list(dict.fromkeys([originals[0], *own, *extra, *originals[1:]]))[:5]
    indexes = [index for index, photo in enumerate(photos) if photo in own]
    return photos, indexes


def color_references_current(db, item, job):
    expected = job.product_snapshot.get('color_reference_hashes')
    if expected is None:  # Preserve review of already-generated legacy jobs.
        return True
    photos, indexes = reference_plan(db, item, job.references or [])
    return expected == [digest(photos[index]) for index in indexes]


def job_view(row, *, thumbnail=False):
    data = {'id': str(row.id), 'item_id': str(row.item_id), 'status': row.status, 'style': row.style,
            'product': row.product_snapshot, 'source_version': row.source_version,
            'reference_count': row.reference_count, 'estimated_usd': float(row.estimated_usd),
            'actual_usd': float(row.actual_usd) if row.actual_usd is not None else None,
            'error_code': row.error_code, 'byte_size': row.byte_size,
            'archived': bool(row.archive_item_id), 'archive_error': row.archive_error,
            'created_at': row.created_at, 'finished_at': row.finished_at}
    if thumbnail:
        data['thumbnail'] = row.thumbnail
    return data


def batch_view(db, batch):
    jobs = db.query(Job).filter(Job.batch_id == batch.id).order_by(Job.created_at, Job.id).all()
    return {'id': str(batch.id), 'status': batch.status, 'model': batch.model, 'quality': batch.quality,
            'styles': batch.style.split(','), 'budget_usd': float(batch.budget_usd),
            'estimated_usd': float(batch.estimated_usd),
            'actual_usd': float(sum((j.actual_usd or Decimal(0)) for j in jobs)),
            'unmeasured_calls': sum(j.status in ('review', 'approved', 'rejected', 'uncertain') and j.actual_usd is None for j in jobs),
            'created_at': batch.created_at, 'jobs': [job_view(j) for j in jobs]}


def get_batch(db, identity):
    row = db.get(Batch, identity)
    if not row:
        raise HTTPException(404, 'batch_not_found')
    return row


def pending_query(db, styles=('hanger', 'ghost')):
    completed = db.query(func.count(func.distinct(Job.style))).filter(
        Job.item_id == Item.id, Job.style.in_(styles), Job.status.in_(ACTIVE)).correlate(Item).scalar_subquery()
    return db.query(Item.id).filter(Item.deleted_at.is_(None), Item.is_active.is_(True),
                                   Item.image_data.isnot(None), Item.image_data != '', completed < len(styles))


def generation_key(item, grouped=True):
    if not grouped or not item.group_key or not color_key(item.color):
        return digest('item:' + str(item.id))
    return digest(json.dumps([item.group_key, text_key(model_name(item.name, item.size, item.color)),
        facet_key(item.brand, 'brand'), facet_key(item.category, 'category'),
        text_key(item.unit), color_key(item.color)], ensure_ascii=False))


def prepare(db, request, user):
    model, quality = ensure_enabled()
    payload_hash = digest(request.model_dump_json())
    queue_lock(db)
    previous = db.query(Batch).filter(Batch.request_key == request.request_key).first()
    if previous:
        if previous.user_id != user.id or previous.request_hash != payload_hash:
            raise HTTPException(409, 'request_conflict')
        return batch_view(db, previous)
    # Abandoned previews cannot become an unbounded photo-upload sink.
    abandoned = db.query(Batch.id).filter(Batch.status == 'draft', Batch.created_at < now() - timedelta(hours=24))
    db.query(Job).filter(Job.batch_id.in_(abandoned)).update({Job.status: 'cancelled', Job.references: None, Job.reference_bytes: 0}, synchronize_session=False)
    db.query(Batch).filter(Batch.status == 'draft', Batch.created_at < now() - timedelta(hours=24)).update({Batch.status: 'cancelled'}, synchronize_session=False)
    if db.query(Batch.id).filter(Batch.user_id == user.id, Batch.status == 'draft').count() >= 5:
        raise HTTPException(409, 'too_many_drafts')
    capacity = min(100, int(request.budget_usd / RESERVE_USD))
    # Keep only small keys in memory; no generated images or galleries are read.
    completed = {(row[0], row[1]) for row in db.query(Job.product_snapshot['generation_key'].as_string(), Job.style)
                 .filter(Job.status.in_(ACTIVE), Job.style.in_(request.styles)).all() if row[0]}
    if request.next_missing:
        ids = []
        eligible_keys = set()
        candidates = db.query(Item).options(load_only(Item.id, Item.name, Item.size, Item.color,
            Item.brand, Item.category, Item.unit, Item.group_key)).filter(Item.id.in_(pending_query(db, request.styles)))
        for candidate in candidates.order_by(Item.created_at.desc(), Item.id).yield_per(200):
            key = generation_key(candidate, request.group_variants)
            needed = {(key, style) for style in request.styles if (key, style) not in completed}
            if not needed:
                continue
            if len(eligible_keys | needed) > capacity or len(ids) >= 100:
                break
            eligible_keys |= needed
            ids.append(candidate.id)
    else:
        ids = request.item_ids
    if not ids:
        raise HTTPException(422, 'no_eligible_products')
    batch = Batch(request_key=request.request_key, request_hash=payload_hash, user_id=user.id,
                  style=','.join(request.styles), model=model, quality=quality,
                  budget_usd=request.budget_usd, estimated_usd=0, status='draft')
    db.add(batch)
    db.flush()
    count = 0
    # Only established families with the same model/facets and known color can
    # share a render. Similar names alone do not prove product identity.
    selected = db.query(Item).options(load_only(Item.id, Item.name, Item.size, Item.color, Item.brand, Item.category, Item.unit, Item.group_key, Item.inventory_code, Item.sku_internal)).filter(Item.id.in_(ids), Item.deleted_at.is_(None)).order_by(Item.created_at, Item.id).all()
    if len(selected) != len(ids):
        raise HTTPException(409, 'product_unavailable')
    families = []
    for item in selected:
        family = next((group for group in families if request.group_variants and item.group_key
            and group[0].group_key == item.group_key and color_key(item.color)
            and color_key(group[0].color) == color_key(item.color) and same_model(group[0], item)), None)
        if family is None:
            families.append([item])
        else:
            family.append(item)
    for family in families:
        item = family[0]
        photos, metadata, version = source(db, item)
        if not photos:
            raise HTTPException(422, 'product_without_photo')
        photos, color_indexes = reference_plan(db, item, request.references)
        render_key = generation_key(item, request.group_variants)
        snapshot = {**metadata, 'generation_key': render_key, 'inventory_code': item.inventory_code or item.sku_internal,
                    'size': item.size, 'reference_hashes': [digest(p) for p in photos],
                    'color_reference_hashes': [digest(photos[index]) for index in color_indexes],
                    'color_reference_indexes': color_indexes,
                    'instructions': request.instructions.strip(),
                    'targets': [{'id': str(row.id), 'name': row.name, 'color': row.color, 'size': row.size,
                                 'inventory_code': row.inventory_code or row.sku_internal, 'group_key': row.group_key}
                                for row in family]}
        for style in request.styles:
            exists = db.query(Job.id).filter(Job.item_id == item.id, Job.style == style,
                                           Job.status.in_(ACTIVE)).first()
            if (exists or (render_key, style) in completed) and not request.regenerate:
                continue
            if db.query(Job.id).filter(or_(Job.item_id == item.id, Job.product_snapshot['generation_key'].as_string() == render_key), Job.style == style,
                                     Job.status.in_(('queued', 'generating'))).first():
                raise HTTPException(409, 'product_in_progress')
            count += 1
            if count > capacity:
                raise HTTPException(422, 'budget_exceeded')
            db.add(Job(batch_id=batch.id, item_id=item.id, source_version=version,
                       product_snapshot=snapshot, reference_count=len(photos), style=style,
                       references=request.references or None,
                       reference_bytes=sum(len(p) for p in request.references), estimated_usd=RESERVE_USD, status='draft'))
        db.expire(item, ['image_data', 'additional_images', 'photo_references', 'photo_references_explicit'])
    if not count:
        raise HTTPException(422, 'already_generated')
    batch.estimated_usd = RESERVE_USD * count
    db.commit()
    return batch_view(db, batch)


def start(db, identity, user):
    ensure_enabled()
    queue_lock(db)
    batch = db.query(Batch).filter(Batch.id == identity).with_for_update().first()
    if not batch:
        raise HTTPException(404, 'batch_not_found')
    if batch.user_id != user.id:
        raise HTTPException(403, 'batch_owner_required')
    if batch.status != 'draft':
        return batch_view(db, batch)
    created = batch.created_at.replace(tzinfo=timezone.utc) if batch.created_at.tzinfo is None else batch.created_at
    if now() - created > timedelta(minutes=30):
        raise HTTPException(409, 'preview_expired')
    used = db.query(func.coalesce(func.sum(Job.byte_size + Job.reference_bytes), 0)).scalar()
    reserved = db.query(Job.id).filter(Job.status.in_(('queued', 'generating'))).count() * MAX_IMAGE_BYTES
    count = db.query(Job.id).filter(Job.batch_id == batch.id).count()
    if used + reserved + count * MAX_IMAGE_BYTES > settings.PRODUCT_STUDIO_STORAGE_MB * 1024 * 1024:
        raise HTTPException(409, 'storage_limit')
    # Serialize all starts; two drafts must not dispatch the same product/style twice.
    for job in db.query(Job).filter(Job.batch_id == batch.id).all():
        if db.query(Job.id).filter(or_(Job.item_id == job.item_id, Job.product_snapshot['generation_key'].as_string() == job.product_snapshot.get('generation_key', 'legacy:' + str(job.item_id))), Job.style == job.style,
                Job.batch_id != batch.id, Job.status.in_(('queued', 'generating'))).first():
            raise HTTPException(409, 'product_in_progress')
        job.status = 'queued'
    batch.status, batch.started_at = 'running', now()
    db.commit()
    return batch_view(db, batch)


def cancel(db, identity):
    queue_lock(db)
    batch = get_batch(db, identity)
    batch.status, batch.cancelled_at = 'cancelled', now()
    db.query(Job).filter(Job.batch_id == batch.id, Job.status.in_(('draft', 'queued'))).update(
        {Job.status: 'cancelled', Job.references: None, Job.reference_bytes: 0}, synchronize_session=False)
    db.commit()
    return batch_view(db, batch)


def compress_image(raw, *, edge=1536, limit=MAX_IMAGE_BYTES):
    with Image.open(io.BytesIO(raw)) as original:
        image = original.convert('RGB')
        while edge >= min(280, image.width, image.height):
            image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            for quality in (92, 85, 75, 65):
                out = io.BytesIO()
                image.save(out, 'JPEG', quality=quality, optimize=True)
                if len(out.getvalue()) <= limit:
                    return out.getvalue()
            edge = int(edge * 0.75)
    raise PhotoError('image_too_large')


def data_url(raw):
    return 'data:image/jpeg;base64,' + base64.b64encode(raw).decode()


def review(db, identity, request, user):
    job = db.query(Job).filter(Job.id == identity).with_for_update().first()
    if not job:
        raise HTTPException(404, 'image_not_found')
    if job.source_version != request.source_version:
        raise HTTPException(409, 'source_changed')
    target = 'approved' if request.decision == 'approve' else 'rejected'
    if job.status == target:
        return job_view(job)
    if job.status != 'review':
        raise HTTPException(409, 'image_not_reviewable')
    if request.decision == 'approve':
        if not request.details_checked:
            raise HTTPException(422, 'details_required')
        item = db.query(Item).filter(Item.id == job.item_id, Item.deleted_at.is_(None)).with_for_update().first()
        if not item or source(db, item)[2] != job.source_version or not color_references_current(db, item, job):
            raise HTTPException(409, 'source_changed')
        if not item.image_data:
            raise HTTPException(409, 'primary_photo_required')
        gallery = list(item.additional_images or [])
        if len(gallery) >= 4:
            raise HTTPException(409, 'gallery_full')
        reduced = data_url(compress_image(job.image_bytes, edge=1200, limit=250_000))
        bind_actor(db, user, route='/api/product-studio/jobs/review', method='POST')
        item.additional_images = [*gallery, reduced]
        job.gallery_sha256 = digest(reduced)
    else:
        job.image_bytes, job.thumbnail, job.byte_size = None, None, 0
    job.status, job.reviewed_by, job.reviewed_at = target, user.id, now()
    job.references, job.reference_bytes = None, 0
    db.commit()
    return job_view(job)


def run_once(factory=None):
    """One global generation at a time, durable claim committed before network I/O."""
    factory = factory or SessionLocal
    if not settings.PRODUCT_STUDIO_ENABLED:
        return False
    try:
        image_settings()
    except PhotoError:
        return False
    with factory() as db:
        queue_lock(db)
        pending = db.query(Job.id).filter(Job.batch_id == Batch.id, Job.status.in_(('queued', 'generating'))).exists()
        db.query(Batch).filter(Batch.status == 'running', ~pending).update(
            {Batch.status: 'completed'}, synchronize_session=False)
        # A vanished process might have already spent credits. Never reissue it.
        db.query(Job).filter(Job.status == 'generating', Job.started_at < now() - timedelta(minutes=10)).update(
            {Job.status: 'uncertain', Job.error_code: 'generation_interrupted', Job.references: None, Job.reference_bytes: 0,
             Job.finished_at: now()}, synchronize_session=False)
        if db.query(Job.id).filter(Job.status == 'generating').first():
            db.commit()
            return False
        job = db.query(Job).join(Batch, Job.batch_id == Batch.id).filter(
            Job.status == 'queued', Batch.status == 'running').order_by(Job.created_at, Job.id).with_for_update(skip_locked=True, of=Job).first()
        if not job:
            db.commit()
            return False
        batch = db.get(Batch, job.batch_id)
        user = db.get(Usuario, batch.user_id)
        item = db.query(Item).filter(Item.id == job.item_id, Item.deleted_at.is_(None)).first()
        if not can_generate(user) or not item:
            job.status, job.error_code, job.references, job.actual_usd = 'failed', 'product_unavailable', None, 0
            job.reference_bytes = 0
            db.commit()
            return True
        photos, metadata, version = source(db, item)
        if version != job.source_version or not color_references_current(db, item, job):
            job.status, job.error_code, job.references, job.actual_usd = 'failed', 'source_changed', None, 0
            job.reference_bytes = 0
            db.commit()
            return True
        photos, color_indexes = reference_plan(db, item, job.references or [])
        spent = sum((other.actual_usd if other.actual_usd is not None else other.estimated_usd)
                    for other in db.query(Job).filter(Job.batch_id == batch.id,
                        Job.status.in_(('review', 'approved', 'rejected', 'uncertain'))).all())
        if spent + job.estimated_usd > batch.budget_usd:
            batch.status = 'paused'
            job.error_code = 'budget_exceeded'
            db.commit()
            return False
        job.status, job.started_at, job.claim_token = 'generating', now(), uuid.uuid4()
        identity, claim, model, quality, style = job.id, job.claim_token, batch.model, batch.quality, job.style
        instructions = job.product_snapshot.get('instructions', '')
        db.commit()
    try:
        refs = [prepare_label_image(photo) for photo in photos]
        result = edit_catalog(refs[0], refs[1:], style=style, model=model, quality=quality,
                              metadata=metadata, target_color=metadata['color'].strip(),
                              color_reference_indexes=color_indexes,
                              **({'instructions': instructions} if instructions else {}))
        raw = compress_image(base64.b64decode(result.image.split(',', 1)[1], validate=True))
        thumb = data_url(compress_image(raw, edge=280, limit=35_000))
        status, error = 'review', None
    except OcrImageError:
        status, error, result = 'failed', 'invalid_image', None
    except PhotoError as exc:
        status = 'failed' if exc.code in ('edit_unavailable', 'invalid_image', 'provider_rejected') else 'uncertain'
        error, result = exc.code, None
    except Exception:
        status, error, result = 'uncertain', 'generation_interrupted', None
    with factory() as db:
        job = db.query(Job).filter(Job.id == identity, Job.claim_token == claim,
                                  Job.status.in_(('generating', 'uncertain'))).with_for_update().first()
        if not job:
            return True
        job.status, job.error_code, job.finished_at = status, error, now()
        if result:
            job.image_bytes, job.thumbnail, job.byte_size = raw, thumb, len(raw)
            job.image_sha256 = hashlib.sha256(raw).hexdigest()
            job.usage = result.usage
            job.actual_usd = Decimal(str(result.estimated_cost_usd)) if result.estimated_cost_usd is not None else None
        elif status == 'failed':
            job.actual_usd = 0
        if not result:
            job.references, job.reference_bytes = None, 0
        db.flush()
        if not db.query(Job.id).filter(Job.batch_id == job.batch_id, Job.status.in_(('queued', 'generating'))).first():
            batch = db.get(Batch, job.batch_id)
            if batch.status == 'running':
                batch.status = 'completed'
        db.commit()
    return True


def archive_once(factory=None):
    """Offload only approved originals, after independently verifying the copy."""
    if not archive.configured() or not settings.PRODUCT_STUDIO_ENABLED:
        return False
    factory = factory or SessionLocal
    with factory() as db:
        queue_lock(db)
        job = db.query(Job).filter(Job.status == 'approved', Job.archive_item_id.is_(None),
            Job.byte_size > 0, (Job.archive_attempted_at.is_(None) |
            (Job.archive_attempted_at < now() - timedelta(minutes=15)))).order_by(Job.reviewed_at).with_for_update(skip_locked=True).first()
        if not job:
            return False
        identity, raw, checksum = job.id, job.image_bytes, job.image_sha256
        job.archive_attempted_at = now()
        db.commit()
    try:
        drive, remote = archive.upload(str(identity), raw, checksum)
    except archive.MediaArchiveError as exc:
        with factory() as db:
            job = db.get(Job, identity)
            if job and not job.archive_item_id:
                job.archive_error = str(exc)
                db.commit()
        return False
    with factory() as db:
        job = db.query(Job).filter(Job.id == identity).with_for_update().one()
        if job.status == 'approved' and job.image_sha256 == checksum:
            job.archive_drive_id, job.archive_item_id = drive, remote
            job.image_bytes, job.byte_size, job.archive_error = None, 0, None
            db.commit()
    return True


def main(stop):
    from .worker_health import beat
    while not stop.is_set():
        beat('product_studio')
        try:
            processed = run_once()
            if not processed and not stop.is_set():
                processed = archive_once()
        except Exception as exc:
            log.error('Product image queue interrupted (%s); durable claim retained.', type(exc).__name__)
            processed = False
        stop.wait(1 if processed else 10)
