"""Real isolated PostgreSQL locks; no production data or paid image requests."""
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

import pytest
import sqlalchemy as sa
from fastapi import HTTPException
from sqlalchemy.orm import sessionmaker
from test_access_postgres import pg, upgrade
from test_inventory_ocr import picture
from test_product_studio import generated
from app.database import Base
from app.config import settings
from app.models import Usuario, Vendedor
from app.models.usuario import UsuarioRole
from app.models.inventory import Item, Supplier
from app.models.access import AuditEvent
from app.models.product_studio import ProductStudioBatch as Batch, ProductStudioJob as Job
from app.schemas.product_studio import StudioPrepare, StudioReview
from app.services import product_studio as studio


@pytest.fixture
def queue(pg, monkeypatch):
    engine, schema = pg
    isolated = sa.create_engine(engine.url, connect_args={'options': f'-csearch_path={schema}'})
    Base.metadata.create_all(isolated, tables=[model.__table__ for model in (Usuario,Vendedor,Supplier,Item,AuditEvent)])
    with isolated.begin() as conn:
        upgrade(conn, 'g5p6q7r8s9t0_product_image_studio.py')
        upgrade(conn, 'h6q7r8s9t0u1_studio_photo_lookup.py')
    factory = sessionmaker(bind=isolated, autoflush=False)
    user_id, item_id = uuid.uuid4(), uuid.uuid4()
    with factory() as db:
        db.add(Usuario(id=user_id, nome='Fixture', email='studio@example.invalid', senha_hash='unused', role=UsuarioRole.GERENTE, ativo=True))
        db.add(Item(id=item_id, name='Original', sku_internal='STUDIO-TEST', image_data=picture(), stock_loja=1, stock_deposito=4, current_stock=5))
        db.commit()
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'unit-test-only')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_IMAGE_MODEL', 'gpt-image-2.6-sunburst')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_QUALITY', 'high')
    monkeypatch.setattr(settings, 'PRODUCT_STUDIO_ENABLED', True)
    monkeypatch.setattr(studio, 'edit_catalog', lambda *a, **k: pytest.fail('Paid call must be replaced'))
    try: yield factory, user_id, item_id
    finally: isolated.dispose()


def draft(factory, user_id, item_id, key=None):
    with factory() as db:
        return studio.prepare(db, StudioPrepare(request_key=key or uuid.uuid4(), item_ids=[item_id], styles=['hanger']), db.get(Usuario,user_id))


def test_migration_preserves_catalog_and_concurrent_starts_claim_only_one_job(queue, monkeypatch):
    factory,user_id,item_id = queue
    drafts = [draft(factory,user_id,item_id) for _ in range(2)]
    barrier = Barrier(2)
    def start(batch):
        with factory() as db:
            user = db.get(Usuario,user_id); barrier.wait(timeout=5)
            try: return studio.start(db,uuid.UUID(batch['id']),user)['status']
            except HTTPException as exc: return exc.detail
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(start,drafts)) == ['product_in_progress','running']
    entered, release = Event(), Event()
    calls = []
    def generate(*a, **kw):
        calls.append(1); entered.set(); assert release.wait(timeout=10); return generated(**kw)
    monkeypatch.setattr(studio,'edit_catalog',generate)
    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(studio.run_once,factory)
        assert entered.wait(timeout=10)
        assert pool.submit(studio.run_once,factory).result(timeout=5) is False
        release.set(); assert first.result(timeout=10)
    assert calls == [1]
    with factory() as db:
        item = db.get(Item,item_id)
        assert item.name == 'Original' and item.image_data == picture()
        assert (item.stock_loja,item.stock_deposito,item.current_stock) == (1,4,5)
        job = db.query(Job).filter(Job.status == 'review').one()
        job_id,version = job.id,job.source_version
    barrier = Barrier(2)
    def approve(_):
        with factory() as db:
            user = db.get(Usuario,user_id); barrier.wait(timeout=5)
            return studio.review(db,job_id,StudioReview(confirmed=True,decision='approve',details_checked=True,source_version=version),user)
    with ThreadPoolExecutor(2) as pool: assert all(r['status'] == 'approved' for r in pool.map(approve,range(2)))
    with factory() as db:
        assert len(db.get(Item,item_id).additional_images) == 1
        assert db.query(Job).filter(Job.status=='approved').count() == 1


def test_concurrent_identical_previews_keep_one_batch(queue):
    factory,user_id,item_id = queue
    key=uuid.uuid4(); barrier=Barrier(2)
    def prepare(_):
        barrier.wait(timeout=5)
        return draft(factory,user_id,item_id,key)['id']
    with ThreadPoolExecutor(2) as pool: assert len(set(pool.map(prepare,range(2)))) == 1
    with factory() as db: assert db.query(Batch).count() == db.query(Job).count() == 1


def test_concurrent_photo_replication_applies_once_and_keeps_original(queue, monkeypatch):
    from app.services import product_studio_photos as photos
    from app.schemas.product_studio import StudioPhotoPreview, StudioPhotoApply
    factory,user_id,item_id = queue
    batch = draft(factory,user_id,item_id)
    with factory() as db:
        studio.start(db,uuid.UUID(batch['id']),db.get(Usuario,user_id))
    monkeypatch.setattr(studio,'edit_catalog',generated)
    assert studio.run_once(factory)
    with factory() as db:
        job = db.query(Job).one()
        job_id = job.id
        studio.review(db,job_id,StudioReview(confirmed=True,decision='approve',details_checked=True,source_version=job.source_version),db.get(Usuario,user_id))
        preview = photos.preview(db,job_id,StudioPhotoPreview(item_ids=[item_id],placement='primary'),db.get(Usuario,user_id))
        indexes = sa.inspect(db.bind).get_indexes('product_studio_jobs')
        assert any(index['name']=='ix_product_studio_gallery_sha256' for index in indexes)
    barrier = Barrier(2)
    def apply(_):
        with factory() as db:
            user=db.get(Usuario,user_id); barrier.wait(timeout=5)
            return photos.apply(db,job_id,StudioPhotoApply(confirmed=True,preview_token=preview['preview_token']),user)
    with ThreadPoolExecutor(2) as pool:
        results=list(pool.map(apply,range(2)))
    assert sorted(result['already_applied'] for result in results)==[False,True]
    with factory() as db:
        item=db.get(Item,item_id)
        assert item.additional_images==[picture()]
        assert item.image_data!=picture()
        assert db.query(AuditEvent).filter(AuditEvent.entity=='product_studio_photo').count()==1
