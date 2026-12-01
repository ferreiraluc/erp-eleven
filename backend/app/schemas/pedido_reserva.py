"""Explicit, bounded commands for a commercial order. Never implicit payments."""
import uuid
from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator
from .pdv import PdvPaymentCreate, validate_pdv_quantity


class ReservaCommand(BaseModel):
    request_id: uuid.UUID
    confirm: Literal[True]
    expected_version: Optional[int] = Field(default=None, ge=1)


class ReservaItemInput(BaseModel):
    item_id: Optional[uuid.UUID] = None
    is_avulso: bool = False
    item_name: Optional[str] = Field(default=None, max_length=300)
    item_sku: Optional[str] = Field(default=None, max_length=50)
    item_size: Optional[str] = Field(default=None, max_length=50)
    item_color: Optional[str] = Field(default=None, max_length=50)
    item_category: Optional[str] = Field(default=None, max_length=100)
    location: Literal['loja', 'deposito'] = 'loja'
    quantity: Decimal
    unit_price_gs: Decimal = Field(ge=0, le=9999999999999.99, max_digits=15, decimal_places=2, allow_inf_nan=False)
    discount_gs: Decimal = Field(default=Decimal('0'), ge=0, max_digits=15, decimal_places=2, allow_inf_nan=False)

    @field_validator('quantity', mode='before')
    @classmethod
    def valid_quantity(cls, value):
        return validate_pdv_quantity(value, avulso=True)

    @model_validator(mode='after')
    def valid_item(self):
        validate_pdv_quantity(self.quantity, avulso=self.is_avulso)
        if self.is_avulso:
            if self.item_id or not (self.item_name or '').strip():
                raise ValueError('Informe o nome do item avulso, sem vínculo de estoque.')
            self.item_name = self.item_name.strip()
        elif not self.item_id:
            raise ValueError('Selecione o produto ou marque a linha como avulsa.')
        if self.discount_gs > self.quantity * self.unit_price_gs:
            raise ValueError('O desconto do item não pode superar seu valor.')
        return self


class ReservaWrite(ReservaCommand):
    pdv_cliente_id: Optional[uuid.UUID] = None
    cliente_nome: Optional[str] = Field(default=None, max_length=200)
    mode: Literal['reserved', 'quote'] = 'reserved'
    items: list[ReservaItemInput] = Field(min_length=1, max_length=200)
    usd_rate_gs: Decimal = Field(gt=0, le=1000000, max_digits=12, decimal_places=4, allow_inf_nan=False)
    desconto_gs: Decimal = Field(default=Decimal('0'), ge=0, le=9999999999999.99, max_digits=15, decimal_places=2, allow_inf_nan=False)
    notas: Optional[str] = Field(default=None, max_length=4000)

    @model_validator(mode='after')
    def reservation_customer(self):
        if self.mode == 'reserved' and not self.pdv_cliente_id:
            raise ValueError('Selecione o cliente para reservar as peças.')
        return self


class ReservaPayment(ReservaCommand):
    payment: PdvPaymentCreate


class PedidoAtendimento(ReservaWrite):
    order_id: Optional[uuid.UUID] = None
    action: Literal['save', 'checkout'] = 'save'
    payments: list[PdvPaymentCreate] = Field(default_factory=list, max_length=30)
    print_receipt: bool = False

    @model_validator(mode='after')
    def quote_receipts(self):
        if self.mode == 'quote' and self.action == 'save' and self.payments:
            raise ValueError('Orçamento não registra pagamentos. Separe o pedido para receber um sinal.')
        return self


class ReservaReason(ReservaCommand):
    reason: str = Field(min_length=3, max_length=1000)

    @field_validator('reason')
    @classmethod
    def nonblank_reason(cls, value):
        if len(value.strip()) < 3:
            raise ValueError('Informe o motivo com pelo menos três caracteres.')
        return value.strip()


class ReservaCheckout(ReservaCommand):
    payments: list[PdvPaymentCreate] = Field(default_factory=list, max_length=30)
    print_receipt: bool = False


class ReservaRefund(ReservaReason):
    amount_gs: Optional[Decimal] = Field(default=None, gt=0, le=9999999999999.99, max_digits=15, decimal_places=2, allow_inf_nan=False)


class ReservaReturnLine(BaseModel):
    line_id: uuid.UUID
    quantity: Decimal = Field(gt=0, le=Decimal('9999999.999'), max_digits=10, decimal_places=3, allow_inf_nan=False)


class ReservaReturn(ReservaReason):
    lines: list[ReservaReturnLine] = Field(min_length=1, max_length=200)
