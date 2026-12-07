import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session
from ...config import settings
from ...database import get_db
from ...dependencies import require_role
from ...models.inventory import Item
from ...models.product_studio import ProductStudioBatch as Batch, ProductStudioJob as Job
from ...schemas.product_studio import StudioPrepare, StudioConfirm, StudioReview, StudioPhotoPreview, StudioPhotoApply
from ...services import product_studio as studio
from ...services import product_studio_photos as photos
from ...services import product_photo_manager as photo_manager
from ...services import product_photo_export
from ...schemas.product_photo_manager import PhotoPlan, PhotoApply, PhotoExport
from ...services.product_photo import image_settings, PhotoError
from ...services import product_media_onedrive as archive

router = APIRouter()
operator = require_role(['ADMIN', 'GERENTE'])


@router.post('/product-photos/export')
def export_photos(request: PhotoExport, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'private, no-store'
    return product_photo_export.manifest(db, request, user)


@router.get('/products/{identity}/photos/{key}/file')
def export_photo(identity: uuid.UUID, key: str, db: Session = Depends(get_db), user=Depends(operator)):
    raw, mime = product_photo_export.image(db, identity, key, user)
    extension = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'}[mime]
    return Response(raw, media_type=mime, headers={'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': f'attachment; filename="eleven-{identity}.{extension}"'})


@router.get('/products/{identity}/photos')
def manage_photos(identity: uuid.UUID, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    return photo_manager.view(db, identity, user)


@router.post('/product-photos/preview')
def preview_photos(request: PhotoPlan, db: Session = Depends(get_db), user=Depends(operator)):
    return photo_manager.preview(db, request, user)


@router.post('/product-photos/apply')
def save_photos(request: PhotoApply, db: Session = Depends(get_db), user=Depends(operator)):
    return photo_manager.apply(db, request, user)


@router.get('/jobs/{identity}/photo-targets')
def photo_targets(identity: uuid.UUID, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    return photos.grade(db, identity)


@router.post('/jobs/{identity}/photo-preview')
def photo_preview(identity: uuid.UUID, request: StudioPhotoPreview, db: Session = Depends(get_db), user=Depends(operator)):
    return photos.preview(db, identity, request, user)


@router.post('/jobs/{identity}/apply-photo')
def apply_photo(identity: uuid.UUID, request: StudioPhotoApply, db: Session = Depends(get_db), user=Depends(operator)):
    return photos.apply(db, identity, request, user)


@router.get('/status')
def status(response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    try:
        model, quality = image_settings()
        available = settings.PRODUCT_STUDIO_ENABLED
    except PhotoError:
        model, quality, available = settings.PRODUCT_PHOTO_IMAGE_MODEL, settings.PRODUCT_PHOTO_QUALITY, False
    return {'available': available, 'model': model, 'quality': quality,
            'reserve_per_image_usd': float(studio.RESERVE_USD), 'max_budget_usd': 50,
            'remaining_products': studio.pending_query(db).count(),
            'archive_enabled': archive.configured(),
            'archive_errors': db.query(Job.id).filter(Job.archive_error.isnot(None)).count(),
            'storage_bytes': db.query(func.coalesce(func.sum(Job.byte_size + Job.reference_bytes), 0)).scalar(),
            'storage_limit_bytes': settings.PRODUCT_STUDIO_STORAGE_MB * 1024 * 1024}


@router.post('/prepare')
def prepare(request: StudioPrepare, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    return studio.prepare(db, request, user)


@router.get('/batches')
def batches(response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    rows = db.query(Batch).order_by(Batch.created_at.desc(), Batch.id).limit(20).all()
    return {'batches': [{'id': str(row.id), 'status': row.status, 'styles': row.style.split(','),
                        'created_at': row.created_at, 'estimated_usd': float(row.estimated_usd),
                        'mine': row.user_id == user.id} for row in rows]}


@router.get('/batches/{identity}')
def get_batch(identity: uuid.UUID, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    return studio.batch_view(db, studio.get_batch(db, identity))


@router.post('/batches/{identity}/start')
def start(identity: uuid.UUID, request: StudioConfirm, db: Session = Depends(get_db), user=Depends(operator)):
    return studio.start(db, identity, user)


@router.post('/batches/{identity}/cancel')
def cancel(identity: uuid.UUID, request: StudioConfirm, db: Session = Depends(get_db), user=Depends(operator)):
    return studio.cancel(db, identity)


@router.get('/jobs')
def jobs(response: Response, status: str = Query('review', pattern='^(review|approved|uncertain|failed|all)$'),
         item_id: uuid.UUID | None = None, page: int = Query(1, ge=1, le=50000),
         db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    query = db.query(Job).join(Item, Job.item_id == Item.id).filter(Item.deleted_at.is_(None))
    if status != 'all':
        query = query.filter(Job.status == status)
    if item_id:
        query = query.filter(Job.item_id == item_id)
    total = query.count()
    rows = query.order_by(Job.created_at.desc(), Job.id).offset((page - 1) * 12).limit(12).all()
    return {'total': total, 'jobs': [studio.job_view(row, thumbnail=True) for row in rows]}


@router.get('/jobs/{identity}/image')
def image(identity: uuid.UUID, db: Session = Depends(get_db), user=Depends(operator)):
    row = db.query(Job).join(Item, Job.item_id == Item.id).filter(Job.id == identity,
        Item.deleted_at.is_(None), Job.status.in_(('review', 'approved'))).first()
    if not row:
        raise HTTPException(404, 'image_not_found')
    filename = f'eleven-{row.item_id}-{row.style}-{row.id}.jpg'
    raw = row.image_bytes
    if not raw and row.archive_item_id:
        drive, remote, checksum = row.archive_drive_id, row.archive_item_id, row.image_sha256
        db.rollback()  # Release the connection before downloading from the archive.
        try:
            raw = archive.download(drive, remote, checksum)
        except archive.MediaArchiveError:
            raise HTTPException(503, 'archive_unavailable') from None
    if not raw:
        raise HTTPException(404, 'image_not_found')
    return Response(raw, media_type='image/jpeg', headers={
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': f'attachment; filename="{filename}"'})


@router.post('/jobs/{identity}/review')
def review(identity: uuid.UUID, request: StudioReview, db: Session = Depends(get_db), user=Depends(operator)):
    return studio.review(db, identity, request, user)


@router.get('/jobs/{identity}/references')
def references(identity: uuid.UUID, response: Response, db: Session = Depends(get_db), user=Depends(operator)):
    response.headers['Cache-Control'] = 'no-store'
    job = db.get(Job, identity)
    item = db.query(Item).filter(Item.id == job.item_id, Item.deleted_at.is_(None)).first() if job else None
    if not item:
        raise HTTPException(404, 'image_not_found')
    photos, _, version = studio.source(db, item)
    photos, color_indexes = studio.reference_plan(db, item, job.references or [])
    return {'photos': photos, 'color_reference_indexes': color_indexes,
            'current': version == job.source_version and studio.color_references_current(db, item, job)}
