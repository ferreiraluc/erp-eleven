from fastapi import APIRouter, Depends, HTTPException, Response
from ...config import settings
from ...dependencies import require_role
from ...models.usuario import Usuario
from ...schemas.product_photo import PhotoRequest, PhotoEditRequest, ProductPhotoResponse, PhotoEditResponse
from ...services.ocr_images import prepare_label_image, OcrImageError
from ...services import product_photo

router = APIRouter()
operator = require_role(['ADMIN', 'GERENTE'])


@router.get('/status')
def status(current_user: Usuario = Depends(operator)):
    try:
        model, quality = product_photo.image_settings()
        available = True
    except product_photo.PhotoError:
        model, quality, available = settings.PRODUCT_PHOTO_IMAGE_MODEL, settings.PRODUCT_PHOTO_QUALITY, False
    return {'editing_available': available, 'model': model, 'quality': quality}


def process(request, response, user, operation, fn):
    response.headers['Cache-Control'] = 'no-store'
    try:
        image = prepare_label_image(request.image)
    except OcrImageError:
        raise HTTPException(422, 'invalid_image') from None
    try:
        return product_photo.bounded_call(user.id, operation, image, fn)
    except product_photo.PhotoError as exc:
        raise HTTPException(exc.status, exc.code) from None


@router.post('/analyze', response_model=ProductPhotoResponse)
def analyze(request: PhotoRequest, response: Response, current_user: Usuario = Depends(operator)):
    return process(request, response, current_user, 'analyze', product_photo.analyze)


@router.post('/catalog', response_model=PhotoEditResponse)
def catalog(request: PhotoEditRequest, response: Response, current_user: Usuario = Depends(operator)):
    import hashlib
    try:
        references = [prepare_label_image(value) for value in request.references]
        if sum(len(photo.data) for photo in references) > 10 * 1024 * 1024:
            raise OcrImageError('too_large')
    except OcrImageError:
        raise HTTPException(422, 'invalid_image') from None
    digest = hashlib.sha256((''.join(photo.data for photo in references) + '\0' + request.instructions).encode()).hexdigest()
    if request.target_color is not None:
        digest = hashlib.sha256((digest + '\0color:' + request.target_color.casefold()).encode()).hexdigest()
    operation = 'catalog' if not references and not request.instructions and request.target_color is None else 'catalog:' + digest
    options = {}
    if references: options['references'] = references
    if request.instructions: options['instructions'] = request.instructions
    if request.target_color is not None: options['target_color'] = request.target_color
    return process(request, response, current_user, operation,
                   lambda image: product_photo.edit_catalog(image, **options))
