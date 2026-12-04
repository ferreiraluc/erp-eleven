import uuid

from app.models.inventory import Item, StockMovement
from app.models.access import AuditEvent
from app.models.product_studio import ProductStudioJob as Job
from app.services import product_studio as studio
from test_product_studio import (
    studio_app, manager_stock_app, stock_app, setup, add, launch, generated, review,
)
from test_inventory_ocr import picture


def approved(studio_app, monkeypatch, **changes):
    factory, client, _ = studio_app
    source = add(factory, **changes)
    batch = launch(client, [source], styles=['hanger'])
    monkeypatch.setattr(studio, 'edit_catalog', generated)
    assert studio.run_once(factory)
    job = batch['jobs'][0]
    assert review(client, job).status_code == 200
    # Copying photos must never call the paid provider.
    monkeypatch.setattr(studio, 'edit_catalog', lambda *a, **k: (_ for _ in ()).throw(AssertionError('paid call')))
    return source, job


def preview(client, job, ids, mode='additional'):
    return client.post(f"/api/product-studio/jobs/{job['id']}/photo-preview", json={'item_ids': ids, 'placement': mode})


def apply(client, job, result):
    return client.post(f"/api/product-studio/jobs/{job['id']}/apply-photo", json={
        'confirmed': True, 'preview_token': result.json()['preview_token']})


def test_copy_grade_additional_and_promote_preserves_originals_and_stock(studio_app, monkeypatch):
    factory, client, _ = studio_app
    source, job = approved(studio_app, monkeypatch, group_key='Grade exemplo')
    target = add(factory, group_key='Grade exemplo')
    other = add(factory)
    result = preview(client, job, [source, target])
    assert result.status_code == 200 and result.json()['ready_count'] == 1
    assert apply(client, job, result).json()['applied_count'] == 1
    assert apply(client, job, result).json()['already_applied'] is True
    promote = preview(client, job, [source, target], 'primary')
    assert apply(client, job, promote).json()['applied_count'] == 2
    with factory() as db:
        for identity in (source, target):
            item = db.get(Item, uuid.UUID(identity))
            assert item.image_data != picture() and item.additional_images == [picture()]
            assert studio.original_photos(db, item) == [picture()]
            assert (item.stock_loja, item.stock_deposito, item.current_stock) == (2, 3, 5)
        assert db.get(Item, uuid.UUID(other)).additional_images is None
        assert db.query(StockMovement).count() == 0
        assert db.query(AuditEvent).filter(AuditEvent.entity == 'product_studio_photo').count() == 2
    assert preview(client, job, [source, target], 'primary').json()['ready_count'] == 0


def test_full_galleries_skipped_but_existing_secondary_can_be_promoted(studio_app, monkeypatch):
    factory, client, _ = studio_app
    source, job = approved(studio_app, monkeypatch)
    target = add(factory, additional_images=[picture('JPEG', (n, n)) for n in (30, 40, 50, 60)])
    with factory() as db:
        row = db.get(Item, uuid.UUID(source))
        row.additional_images = [*row.additional_images, *[picture('JPEG', (n, n)) for n in (30, 40, 50)]]
        db.commit()
    result = preview(client, job, [source, target], 'primary')
    assert result.json()['ready_count'] == 1
    assert sorted(i['status'] for i in result.json()['items']) == ['full', 'ready']
    assert apply(client, job, result).json()['applied_count'] == 1
    with factory() as db:
        assert len(db.get(Item, uuid.UUID(source)).additional_images) == 4
        assert db.get(Item, uuid.UUID(target)).image_data == picture()


def test_snapshot_conflict_is_atomic_and_preview_cannot_be_forged(studio_app, monkeypatch):
    factory, client, _ = studio_app
    _, job = approved(studio_app, monkeypatch)
    a, b = add(factory), add(factory)
    result = preview(client, job, [a, b], 'primary')
    with factory() as db:
        row = db.get(Item, uuid.UUID(b)); row.color = 'Preto'; db.commit()
    assert apply(client, job, result).status_code == 409
    with factory() as db:
        assert db.get(Item, uuid.UUID(a)).image_data == picture()
    token = result.json()['preview_token']
    assert client.post(f"/api/product-studio/jobs/{job['id']}/apply-photo", json={
        'preview_token': token[:-10] + '0' * 10, 'confirmed': True}).status_code == 409
    assert client.post(f"/api/product-studio/jobs/{job['id']}/apply-photo", json={
        'preview_token': token}).status_code == 422


def test_grade_lists_actual_members_and_equivalent_colors(studio_app, monkeypatch):
    factory, client, _ = studio_app
    source, job = approved(studio_app, monkeypatch, group_key='Exata')
    blue, red, deleted = [add(factory, group_key='Exata') for _ in range(3)]
    add(factory, group_key='Parecida')
    with factory() as db:
        db.get(Item, uuid.UUID(blue)).color = 'Blue'
        db.get(Item, uuid.UUID(red)).color = 'Red'
        from app.models.access import now
        db.get(Item, uuid.UUID(deleted)).deleted_at = now(); db.commit()
    result = client.get(f"/api/product-studio/jobs/{job['id']}/photo-targets").json()
    assert result['total'] == 3
    assert {i['id'] for i in result['items'] if i['same_color']} == {source, blue}
    assert preview(client, job, [red]).json()['items'][0]['different_color'] is True
    assert preview(client, job, [deleted]).status_code == 409


def test_approved_image_required_and_no_primary_is_explicit(studio_app, monkeypatch):
    factory, client, _ = studio_app
    source, job = approved(studio_app, monkeypatch)
    target = add(factory)
    with factory() as db:
        db.get(Item, uuid.UUID(target)).image_data = None; db.commit()
    result = preview(client, job, [target])
    assert result.json()['items'][0]['status'] == 'needs_primary'
    assert apply(client, job, result).json()['applied_count'] == 0
    result = preview(client, job, [target], 'primary')
    assert apply(client, job, result).json()['applied_count'] == 1
    with factory() as db:
        db.get(Job, uuid.UUID(job['id'])).status = 'review'; db.commit()
    assert preview(client, job, [source]).status_code == 409


def test_archived_image_reuses_compact_photo_without_external_download(studio_app, monkeypatch):
    factory, client, _ = studio_app
    source, job = approved(studio_app, monkeypatch)
    with factory() as db:
        row = db.get(Job, uuid.UUID(job['id'])); row.image_bytes = None; row.archive_item_id = 'remote'; db.commit()
    from app.services import product_media_onedrive
    monkeypatch.setattr(product_media_onedrive, 'download', lambda *a: (_ for _ in ()).throw(AssertionError('download')))
    result = preview(client, job, [source], 'primary')
    assert apply(client, job, result).json()['applied_count'] == 1


def test_replication_requires_current_manager_permissions(studio_app, monkeypatch):
    from app.models.usuario import Usuario, UsuarioRole
    factory, client, user_id = studio_app
    source, job = approved(studio_app, monkeypatch)
    result = preview(client, job, [source], 'primary')
    with factory() as db:
        db.get(Usuario, user_id).role = UsuarioRole.VENDEDOR; db.commit()
    assert client.get(f"/api/product-studio/jobs/{job['id']}/photo-targets").status_code == 403
    assert preview(client, job, [source], 'primary').status_code == 403
    assert apply(client, job, result).status_code == 403
    with factory() as db:
        assert db.get(Item, uuid.UUID(source)).image_data == picture()
