import uuid
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .product_gallery import GalleryInput

Style = Literal['hanger', 'ghost', 'wall']


class StudioPrepare(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_key: uuid.UUID
    item_ids: list[uuid.UUID] = Field(default_factory=list, max_length=100)
    next_missing: bool = False
    styles: list[Style] = Field(default_factory=lambda: ['hanger', 'ghost'], min_length=1, max_length=3)
    budget_usd: Decimal = Field(default=Decimal('50'), ge=2, le=50, max_digits=8, decimal_places=2)
    # One item's supplementary references; never shared blindly across a batch/colors.
    references: list[str] = Field(default_factory=list, max_length=4)
    regenerate: bool = False
    group_variants: bool = True
    instructions: str = Field(default="", max_length=1000)

    @model_validator(mode='after')
    def valid_selection(self):
        self.item_ids = list(dict.fromkeys(self.item_ids))
        self.styles = list(dict.fromkeys(self.styles))
        if bool(self.item_ids) == self.next_missing:
            raise ValueError('Selecione os produtos ou escolha o próximo lote do catálogo.')
        if self.references and (len(self.item_ids) != 1 or self.next_missing):
            raise ValueError('Fotos de referência adicionais pertencem a um único produto.')
        GalleryInput(additional_images=self.references)
        return self


class StudioConfirm(BaseModel):
    model_config = ConfigDict(extra='forbid')
    confirmed: Literal[True]


class StudioReview(StudioConfirm):
    decision: Literal['approve', 'reject']
    source_version: str = Field(min_length=64, max_length=64)
    details_checked: bool = False


class StudioPhotoPreview(BaseModel):
    model_config = ConfigDict(extra='forbid')
    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    placement: Literal['primary', 'additional']

    @model_validator(mode='after')
    def unique_items(self):
        self.item_ids = list(dict.fromkeys(self.item_ids))
        return self


class StudioPhotoApply(StudioConfirm):
    preview_token: str = Field(min_length=1, max_length=40000)
