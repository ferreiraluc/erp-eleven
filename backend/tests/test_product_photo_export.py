import base64
import uuid

from app.models.inventory import Item
from app.models.product_studio import ProductStudioJob as Job
from app.services import product_studio as studio
from test_product_studio import studio_app, manager_stock_app, stock_app, setup, add, picture, launch, generated, review


def manifest(client, ids, scope='gallery'):
    return client.post('/api/product-studio/product-photos/export', json={'item_ids': ids, 'scope': scope})


def test_export_deduplicates_gallery_never_automatically_includes_details_and_reports_missing(studio_app):
    factory, client, _ = studio_app
    detail, other = picture('JPEG', (85, 85)), picture('PNG', (95, 95))
    a, b, c = add(factory, additional_images=[other], photo_references=[detail]), add(factory), add(factory)
    with factory() as db:
        db.get(Item, uuid.UUID(c)).image_data = None; db.commit()
    data = manifest(client, [a, b, c]).json()
    assert len(data['files']) == 2 and data['without_photos'][0]['id'] == c
    assert studio.digest(detail) not in str(data)
    for photo in data['files']:
        response = client.get(f'/api/product-studio/products/{photo["item_id"]}/photos/{photo["key"]}/file')
        assert response.status_code == 200 and response.headers['cache-control'] == 'private, no-store'
        source = other if photo['key'] == studio.digest(other) else picture()
        assert response.content == base64.b64decode(source.split(',')[1])
    assert len(manifest(client, [a, b], 'primary').json()['files']) == 1
    assert client.get(f'/api/product-studio/products/{b}/photos/{studio.digest(detail)}/file').status_code == 409


def test_export_does_not_return_removed_or_deleted_photos_and_limits_manifest(studio_app):
    factory, client, _ = studio_app
    a = add(factory)
    descriptor = manifest(client, [a]).json()['files'][0]
    with factory() as db:
        db.get(Item, uuid.UUID(a)).image_data = None; db.commit()
    assert client.get(f'/api/product-studio/products/{a}/photos/{descriptor["key"]}/file').status_code == 409
    assert manifest(client, [str(uuid.uuid4())]).status_code == 409
    ids = [add(factory, additional_images=[picture('JPEG', (30 + n, 30 + n))]) for n in range(50)]
    assert manifest(client, ids).json()['detail'] == 'photo_export_limit'


def test_approved_image_download_uses_full_resolution_instead_of_catalog_copy(studio_app, monkeypatch):
    factory, client, _ = studio_app
    a = add(factory)
    batch = launch(client, [a], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    assert studio.run_once(factory)
    job = client.get('/api/product-studio/jobs?status=review').json()['jobs'][0]
    assert review(client, job).status_code == 200
    with factory() as db:
        row = db.get(Job, uuid.UUID(job['id'])); key, full = row.gallery_sha256, row.image_bytes
        assert key
    response = client.get(f'/api/product-studio/products/{a}/photos/{key}/file')
    assert response.status_code == 200 and response.content == full
