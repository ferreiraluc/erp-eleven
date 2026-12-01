from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime
from decimal import Decimal
import uuid
from ..models.pedido import PedidoStatus
from .tag_status import TagStatusSimple
from .cliente import ClienteSimple

class PedidoBase(BaseModel):
    descricao: str
    valor_total: Decimal
    moeda: Optional[str] = 'R$'
    cliente_nome: Optional[str] = None
    cliente_telefone: Optional[str] = None
    cliente_email: Optional[str] = None
    endereco_entrega: Optional[str] = None
    status: Optional[PedidoStatus] = PedidoStatus.PENDENTE
    codigo_rastreio: Optional[str] = None
    cliente_id: Optional[uuid.UUID] = None

class PedidoCreate(PedidoBase):
    created_by: Optional[uuid.UUID] = None
    tag_ids: Optional[List[uuid.UUID]] = []

class PedidoUpdate(BaseModel):
    descricao: Optional[str] = None
    valor_total: Optional[Decimal] = None
    moeda: Optional[str] = None
    cliente_nome: Optional[str] = None
    cliente_telefone: Optional[str] = None
    cliente_email: Optional[str] = None
    endereco_entrega: Optional[str] = None
    status: Optional[PedidoStatus] = None
    codigo_rastreio: Optional[str] = None
    tag_ids: Optional[List[uuid.UUID]] = None
    cliente_id: Optional[uuid.UUID] = None

class PedidoResponse(PedidoBase):
    id: uuid.UUID
    numero_pedido: str
    created_at: datetime
    updated_at: datetime
    created_by: Optional[uuid.UUID] = None
    tags: List[TagStatusSimple] = []
    archived_at: Optional[datetime] = None
    cliente: Optional[ClienteSimple] = None
    anexos_count: int = 0
    commerce_status: Optional[str] = None
    commerce_version: int = 1
    sale_id: Optional[uuid.UUID] = None
    subtotal_gs: Optional[Decimal] = None
    desconto_gs: Optional[Decimal] = None
    total_gs: Optional[Decimal] = None
    paid_gs: Optional[Decimal] = None
    usd_rate_gs: Optional[Decimal] = None
    reserved_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None
    remaining_quantity: Optional[float] = None
    vendedor_nome: Optional[str] = None

    class Config:
        from_attributes = True


class PedidoPage(BaseModel):
    items: List[PedidoResponse]
    total: int
    page: int
    page_size: int
