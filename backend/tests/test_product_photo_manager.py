"""Synthetic photos only; managing the gallery never calls an image provider."""
import uuid

import pytest
from app.models.inventory import Item, StockMovement
from app.models.access import AuditEvent
from app.schemas.product_photo_manager import PhotoPlan, PhotoApply
from app.services import product_photo_manager as manager
from app.services import product_studio as studio
from test_product_studio import studio_app, manager_stock_app, stock_app, setup, add, prepare
from test_inventory_ocr import picture


def view(client, identity):
    response = client.get(f'/api/product-studio/products/{identity}/photos')
    assert response.status_code == 200, response.text
    assert response.headers['cache-control'] == 'no-store'
    return response.json()


def plan(data, **changes):
    return dict(source_id=data['id'], source_version=data['version'], item_ids=[data['id']],
                mode='replace', gallery=data['gallery'], references=data['references'], uploads=[], **changes)


def preview(client, payload):
    return client.post('/api/product-studio/product-photos/preview', json=payload)


def apply(client, payload, token):
    return client.post('/api/product-studio/product-photos/apply', json={**payload, 'preview_token': token, 'confirmed': True})


def save(client, payload):
    result = preview(client, payload)
    assert result.status_code == 200, result.text
    return apply(client, payload, result.json()['preview_token'])


def test_delete_cover_also_deletes_reference_and_promotes_next_without_stock_changes(studio_app):
    factory, client, _ = studio_app
    second, detail = picture('JPEG', (70, 70)), picture('JPEG', (80, 80))
    identity = add(factory, additional_images=[second], photo_references=[picture(), second, detail])
    data = view(client, identity)
    payload = plan(data)
    payload.update(gallery=[studio.digest(second)], references=[studio.digest(second), studio.digest(detail)])
    assert save(client, payload).status_code == 200
    with factory() as db:
        item = db.get(Item, uuid.UUID(identity))
        assert item.image_data == second and item.additional_images == []
        assert studio.original_photos(db, item) == [second, detail]
        assert item.photo_references_explicit is True
        assert (item.current_stock, item.stock_loja, item.stock_deposito) == (5, 2, 3)
        assert db.query(StockMovement).count() == 0
        assert picture() not in str([event.changes for event in db.query(AuditEvent)])


def test_empty_references_disable_generation_without_removing_catalog_and_legacy_empty_is_preserved(studio_app):
    factory, client, _ = studio_app
    identity = add(factory, photo_references=[])
    data = view(client, identity)
    assert data['references'] == data['gallery']  # Old app's [] still means legacy automatic choice.
    payload = plan(data); payload['references'] = []
    assert save(client, payload).status_code == 200
    assert view(client, identity)['references'] == []
    response = prepare(client, [identity])
    assert response.status_code == 422 and response.json()['detail'] == 'product_without_photo'
    with factory() as db:
        assert db.get(Item, uuid.UUID(identity)).image_data == picture()


def test_upload_new_reference_and_photo_and_copy_only_to_chosen_targets(studio_app):
    factory, client, _ = studio_app
    a, b, untouched = [add(factory) for _ in range(3)]
    photo, detail = picture('JPEG', (90, 90)), picture('JPEG', (100, 100))
    data = view(client, a); payload = plan(data)
    payload.update(item_ids=[a, b], gallery=[studio.digest(photo)], references=[studio.digest(photo), studio.digest(detail)], uploads=[photo, detail])
    proposed = preview(client, payload)
    assert proposed.status_code == 200 and proposed.json()['can_apply']
    assert all(i['removed_count'] == 1 for i in proposed.json()['items'])
    response = apply(client, payload, proposed.json()['preview_token'])
    assert response.status_code == 200
    assert apply(client, payload, proposed.json()['preview_token']).json()['already_applied'] is True
    with factory() as db:
        for identity in (a, b):
            item = db.get(Item, uuid.UUID(identity))
            assert item.image_data == photo and studio.original_photos(db, item) == [photo, detail]
        assert db.get(Item, uuid.UUID(untouched)).image_data == picture()
        assert db.query(AuditEvent).filter(AuditEvent.entity == 'product_photo_manager').count() == 1


def test_full_target_aborts_entire_batch_and_stale_target_or_source_conflicts(studio_app):
    factory, client, _ = studio_app
    a, b = add(factory), add(factory, additional_images=[picture('JPEG', (n, n)) for n in (30, 40, 50, 60)])
    photo = picture('JPEG', (90, 90)); payload = plan(view(client, a))
    payload.update(item_ids=[a, b], mode='primary', gallery=[studio.digest(photo)], references=[], uploads=[photo])
    proposed = preview(client, payload).json()
    assert not proposed['can_apply']
    assert apply(client, payload, proposed['preview_token']).status_code == 422
    with factory() as db:
        assert db.get(Item, uuid.UUID(a)).image_data == picture()
    payload['mode'] = 'replace'; proposed = preview(client, payload).json()
    with factory() as db:
        db.get(Item, uuid.UUID(b)).color = 'Red'; db.commit()
    assert apply(client, payload, proposed['preview_token']).status_code == 409
    with factory() as db:
        assert db.get(Item, uuid.UUID(a)).image_data == picture()
    payload['item_ids'] = [b]
    proposed = preview(client, payload).json()
    with factory() as db:
        db.get(Item, uuid.UUID(a)).additional_images = [photo]; db.commit()
    assert apply(client, payload, proposed['preview_token']).status_code == 409


def test_add_and_promote_deduplicate_and_preserve_originals(studio_app):
    factory, client, _ = studio_app
    photo = picture('JPEG', (90, 90))
    a, b = add(factory, additional_images=[photo]), add(factory)
    payload = plan(view(client, a)); payload.update(mode='add', item_ids=[b], gallery=[studio.digest(photo)], references=[])
    assert save(client, payload).status_code == 200
    assert save(client, payload).status_code == 200
    payload['mode'] = 'primary'
    assert save(client, payload).status_code == 200
    with factory() as db:
        item = db.get(Item, uuid.UUID(b))
        assert item.image_data == photo and item.additional_images == [picture()]
        assert item.photo_references == [picture()]


def test_cannot_reference_another_product_asset_or_forge_plan_or_token(studio_app):
    factory, client, _ = studio_app
    a = add(factory)
    secret = picture('JPEG', (90, 90)); add(factory, additional_images=[secret])
    payload = plan(view(client, a)); payload['gallery'] = [studio.digest(secret)]
    assert preview(client, payload).status_code == 422
    payload = plan(view(client, a)); proposed = preview(client, payload).json()
    payload['references'] = []
    assert apply(client, payload, proposed['preview_token']).status_code == 409
    payload = plan(view(client, a))
    assert apply(client, payload, 'invalid').status_code == 409
    for upload in ('https://external.invalid/a.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,invalid'):
        payload['uploads'] = [upload]
        assert preview(client, payload).status_code == 422


def test_remove_all_photos(studio_app):
    factory, client, _ = studio_app
    a = add(factory); payload = plan(view(client, a)); payload.update(gallery=[], references=[])
    assert save(client, payload).status_code == 200
    with factory() as db:
        item = db.get(Item, uuid.UUID(a))
        assert item.image_data is None and item.additional_images == [] and item.photo_references == []
        assert item.photo_references_explicit


def test_explicit_reference_exclusions_survive_variants_and_duplicates(studio_app):
    from test_inventory_variants import payload as variant_payload
    from test_inventory_duplicate import draft as duplicate_payload
    factory, client, _ = studio_app
    identity = add(factory, photo_references=[], photo_references_explicit=True)
    data = variant_payload(client, identity)
    response = client.post(f'/api/inventory/items/{identity}/variants', json=data)
    assert response.status_code == 201, response.text
    child = response.json()['created'][0]['id']
    data = duplicate_payload(client, identity, size='L')
    data['keep_group'] = False
    response = client.post(f'/api/inventory/items/{identity}/duplicate', json=data)
    assert response.status_code == 201, response.text
    for copy_id in (child, response.json()['id']):
        assert view(client, copy_id)['references'] == []


def test_permission_applies_even_to_read_and_preview(studio_app):
    from types import SimpleNamespace
    from app.models.usuario import UsuarioRole
    factory, _, _ = studio_app
    a = add(factory)
    for user in (SimpleNamespace(ativo=True, role=UsuarioRole.VENDEDOR), SimpleNamespace(ativo=False, role=UsuarioRole.GERENTE)):
        with factory() as db, pytest.raises(Exception) as exc:
            manager.view(db, uuid.UUID(a), user)
        assert exc.value.status_code == 403


def test_bulk_removal_matches_only_selected_photos_in_gallery_and_details(studio_app):
    factory, client, _ = studio_app
    detail, other = picture('JPEG', (85, 85)), picture('JPEG', (95, 95))
    a = add(factory, additional_images=[other], photo_references=[picture(), detail])
    b = add(factory, additional_images=[other], photo_references=[detail, other])
    c = add(factory)
    with factory() as db:
        db.get(Item, uuid.UUID(c)).image_data = other; db.commit()
    data = view(client, a); payload = plan(data)
    payload.update(mode='remove', item_ids=[a, b, c], gallery=[data['gallery'][0]], references=[studio.digest(detail)])
    proposed = preview(client, payload).json()
    by_id = {row['id']: row for row in proposed['items']}
    assert by_id[a]['removed_count'] == by_id[b]['removed_count'] == 1
    assert by_id[a]['removed_reference_count'] == 2
    assert by_id[b]['removed_reference_count'] == 1
    assert not by_id[c]['changed']
    result = apply(client, payload, proposed['preview_token'])
    assert result.status_code == 200 and set(result.json()['item_ids']) == {a, b}
    assert apply(client, payload, proposed['preview_token']).json()['already_applied']
    with factory() as db:
        assert db.get(Item, uuid.UUID(a)).image_data == other
        assert db.get(Item, uuid.UUID(a)).photo_references == []
        assert db.get(Item, uuid.UUID(b)).photo_references == [other]
        assert not db.get(Item, uuid.UUID(c)).photo_references_explicit
        assert db.query(StockMovement).count() == 0


def test_reuse_references_preserves_target_gallery_and_color_and_rejects_stale_source(studio_app):
    factory, client, _ = studio_app
    detail, other = picture('JPEG', (85, 85)), picture('JPEG', (95, 95))
    a, b = add(factory, photo_references=[picture(), detail]), add(factory)
    with factory() as db:
        target = db.get(Item, uuid.UUID(b)); target.image_data = other; target.color = 'Preto'; db.commit()
    payload = plan(view(client, a)); payload.update(mode='references', item_ids=[b], gallery=[])
    proposed = preview(client, payload).json()
    assert apply(client, payload, proposed['preview_token']).status_code == 200
    with factory() as db:
        target = db.get(Item, uuid.UUID(b))
        assert target.image_data == other and target.color == 'Preto'
        assert studio.original_photos(db, target) == [picture(), detail]
    proposed = preview(client, payload).json()
    with factory() as db:
        db.get(Item, uuid.UUID(a)).photo_references = [other]; db.commit()
    assert apply(client, payload, proposed['preview_token']).status_code == 409


def test_removal_plan_cannot_inject_uploads_or_empty_selection(studio_app):
    factory, client, _ = studio_app
    payload = plan(view(client, add(factory))); payload['mode'] = 'remove'
    payload['uploads'] = [picture()]
    assert preview(client, payload).status_code == 422
    payload.update(uploads=[], gallery=[], references=[])
    assert preview(client, payload).status_code == 422


@pytest.mark.parametrize('mode', ['primary', 'add'])
def test_shared_gallery_keeps_each_color_and_its_own_photos_and_details(studio_app, mode):
    factory, client, _ = studio_app
    cover, detail, extra, other = [picture('JPEG', (n, n)) for n in (71, 72, 73, 74)]
    refs = [picture('JPEG', (n, n)) for n in range(81, 86)]
    a = add(factory, additional_images=[extra], photo_references=refs)
    b, c, untouched = [add(factory) for _ in range(3)]
    with factory() as db:
        second = db.get(Item, uuid.UUID(b))
        second.image_data, second.additional_images, second.color = other, [cover], 'Preto'
        second.photo_references, second.photo_references_explicit = [other], True
        db.get(Item, uuid.UUID(c)).image_data = None
        db.commit()
    payload = plan(view(client, a))
    keys = [studio.digest(cover), studio.digest(detail)]
    payload.update(mode=mode, item_ids=[a, b, c], gallery=keys, references=keys, uploads=[cover, detail])
    proposed = preview(client, payload).json()
    assert proposed['can_apply'] and all(not row['removed_count'] for row in proposed['items'])
    token = proposed['preview_token']
    result = apply(client, payload, token)
    assert result.status_code == 200 and set(result.json()['item_ids']) == {a, b, c}
    assert apply(client, payload, token).json()['already_applied']
    with factory() as db:
        first, second, empty, skipped = [db.get(Item, uuid.UUID(i)) for i in (a, b, c, untouched)]
        assert manager.gallery(first) == ([cover, picture(), extra, detail] if mode == 'primary'
                                          else [picture(), extra, cover, detail])
        assert manager.gallery(second) == ([cover, other, detail] if mode == 'primary' else [other, cover, detail])
        assert manager.gallery(empty) == [cover, detail]
        assert studio.original_photos(db, first) == refs
        assert studio.original_photos(db, second) == [other, detail]
        assert studio.original_photos(db, empty) == [cover, detail]
        assert second.color == 'Preto' and manager.gallery(skipped) == [picture()]
        assert db.query(StockMovement).count() == 0


def test_shared_gallery_rejects_overflow_and_unrelated_references(studio_app):
    factory, client, _ = studio_app
    photos = [picture('JPEG', (n, n)) for n in range(91, 96)]
    a, b = add(factory), add(factory, additional_images=photos[:3])
    payload = plan(view(client, a))
    payload.update(mode='primary', item_ids=[a, b], gallery=[studio.digest(p) for p in photos[3:]],
                   uploads=photos[3:])
    assert preview(client, payload).status_code == 422  # Source reference outside the shared gallery.
    payload['references'] = []
    proposed = preview(client, payload).json()
    assert not proposed['can_apply'] and [row['id'] for row in proposed['items'] if row['full']] == [b]
    assert apply(client, payload, proposed['preview_token']).status_code == 422
    assert view(client, a)['gallery'] == [studio.digest(picture())]
