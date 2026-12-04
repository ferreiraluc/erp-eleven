"""Reviewed single/multi-product movements share the same stock service."""
import uuid
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .inventory import MovementCreate


class ReviewedMovement(MovementCreate):
    model_config = ConfigDict(extra='forbid')
    expected_loja: int
    expected_deposito: int
    expected_total: int
    expected_reserved_loja: int = 0
    expected_reserved_deposito: int = 0


class MovementBatch(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_key: uuid.UUID
    confirmed: Literal[True]
    items: list[ReviewedMovement] = Field(min_length=1, max_length=100)

    @model_validator(mode='after')
    def unique_items(self):
        if len({item.item_id for item in self.items}) != len(self.items):
            raise ValueError('Cada produto deve aparecer uma única vez.')
        for item in self.items:
            if item.reference_type or item.reference_id:
                raise ValueError('A referência da operação é definida pelo sistema.')
            if item.movement_type == 'adjustment' and not (item.reason or '').strip():
                raise ValueError('Motivo obrigatório para ajuste')
        return self
