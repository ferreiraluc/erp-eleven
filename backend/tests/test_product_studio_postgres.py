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
        upgrade(conn, 'i7r8s9t0u1v2_studio_generation_key.py')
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


def test_reviewed_movement_receipt_serializes_retries_and_competing_sells(queue):
    from app.models.inventory import StockMovement
    from app.schemas.inventory_movement_batch import MovementBatch
    from app.services.inventory_movement_batch import apply
    factory, user_id, item_id = queue
    with factory() as db:
        StockMovement.__table__.create(db.bind, checkfirst=True)
    body = dict(confirmed=True, items=[dict(item_id=item_id, movement_type='transfer', quantity=2,
        location_from='deposito', location_to='loja', expected_loja=1, expected_deposito=4, expected_total=5)])
    request = MovementBatch(request_key=uuid.uuid4(), **body)
    barrier = Barrier(2)
    def transfer(current):
        with factory() as db:
            user = db.get(Usuario, user_id); barrier.wait(timeout=5)
            try: return apply(db, current, user)
            except HTTPException as exc: return exc.status_code
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(transfer, [request, request]))
    assert sorted(result['already_applied'] for result in results) == [False, True]
    with factory() as db:
        row = db.get(Item, item_id)
        assert (row.stock_loja, row.stock_deposito, row.current_stock) == (3, 2, 5)
        assert db.query(StockMovement).count() == 1
    # Two different requests based on the same balance: only one may commit.
    body['items'][0].update(quantity=1, expected_loja=3, expected_deposito=2)
    barrier = Barrier(2)
    requests = [MovementBatch(request_key=uuid.uuid4(), **body) for _ in range(2)]
    with ThreadPoolExecutor(2) as pool: results = list(pool.map(transfer, requests))
    assert sum(isinstance(value, dict) for value in results) == 1 and 409 in results
    with factory() as db:
        assert db.query(StockMovement).count() == 2
        assert db.get(Item, item_id).stock_deposito == 1


def test_distinct_sizes_share_one_generation_key_under_postgres_start_lock(queue):
    factory, user_id, first_id = queue
    second_id = uuid.uuid4()
    with factory() as db:
        first = db.get(Item, first_id)
        first.name, first.size, first.color, first.group_key = 'Camisa S', 'S', 'Azul', 'family'
        db.add(Item(id=second_id, name='Camisa M', size='M', color='Blue', group_key='family',
                    sku_internal='STUDIO-M', image_data=picture()))
        db.commit()
    batches = [draft(factory, user_id, identity) for identity in (first_id, second_id)]
    barrier = Barrier(2)
    def start(batch):
        with factory() as db:
            user = db.get(Usuario, user_id); barrier.wait(timeout=5)
            try: return studio.start(db, uuid.UUID(batch['id']), user)['status']
            except HTTPException as exc: return exc.detail
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(start, batches)) == ['product_in_progress', 'running']
    with factory() as db:
        assert db.query(Job).filter(Job.status == 'queued').count() == 1
        db.execute(sa.text('SET LOCAL enable_seqscan = off'))
        statement = db.query(Job.id).filter(Job.product_snapshot['generation_key'].as_string() == 'probe',
                                            Job.style == 'hanger', Job.status == 'queued').statement
        sql = statement.compile(dialect=db.bind.dialect, compile_kwargs={'literal_binds': True})
        plan = db.execute(sa.text('EXPLAIN ' + str(sql))).scalars().all()
        assert 'ix_product_studio_generation' in '\n'.join(plan)
