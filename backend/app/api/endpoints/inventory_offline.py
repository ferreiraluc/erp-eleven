import gzip
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from ...database import get_db
from ...dependencies import get_current_active_user
from ...models.usuario import Usuario
from ...services.inventory_offline import catalog_page

router = APIRouter()


def _accepts_gzip(header: str) -> bool:
    for encoding in header.lower().split(','):
        name, _, quality = encoding.strip().partition(';')
        if name.strip() != 'gzip':
            continue
        if not quality:
            return True
        key, _, value = quality.partition('=')
        try:
            return key.strip() == 'q' and 0 < float(value) <= 1
        except ValueError:
            return False
    return False


@router.get('/offline-catalog')
def offline_catalog(request: Request, after_id: UUID | None = None,
                    limit: int = Query(500, ge=1, le=500),
                    db: Session = Depends(get_db),
                    current_user: Usuario = Depends(get_current_active_user)):
    # Persistence is explicit, isolated and limited in the app; proxies/browser
    # HTTP caches must never retain authenticated stock responses themselves.
    page = catalog_page(db, current_user, after_id, limit)
    response = JSONResponse(jsonable_encoder(page), headers={
        'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding',
    })
    # Keep compression on the bounded, public-to-this-operator product projection
    # only. No authentication, PDF, original photo or streaming response changes.
    if len(response.body) >= 4096 and _accepts_gzip(request.headers.get('accept-encoding', '')):
        compressed = gzip.compress(response.body, compresslevel=1, mtime=0)
        if len(compressed) < len(response.body):
            response.body = compressed
            response.headers['Content-Encoding'] = 'gzip'
            response.headers['Content-Length'] = str(len(compressed))
    return response
