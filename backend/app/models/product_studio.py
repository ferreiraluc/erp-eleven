"""Durable image jobs. Originals and inventory balances are never overwritten."""
import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey, Integer, JSON, Numeric, LargeBinary, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import deferred
from ..database import Base
from .access import now


class ProductStudioBatch(Base):
    __tablename__ = 'product_studio_batches'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_key = Column(UUID(as_uuid=True), unique=True, nullable=False)
    request_hash = Column(String(64), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey('usuarios.id'), nullable=False)
    status = Column(String(20), nullable=False, default='draft')
    style = Column(String(20), nullable=False)
    model = Column(String(80), nullable=False)
    quality = Column(String(12), nullable=False)
    budget_usd = Column(Numeric(12, 6), nullable=False)
    estimated_usd = Column(Numeric(12, 6), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    started_at = Column(DateTime(timezone=True))
    cancelled_at = Column(DateTime(timezone=True))


class ProductStudioJob(Base):
    __tablename__ = 'product_studio_jobs'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    batch_id = Column(UUID(as_uuid=True), ForeignKey('product_studio_batches.id'), nullable=False)
    item_id = Column(UUID(as_uuid=True), ForeignKey('inventory_items.id'), nullable=False)
    status = Column(String(20), nullable=False, default='draft')
    source_version = Column(String(64), nullable=False)
    product_snapshot = Column(JSON, nullable=False)
    reference_count = Column(Integer, nullable=False)
    style = Column(String(20), nullable=False)
    # Optional references supplied specifically for this product; purged after processing.
    references = deferred(Column(JSON))
    reference_bytes = Column(Integer, nullable=False, default=0)
    estimated_usd = Column(Numeric(12, 6), nullable=False)
    actual_usd = Column(Numeric(12, 6))
    usage = Column(JSON)
    error_code = Column(String(60))
    claim_token = Column(UUID(as_uuid=True))
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    started_at = Column(DateTime(timezone=True))
    finished_at = Column(DateTime(timezone=True))
    reviewed_at = Column(DateTime(timezone=True))
    reviewed_by = Column(UUID(as_uuid=True), ForeignKey('usuarios.id'))
    # Read only on explicit preview/download. Never included in catalog queries.
    image_bytes = deferred(Column(LargeBinary))
    thumbnail = deferred(Column(String))
    byte_size = Column(Integer, nullable=False, default=0)
    image_sha256 = Column(String(64))
    gallery_sha256 = Column(String(64))
    archive_drive_id = Column(String(200))
    archive_item_id = Column(String(200))
    archive_attempted_at = Column(DateTime(timezone=True))
    archive_error = Column(String(60))
    __table_args__ = (
        Index('ix_product_studio_queue', 'status', 'created_at'),
        Index('ix_product_studio_item', 'item_id', 'status'),
        Index('ix_product_studio_batch', 'batch_id', 'created_at'),
        Index('ix_product_studio_gallery_sha256', 'gallery_sha256'),
        Index('ix_product_studio_generation', product_snapshot['generation_key'].as_string(), 'style', 'status'),
    )
