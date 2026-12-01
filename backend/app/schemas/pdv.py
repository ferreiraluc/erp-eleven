from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional, List, Literal
from datetime import datetime
from decimal import Decimal
import uuid


# ── PDV Cliente ───────────────────────────────────────────────────────────────

def validate_customer_document(customer):
    if customer.doc_tipo:
        from ..services.customer_documents import DOCUMENT_COUNTRIES, normalize_document
        country = customer.doc_pais or DOCUMENT_COUNTRIES[customer.doc_tipo]
        if customer.doc_pais and country != DOCUMENT_COUNTRIES[customer.doc_tipo]:
            raise ValueError('O país não corresponde ao tipo de documento.')
        if customer.doc and not normalize_document({'tipo': customer.doc_tipo, 'pais': country, 'numero': customer.doc}):
            raise ValueError('Confira o documento do cliente.')
        customer.doc_pais = country
    return customer


class PdvClienteCreate(BaseModel):
    nome: str
    doc: Optional[str] = None
    doc_tipo: Optional[Literal['CPF','CNPJ','RG','CI','RUC']] = None
    doc_pais: Optional[Literal['BR','PY']] = None
    telefone: Optional[str] = None
    email: Optional[str] = None
    tipo: str = "varejo"          # varejo, atacadista
    limite_fiado_gs: float = 0
    notas: Optional[str] = None

    @model_validator(mode='after')
    def document_namespace(self):
        return validate_customer_document(self)


class PdvClienteUpdate(BaseModel):
    nome: Optional[str] = None
    doc: Optional[str] = None
    doc_tipo: Optional[Literal['CPF','CNPJ','RG','CI','RUC']] = None
    doc_pais: Optional[Literal['BR','PY']] = None
    telefone: Optional[str] = None
    email: Optional[str] = None
    tipo: Optional[str] = None
    limite_fiado_gs: Optional[float] = None
    notas: Optional[str] = None
    ativo: Optional[bool] = None

    @model_validator(mode='after')
    def document_namespace(self):
        return validate_customer_document(self)


class PdvClienteResponse(BaseModel):
    id: uuid.UUID
    cadastro_cliente_id: Optional[uuid.UUID] = None
    nome: str
    doc: Optional[str]
    doc_tipo: Optional[str] = None
    doc_pais: Optional[str] = None
    telefone: Optional[str]
    email: Optional[str]
    tipo: str
    limite_fiado_gs: float
    saldo_fiado_gs: Optional[float]
    notas: Optional[str]
    ativo: bool
    created_at: datetime

    class Config:
        from_attributes = True


class PdvCustomerSelection(BaseModel):
    source: Literal['pdv', 'cadastro']
    id: uuid.UUID


class PdvCustomerOption(PdvCustomerSelection):
    nome: str
    doc: Optional[str] = None
    doc_tipo: Optional[str] = None
    telefone: Optional[str] = None
    ceps: List[str] = []


class PdvCustomerSearch(BaseModel):
    items: List[PdvCustomerOption]
    has_more: bool


# ── PDV Sale Items ────────────────────────────────────────────────────────────

def validate_pdv_quantity(value, *, avulso: bool) -> Decimal:
    """Validate exact quantities for new payloads and persisted legacy lines."""
    if isinstance(value, bool):
        raise ValueError("Informe uma quantidade numérica positiva.")
    try:
        quantity = Decimal(str(value))
    except (ValueError, ArithmeticError):
        raise ValueError("Informe uma quantidade numérica positiva.") from None
    if not quantity.is_finite() or quantity <= 0:
        raise ValueError("Informe uma quantidade finita e positiva.")
    if avulso:
        if quantity > Decimal("9999999.999") or quantity != quantity.quantize(Decimal("0.001")):
            raise ValueError("Quantidade avulsa deve ter até três casas decimais e ser no máximo 9999999.999.")
    elif quantity > 9_999_999 or quantity != quantity.to_integral_value():
        raise ValueError("Quantidade de catálogo deve ser inteira e no máximo 9999999.")
    return quantity


class PdvSaleItemCreate(BaseModel):
    item_id: Optional[uuid.UUID] = None
    item_name: str
    item_sku: Optional[str] = None
    item_category: Optional[str] = None
    item_size: Optional[str] = None
    item_color: Optional[str] = None
    quantity: Decimal = Decimal("1")
    unit_price_gs: float
    original_price_gs: Optional[float] = None
    discount_gs: float = 0.0
    is_avulso: bool = False
    location: Literal["loja", "deposito"] = "loja"

    @field_validator("quantity", mode="before")
    @classmethod
    def validate_numeric_quantity(cls, value):
        return validate_pdv_quantity(value, avulso=True)

    @model_validator(mode="after")
    def validate_stock_item(self):
        validate_pdv_quantity(self.quantity, avulso=self.is_avulso)
        if not self.is_avulso and self.item_id is None:
            raise ValueError("Selecione o produto de catálogo ou marque a linha como avulsa.")
        return self


class PdvSaleItemResponse(BaseModel):
    id: uuid.UUID
    item_id: Optional[uuid.UUID]
    item_name: str
    item_sku: Optional[str]
    item_category: Optional[str]
    item_size: Optional[str]
    item_color: Optional[str]
    quantity: float
    unit_price_gs: float
    original_price_gs: Optional[float]
    discount_gs: float
    total_gs: float
    is_avulso: bool
    location: str

    class Config:
        from_attributes = True


# ── PDV Payments ──────────────────────────────────────────────────────────────

class PdvPaymentCreate(BaseModel):
    method: str                   # Current methods validated by pdv_payments; history remains readable.
    currency: str = "GS"          # GS, BRL, USD, EUR, USDT
    amount_original: float
    exchange_rate: float = 1.0
    amount_gs: float
    card_fee_gs: float = 0
    card_fee_percent: float = 0
    cambista_id: Optional[uuid.UUID] = None
    reference: Optional[str] = None


class PdvPaymentResponse(BaseModel):
    id: uuid.UUID
    method: str
    currency: str
    amount_original: float
    exchange_rate: float
    amount_gs: float
    card_fee_gs: float = 0
    card_fee_percent: float = 0
    cambista_id: Optional[uuid.UUID]
    reference: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


# ── PDV Sale ──────────────────────────────────────────────────────────────────

class PdvSaleCreate(BaseModel):
    request_id: Optional[uuid.UUID] = None
    usd_rate_gs: Optional[Decimal] = Field(default=None, gt=0, le=1000000)
    allow_negative_stock: bool = Field(default=False, strict=True)
    print_receipt: bool = False
    vendedor_id: Optional[uuid.UUID] = None
    cliente_id: Optional[uuid.UUID] = None
    cliente_nome: Optional[str] = None
    items: List[PdvSaleItemCreate]
    desconto_gs: float = Field(default=0.0, ge=0, le=9999999999999.99, allow_inf_nan=False)
    payments: List[PdvPaymentCreate]
    notas: Optional[str] = None


class PdvSaleResponse(BaseModel):
    usd_rate_gs: Optional[Decimal] = None
    id: uuid.UUID
    vendedor_id: Optional[uuid.UUID]
    cliente_id: Optional[uuid.UUID]
    cliente_nome: Optional[str]
    subtotal_gs: float
    desconto_gs: float
    total_gs: float
    status: str
    stock_applied: bool
    notas: Optional[str]
    items: List[PdvSaleItemResponse]
    payments: List[PdvPaymentResponse]
    created_at: datetime

    class Config:
        from_attributes = True


class PdvSaleListItem(BaseModel):
    id: uuid.UUID
    cliente_nome: Optional[str]
    total_gs: float
    desconto_gs: float
    status: str
    items_count: int
    payment_methods: List[str]
    created_at: datetime

    class Config:
        from_attributes = True


# ── Fiado ─────────────────────────────────────────────────────────────────────

class PdvFiadoPaymentCreate(BaseModel):
    valor_gs: float
    notas: Optional[str] = None


class PdvFiadoMovementResponse(BaseModel):
    id: uuid.UUID
    tipo: str
    valor_gs: float
    saldo_gs: float
    notas: Optional[str]
    sale_id: Optional[uuid.UUID]
    created_at: datetime

    class Config:
        from_attributes = True
