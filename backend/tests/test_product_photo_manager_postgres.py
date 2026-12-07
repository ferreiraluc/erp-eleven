"""Real PostgreSQL migration, row locks and idempotency for the photo manager."""
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from fastapi import HTTPException
from app.models.inventory import Item
from app.models.usuario import Usuario
from app.models.access import AuditEvent
from app.schemas.product_photo_manager import PhotoPlan, PhotoApply
from app.services import product_photo_manager as manager
from app.services import product_studio as studio
from test_access_postgres import pg, upgrade
from test_product_studio_postgres import queue
from test_inventory_ocr import picture


def test_migration_preserves_existing_photos_and_empty_legacy_references(pg):
    engine, schema = pg
    with engine.begin() as conn:
        conn.exec_driver_sql(f'SET LOCAL search_path TO {schema}')
        conn.exec_driver_sql("CREATE TABLE inventory_items (id int PRIMARY KEY, image_data text, photo_references json)")
        conn.exec_driver_sql("INSERT INTO inventory_items VALUES (1, 'fixture', '[]')")
        upgrade(conn, 'k9t0u1v2w3x4_explicit_photo_references.py')
        assert conn.exec_driver_sql('SELECT image_data,photo_references,photo_references_explicit FROM inventory_items').one() == ('fixture', [], False)


def test_concurrent_save_same_receipt_once_and_different_receipts_conflict(queue):
    factory, user_id, item_id = queue
    photo = picture('JPEG', (90, 90))
    with factory() as db:
        user = db.get(Usuario, user_id)
        data = manager.view(db, item_id, user)
        plan = PhotoPlan(source_id=item_id, source_version=data['version'], item_ids=[item_id],
                         gallery=[studio.digest(photo)], references=[], uploads=[photo])
        previews = [manager.preview(db, plan, user) for _ in range(2)]
    barrier = Barrier(2)
    def save(token):
        with factory() as db:
            user = db.get(Usuario, user_id); barrier.wait(timeout=10)
            try:
                return manager.apply(db, PhotoApply(**plan.model_dump(), preview_token=token, confirmed=True), user)
            except HTTPException as exc:
                return exc.detail
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(save, [previews[0]['preview_token']] * 2))
    assert sorted(r['already_applied'] for r in results) == [False, True]
    with factory() as db:
        assert db.query(AuditEvent).filter(AuditEvent.entity == 'product_photo_manager').count() == 1
        current = manager.view(db, item_id, db.get(Usuario, user_id))
        assert current['references'] == []
        plan = PhotoPlan(source_id=item_id, source_version=current['version'], item_ids=[item_id],
                         gallery=[], references=[], uploads=[])
        previews = [manager.preview(db, plan, db.get(Usuario, user_id)) for _ in range(2)]
    barrier = Barrier(2)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(save, [p['preview_token'] for p in previews]))
    assert sum(isinstance(r, dict) for r in results) == 1
    assert 'photo_manager_changed' in results
    with factory() as db:
        row = db.get(Item, item_id)
        assert (row.stock_loja, row.stock_deposito, row.current_stock) == (1, 4, 5)


def test_changed_destination_aborts_whole_group_after_lock(queue):
    factory, user_id, a = queue
    b = uuid.uuid4()
    with factory() as db:
        db.add(Item(id=b, name='Other', sku_internal='OTHER', image_data=picture()))
        db.commit()
        user = db.get(Usuario, user_id)
        data = manager.view(db, a, user)
        plan = PhotoPlan(source_id=a, source_version=data['version'], item_ids=[a, b], gallery=[], references=[])
        proposed = manager.preview(db, plan, user)
    with factory() as db:
        db.get(Item, b).name = 'Changed'; db.commit()
    with factory() as db:
        try:
            manager.apply(db, PhotoApply(**plan.model_dump(), preview_token=proposed['preview_token'], confirmed=True), db.get(Usuario, user_id))
            raise AssertionError('Must conflict')
        except HTTPException as exc:
            assert exc.detail == 'photo_manager_changed'
        assert db.get(Item, a).image_data == picture()


def test_bulk_removal_retries_do_not_restore_or_repeat_deleted_references(queue):
    factory, user_id, a = queue
    b = uuid.uuid4(); detail = picture('JPEG', (85, 85))
    with factory() as db:
        db.get(Item, a).photo_references = [picture(), detail]
        db.add(Item(id=b, name='Other size', sku_internal='OTHER', image_data=picture(), photo_references=[detail]))
        db.commit()
        user = db.get(Usuario, user_id); source = manager.view(db, a, user)
        plan = PhotoPlan(source_id=a, source_version=source['version'], item_ids=[a, b], mode='remove',
                         gallery=[studio.digest(picture())], references=[studio.digest(detail)])
        token = manager.preview(db, plan, user)['preview_token']
    barrier = Barrier(2)
    def remove(_):
        with factory() as db:
            user = db.get(Usuario, user_id); barrier.wait(timeout=10)
            return manager.apply(db, PhotoApply(**plan.model_dump(), preview_token=token, confirmed=True), user)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(remove, range(2)))
    assert sorted(r['already_applied'] for r in results) == [False, True]
    with factory() as db:
        for identity in (a, b):
            row = db.get(Item, identity)
            assert row.image_data is None and studio.original_photos(db, row) == []
            assert row.photo_references_explicit
        assert db.query(AuditEvent).filter(AuditEvent.entity == 'product_photo_manager').count() == 1
