"""Synthetic references only. Paid providers are always replaced with explicit mocks."""
import uuid
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from app.api.endpoints import product_studio as endpoint
from app.config import settings
from app.database import Base
from app.models.inventory import Item, StockMovement
from app.models.product_studio import ProductStudioBatch as Batch, ProductStudioJob as Job
from app.models.access import AuditEvent, now
from app.models.usuario import Usuario, UsuarioRole
from app.services import product_studio as studio
from app.services.product_photo import PhotoError
from app.schemas.product_photo import PhotoEditResponse
from test_assistant import setup
from test_inventory_ocr import stock_app, picture
from test_product_intake_grade import manager_stock_app


@pytest.fixture
def studio_app(manager_stock_app, monkeypatch):
    factory, client, user_id = manager_stock_app
    with factory() as db:
        Base.metadata.create_all(db.bind, tables=[Batch.__table__, Job.__table__, AuditEvent.__table__])
    client.app.include_router(endpoint.router, prefix='/api/product-studio')
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'unit-test-placeholder')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_IMAGE_MODEL', 'gpt-image-2.6-sunburst')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_QUALITY', 'high')
    monkeypatch.setattr(settings, 'PRODUCT_STUDIO_ENABLED', True)
    monkeypatch.setattr(studio, 'edit_catalog', lambda *a, **k: pytest.fail('Mock every paid call'))
    return factory, client, user_id


def add(factory, **changes):
    with factory() as db:
        row = Item(name='Camisa exemplo', color='Azul', brand='Teste', sku_internal='UNIT-' + uuid.uuid4().hex,
                   image_data=picture(), stock_loja=2, stock_deposito=3, current_stock=5,
                   **changes)
        db.add(row); db.commit()
        return str(row.id)


def prepare(client, ids, **changes):
    return client.post('/api/product-studio/prepare', json={'request_key': str(uuid.uuid4()), 'item_ids': ids, **changes})


def launch(client, ids, **changes):
    response = prepare(client, ids, **changes)
    assert response.status_code == 200, response.text
    identity = response.json()['id']
    response = client.post(f'/api/product-studio/batches/{identity}/start', json={'confirmed': True})
    assert response.status_code == 200, response.text
    return response.json()


def generated(*_, **kwargs):
    return PhotoEditResponse(image=picture('JPEG', (180, 180)), model=kwargs['model'],
        quality=kwargs['quality'], estimated_cost_usd=.12,
        usage={'text_tokens': 100, 'image_tokens': 500, 'output_tokens': 1000})


def review(client, job, decision='approve'):
    return client.post(f"/api/product-studio/jobs/{job['id']}/review", json={
        'decision': decision, 'source_version': job['source_version'], 'confirmed': True, 'details_checked': True})


def test_preparation_is_not_generation_and_retries_are_idempotent(studio_app):
    factory, client, _ = studio_app
    identity = add(factory)
    payload = {'request_key': str(uuid.uuid4()), 'item_ids': [identity], 'styles': ['hanger', 'ghost', 'wall']}
    a = client.post('/api/product-studio/prepare', json=payload)
    b = client.post('/api/product-studio/prepare', json=payload)
    assert a.status_code == b.status_code == 200
    assert a.json()['id'] == b.json()['id']
    assert a.json()['estimated_usd'] == 6 and len(a.json()['jobs']) == 3
    with factory() as db:
        assert db.query(Job).count() == 3 and db.query(Batch).count() == 1
        assert db.get(Item, uuid.UUID(identity)).additional_images is None
    assert studio.run_once(factory) is False
    assert client.post(f"/api/product-studio/batches/{a.json()['id']}/start", json={}).status_code == 422
    payload['styles'] = ['ghost']
    assert client.post('/api/product-studio/prepare', json=payload).status_code == 409


def test_budget_caps_and_no_partial_batches(studio_app):
    factory, client, _ = studio_app
    identities = [add(factory) for _ in range(3)]
    assert prepare(client, identities, budget_usd=5).status_code == 422
    assert prepare(client, identities, budget_usd=51).status_code == 422
    with factory() as db:
        assert db.query(Job).count() == db.query(Batch).count() == 0
    response = prepare(client, [], next_missing=True, budget_usd=5)
    assert response.status_code == 200
    assert len(response.json()['jobs']) == 2 and response.json()['estimated_usd'] == 4


def test_references_are_per_item_not_mixed_between_products(studio_app, monkeypatch):
    factory, client, _ = studio_app
    a, b = add(factory), add(factory)
    extra = picture('JPEG', (200, 200))
    assert prepare(client, [a, b], references=[extra]).status_code == 422
    batch = launch(client, [a], references=[extra], styles=['hanger'])
    calls = []
    def generate(image, refs, **kwargs):
        calls.append((image, refs, kwargs)); return generated(**kwargs)
    monkeypatch.setattr(studio, 'edit_catalog', generate)
    assert studio.run_once(factory) is True
    assert studio.run_once(factory) is False
    assert len(calls) == 1 and len(calls[0][1]) == 1
    assert calls[0][2]['style'] == 'hanger'
    assert not {'stock_loja', 'sale_price', 'cost_price'}.intersection(calls[0][2]['metadata'])
    refs = client.get(f"/api/product-studio/jobs/{batch['jobs'][0]['id']}/references").json()
    assert refs['current'] is True and refs['photos'][1] == extra


def test_review_appends_secondary_without_replacing_primary_or_stock(studio_app, monkeypatch):
    factory, client, _ = studio_app
    identity = add(factory)
    batch = launch(client, [identity], styles=['hanger', 'ghost'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    assert studio.run_once(factory)
    first = client.get('/api/product-studio/jobs').json()['jobs'][0]
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        assert item.image_data == picture() and not item.additional_images
    assert review(client, first).status_code == 200
    assert review(client, first).status_code == 200
    # Adding a generated image must not invalidate the next job's original references.
    assert studio.run_once(factory)
    second = client.get('/api/product-studio/jobs').json()['jobs'][0]
    assert second['id'] != first['id']
    assert review(client, second).status_code == 200
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        assert item.image_data == picture() and len(item.additional_images) == 2
        assert (item.stock_loja, item.stock_deposito, item.current_stock) == (2, 3, 5)
        assert db.query(StockMovement).count() == 0
        assert len(studio.original_photos(db, item)) == 1
        assert all(j.actual_usd == Decimal('.12') and j.usage for j in db.query(Job).all())
    result = client.get(f"/api/product-studio/batches/{batch['id']}").json()
    assert result['actual_usd'] == .24 and result['status'] == 'completed'


def test_uncertain_generation_never_retries_on_poll_or_restart(studio_app, monkeypatch):
    factory, client, _ = studio_app
    launch(client, [add(factory)], styles=['hanger'])
    calls = []
    def failed(*args, **kwargs):
        calls.append(1); raise PhotoError('edit_uncertain')
    monkeypatch.setattr(studio, 'edit_catalog', failed)
    assert studio.run_once(factory)
    assert studio.run_once(factory) is False
    assert len(calls) == 1
    with factory() as db:
        job = db.query(Job).one()
        assert job.status == 'uncertain' and job.actual_usd is None
        job.status, job.started_at = 'generating', now() - timedelta(minutes=11)
        db.commit()
    assert studio.run_once(factory) is False
    assert len(calls) == 1


def test_cancel_only_undispatched_jobs(studio_app, monkeypatch):
    factory, client, _ = studio_app
    batch = launch(client, [add(factory)], styles=['hanger', 'wall'])
    def generate(*args, **kwargs):
        assert client.post(f"/api/product-studio/batches/{batch['id']}/cancel", json={'confirmed': True}).status_code == 200
        return generated(**kwargs)
    monkeypatch.setattr(studio, 'edit_catalog', generate)
    assert studio.run_once(factory)
    assert studio.run_once(factory) is False
    with factory() as db:
        assert sorted(j.status for j in db.query(Job).all()) == ['cancelled', 'review']


def test_source_change_before_dispatch_or_approval_never_overwrites(studio_app, monkeypatch):
    factory, client, _ = studio_app
    identity = add(factory)
    launch(client, [identity], styles=['hanger'])
    with factory() as db:
        db.get(Item, uuid.UUID(identity)).color = 'Preto'; db.commit()
    assert studio.run_once(factory)
    with factory() as db:
        assert db.query(Job).one().error_code == 'source_changed'
    launch(client, [identity], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    assert studio.run_once(factory)
    job = client.get('/api/product-studio/jobs').json()['jobs'][0]
    with factory() as db:
        db.get(Item, uuid.UUID(identity)).image_data = picture('JPEG', (220, 220)); db.commit()
    assert review(client, job).status_code == 409
    with factory() as db:
        assert not db.get(Item, uuid.UUID(identity)).additional_images


def test_full_gallery_preserves_result_for_download_and_rejection(studio_app, monkeypatch):
    factory, client, _ = studio_app
    identity = add(factory, additional_images=[picture('JPEG', (n, n)) for n in (100, 110, 120, 130)])
    launch(client, [identity], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    studio.run_once(factory)
    job = client.get('/api/product-studio/jobs').json()['jobs'][0]
    assert review(client, job).json()['detail'] == 'gallery_full'
    response = client.get(f"/api/product-studio/jobs/{job['id']}/image")
    assert response.status_code == 200 and response.headers['content-type'] == 'image/jpeg'
    assert review(client, job, 'reject').status_code == 200
    assert client.get(f"/api/product-studio/jobs/{job['id']}/image").status_code == 404
    with factory() as db:
        assert db.query(Job).one().byte_size == 0
        assert len(db.get(Item, uuid.UUID(identity)).additional_images) == 4


def test_permissions_and_revocation_before_dispatch(studio_app):
    factory, client, user_id = studio_app
    launch(client, [add(factory)], styles=['hanger'])
    with factory() as db:
        db.get(Usuario, user_id).role = UsuarioRole.VENDEDOR; db.commit()
    assert client.get('/api/product-studio/status').status_code == 403
    assert studio.run_once(factory)
    with factory() as db:
        assert db.query(Job).one().status == 'failed'


def test_storage_limit_checked_before_any_dispatch(studio_app, monkeypatch):
    factory, client, _ = studio_app
    draft = prepare(client, [add(factory)], styles=['hanger']).json()
    monkeypatch.setattr(settings, 'PRODUCT_STUDIO_STORAGE_MB', 1)
    response = client.post(f"/api/product-studio/batches/{draft['id']}/start", json={'confirmed': True})
    assert response.status_code == 409 and response.json()['detail'] == 'storage_limit'
    assert studio.run_once(factory) is False


def test_archive_keeps_local_copy_on_error_and_only_offloads_verified_results(studio_app, monkeypatch):
    factory, client, _ = studio_app
    launch(client, [add(factory)], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    studio.run_once(factory)
    job = client.get('/api/product-studio/jobs').json()['jobs'][0]
    assert review(client, job).status_code == 200
    monkeypatch.setattr(studio.archive, 'configured', lambda: True)
    def fail(*args): raise studio.archive.MediaArchiveError('archive_checksum')
    monkeypatch.setattr(studio.archive, 'upload', fail)
    assert studio.archive_once(factory) is False
    with factory() as db:
        row = db.get(Job, uuid.UUID(job['id']))
        raw, checksum = row.image_bytes, row.image_sha256
        assert raw and row.archive_error == 'archive_checksum' and not row.archive_item_id
        row.archive_attempted_at = now() - timedelta(minutes=16); db.commit()
    monkeypatch.setattr(studio.archive, 'upload', lambda *a: ('private-drive', 'verified-image'))
    assert studio.archive_once(factory)
    with factory() as db:
        row = db.get(Job, uuid.UUID(job['id']))
        assert row.image_bytes is None and row.byte_size == 0 and row.archive_item_id == 'verified-image'
        assert db.get(Item, row.item_id).additional_images
    monkeypatch.setattr(studio.archive, 'download', lambda drive, identity, sha: raw if sha == checksum else b'')
    response = client.get(f"/api/product-studio/jobs/{job['id']}/image")
    assert response.status_code == 200 and response.content == raw
    assert studio.archive_once(factory) is False


def test_unchecked_approval_and_partial_styles(studio_app, monkeypatch):
    factory, client, _ = studio_app
    launch(client, [add(factory)], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated); studio.run_once(factory)
    job = client.get('/api/product-studio/jobs').json()['jobs'][0]
    assert client.post(f"/api/product-studio/jobs/{job['id']}/review", json={
        'decision': 'approve', 'source_version': job['source_version'], 'confirmed': True}).status_code == 422
    batch = prepare(client, [], next_missing=True).json()
    assert [j['style'] for j in batch['jobs']] == ['ghost']


def test_same_grade_color_generates_once_and_keeps_recipients_and_brief(studio_app, monkeypatch):
    factory, client, _ = studio_app
    ids = [add(factory, group_key='modelo-a', size=size) for size in ('S', 'M', 'L')]
    other = add(factory, group_key='modelo-b')
    with factory() as db:
        db.get(Item, uuid.UUID(ids[1])).color = 'Blue'
        db.commit()
    body = launch(client, [*ids, other], styles=['hanger'], instructions='Fundo branco, destacar textura')
    assert len(body['jobs']) == 2 and body['estimated_usd'] == 4
    grouped = next(job for job in body['jobs'] if len(job['product']['targets']) == 3)
    assert {row['id'] for row in grouped['product']['targets']} == set(ids)
    calls = []
    def generate(*args, **kwargs):
        calls.append(kwargs)
        return generated(**kwargs)
    monkeypatch.setattr(studio, 'edit_catalog', generate)
    assert studio.run_once(factory)
    assert calls[0]['instructions'] == 'Fundo branco, destacar textura'
    assert calls[0]['metadata']['color'] in ('Azul', 'Blue')


def test_distinct_colors_or_models_never_share_generation(studio_app):
    factory, client, _ = studio_app
    ids = [add(factory, group_key='family', size=size) for size in ('S', 'M', 'L')]
    with factory() as db:
        db.get(Item, uuid.UUID(ids[1])).color = 'Navy'
        db.get(Item, uuid.UUID(ids[2])).name = 'Outro modelo 123'
        db.commit()
    result = prepare(client, ids, styles=['hanger'])
    assert result.status_code == 200, result.text
    assert len(result.json()['jobs']) == 3
    assert prepare(client, ids, instructions='x' * 1001).status_code == 422


def test_another_size_reuses_family_generation_and_next_batch_skips_it(studio_app, monkeypatch):
    factory, client, _ = studio_app
    first = add(factory, group_key='shared-model', size='S')
    second = add(factory, group_key='shared-model', size='M')
    launch(client, [first], styles=['hanger'])
    assert prepare(client, [second], styles=['hanger']).status_code == 422
    assert prepare(client, [], next_missing=True, styles=['hanger']).status_code == 422
    # A queued family cannot be paid twice even with an explicit new-version request.
    assert prepare(client, [second], styles=['hanger'], regenerate=True).status_code == 409
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    assert studio.run_once(factory)
    # New versions remain possible after the current generation finishes.
    assert prepare(client, [second], styles=['hanger'], regenerate=True).status_code == 200


def test_stored_model_references_keep_own_gallery_for_color_evidence(studio_app, monkeypatch):
    factory, client, _ = studio_app
    identity = add(factory)
    refs = [picture('JPEG', (201, 200)), picture('JPEG', (202, 200))]
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        item.photo_references = refs
        item.image_data = picture('JPEG', (203, 200))
        db.commit()
    batch = launch(client, [identity], styles=['hanger'])
    calls = []
    def generate(image, references, **kwargs):
        calls.append((image, references)); return generated(**kwargs)
    monkeypatch.setattr(studio, 'edit_catalog', generate)
    assert studio.run_once(factory)
    assert len(calls) == 1
    from PIL import Image
    import base64, io
    images = [calls[0][0], *calls[0][1]]
    assert [Image.open(io.BytesIO(base64.b64decode(image.data))).size for image in images] == [(201, 200), (203, 200), (202, 200)]
    assert client.get(f"/api/product-studio/jobs/{batch['jobs'][0]['id']}/references").json()['photos'] == [refs[0], picture('JPEG', (203, 200)), refs[1]]


@pytest.mark.parametrize('color', ['Azul', 'Preto', 'Bege'])
def test_destination_gallery_defines_color_even_with_another_color_model_reference(studio_app, monkeypatch, color):
    factory, client, _ = studio_app
    identity = add(factory)
    model = picture('JPEG', (201, 200))
    own = picture('JPEG', (202, 200))
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        item.color, item.image_data = color, own
        item.photo_references, item.photo_references_explicit = [model], True
        db.commit()
    batch = launch(client, [identity], styles=['hanger'])
    calls = []
    def generate(image, refs, **options):
        calls.append((image, refs, options)); return generated(**options)
    monkeypatch.setattr(studio, 'edit_catalog', generate)
    assert studio.run_once(factory)
    assert len(calls) == 1
    from app.services.ocr_images import prepare_label_image
    image, refs, options = calls[0]
    assert image.data == prepare_label_image(model).data
    assert refs[0].data == prepare_label_image(own).data
    assert options['target_color'] == color and options['color_reference_indexes'] == [1]
    evidence = client.get(f"/api/product-studio/jobs/{batch['jobs'][0]['id']}/references").json()
    assert evidence['photos'] == [model, own] and evidence['color_reference_indexes'] == [1]
    assert evidence['current'] is True


def test_changed_destination_color_photo_stops_before_paid_dispatch(studio_app, monkeypatch):
    factory, client, _ = studio_app
    identity = add(factory)
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        item.photo_references, item.photo_references_explicit = [picture('JPEG', (200, 202))], True
        db.commit()
    batch = launch(client, [identity], styles=['hanger'])
    with factory() as db:
        db.get(Item, uuid.UUID(identity)).image_data = picture('JPEG', (205, 200))
        db.commit()
    assert studio.run_once(factory)  # fixture rejects any paid call
    result = client.get(f"/api/product-studio/batches/{batch['id']}").json()['jobs'][0]
    assert result['status'] == 'failed' and result['error_code'] == 'source_changed'
    assert result['actual_usd'] == 0
