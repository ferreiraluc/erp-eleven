from sqlalchemy import Column, String, Boolean, DateTime, ForeignKey, DECIMAL, Integer, Text, JSON, CheckConstraint, Enum as SAEnum
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, deferred
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.sql import func
import uuid
import enum
from ..database import Base
from ..config import settings
from ..inventory_codes import new_inventory_code


class MovementType(enum.Enum):
    entry = "entry"
    exit = "exit"
    adjustment = "adjustment"
    transfer = "transfer"


class SessionStatus(enum.Enum):
    open = "open"
    counting = "counting"
    reviewing = "reviewing"
    applied = "applied"
    cancelled = "cancelled"


class Supplier(Base):
    __tablename__ = "suppliers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(200), nullable=False)
    contact = Column(String(200))
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: settings.now())

    items = relationship("Item", back_populates="supplier")


class Item(Base):
    __tablename__ = "inventory_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(200), nullable=False)
    description = Column(Text)
    category = Column(String(100))
    size = Column(String(50))
    color = Column(String(50))
    unit = Column(String(20), default="un")
    location = Column(String(100))
    barcode = Column(String(200))
    sku_internal = Column(String(50), unique=True, nullable=False)
    inventory_code = Column(String(10), unique=True, default=new_inventory_code)
    supplier_id = Column(UUID(as_uuid=True), ForeignKey("suppliers.id"), nullable=True)
    cost_price = Column(DECIMAL(12, 2), default=0)
    sale_price = Column(DECIMAL(12, 2), default=0)
    currency = Column(String(10), default="PYG")
    cost_currency = Column(String(10), default="BRL")
    sale_currency = Column(String(10), default="USD")
    min_stock = Column(Integer, default=0)
    max_stock = Column(Integer, default=0)
    current_stock = Column(Integer, default=0)
    stock_loja = Column(Integer, default=0)
    stock_deposito = Column(Integer, default=0)
    # Physical stock remains in its original location while held for an order.
    # Counters are changed with the order lines under the same Item row locks.
    reserved_loja = Column(Integer, nullable=False, default=0, server_default='0')
    reserved_deposito = Column(Integer, nullable=False, default=0, server_default='0')
    brand = Column(String(100), nullable=True)
    group_key = Column(String(100), nullable=True, index=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: settings.now())
    updated_at = Column(DateTime, default=lambda: settings.now(), onupdate=lambda: settings.now())
    created_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)
    image_data = Column(Text, nullable=True)
    # Gallery originals never participate in catalog, stock or PDV reads.
    additional_images = deferred(Column(JSON, nullable=True))
    # Source photograph + up to four detail references; loaded only in photo editing.
    photo_references = deferred(Column(JSON, nullable=True))
    # Explicit empty selection must not fall back to a deleted/excluded source.
    photo_references_explicit = deferred(Column(Boolean, nullable=False, default=False, server_default='false'))
    thumbnail_data = deferred(Column(Text, nullable=True))
    thumbnail_ready = deferred(Column(Boolean, nullable=False, default=False, server_default="false"))
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)

    @hybrid_property
    def available_loja(self):
        return None if self.stock_loja is None else self.stock_loja - (self.reserved_loja or 0)

    @available_loja.expression
    def available_loja(cls):
        return cls.stock_loja - cls.reserved_loja

    @hybrid_property
    def available_deposito(self):
        return None if self.stock_deposito is None else self.stock_deposito - (self.reserved_deposito or 0)

    @available_deposito.expression
    def available_deposito(cls):
        return cls.stock_deposito - cls.reserved_deposito

    @hybrid_property
    def available_stock(self):
        return None if self.current_stock is None else self.current_stock - (self.reserved_loja or 0) - (self.reserved_deposito or 0)

    @available_stock.expression
    def available_stock(cls):
        return cls.current_stock - cls.reserved_loja - cls.reserved_deposito

    @property
    def history_name(self):
        return f'Produto excluído — {self.name}' if self.deleted_at else self.name

    supplier = relationship("Supplier", back_populates="items")
    movements = relationship("StockMovement", back_populates="item")

    __table_args__ = (
        CheckConstraint('reserved_loja >= 0', name='ck_inventory_reserved_loja'),
        CheckConstraint('reserved_deposito >= 0', name='ck_inventory_reserved_deposito'),
    )


class StockMovement(Base):
    __tablename__ = "stock_movements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    item_id = Column(UUID(as_uuid=True), ForeignKey("inventory_items.id"), nullable=False)
    movement_type = Column(SAEnum(MovementType), nullable=False)
    quantity = Column(Integer, nullable=False)
    quantity_before = Column(Integer, nullable=False)
    quantity_after = Column(Integer, nullable=False)
    # Legacy movements only recorded combined stock; never infer local balances.
    stock_loja_before = Column(Integer, nullable=True)
    stock_loja_after = Column(Integer, nullable=True)
    reason = Column(String(500))
    reference_type = Column(String(50))
    reference_id = Column(String(100))
    unit_cost = Column(DECIMAL(12, 2))
    location_from = Column(String(100))
    location_to = Column(String(100))
    notes = Column(Text)
    created_at = Column(DateTime, default=lambda: settings.now())
    created_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)

    item = relationship("Item", back_populates="movements")

    @property
    def item_name(self):
        return self.item.history_name if self.item else None


class InventorySession(Base):
    __tablename__ = "inventory_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(200), nullable=False)
    status = Column(SAEnum(SessionStatus), default=SessionStatus.open)
    # Null identifies legacy counts whose quantities captured the combined total.
    count_location = Column(String(20), nullable=True)
    location_filter = Column(String(100))
    category_filter = Column(String(100))
    started_at = Column(DateTime, default=lambda: settings.now())
    finished_at = Column(DateTime)
    applied_at = Column(DateTime)
    created_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)
    notes = Column(Text)

    session_items = relationship("InventorySessionItem", back_populates="session")


class InventorySessionItem(Base):
    __tablename__ = "inventory_session_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("inventory_sessions.id"), nullable=False)
    item_id = Column(UUID(as_uuid=True), ForeignKey("inventory_items.id"), nullable=False)
    system_quantity = Column(Integer, nullable=False)
    counted_quantity = Column(Integer)
    scanned_at = Column(DateTime)
    counted_by = Column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True)

    session = relationship("InventorySession", back_populates="session_items")
    item = relationship("Item")

# All ORM entry points (CSV, bot, batch editing, duplication and UI) share taxonomy.
from sqlalchemy import event, inspect
from sqlalchemy.orm import Session
from ..services.inventory_taxonomy import normalize_pending_items

event.listen(Session, 'before_flush', normalize_pending_items)


# SQLite/local writes also invalidate previews; PostgreSQL additionally has a
# trigger for direct SQL and bulk changes. Originals remain authoritative.
@event.listens_for(Item, 'before_update')
def invalidate_item_thumbnail(mapper, connection, item):
    if inspect(item).attrs.image_data.history.has_changes():
        item.thumbnail_data = None
        item.thumbnail_ready = False
