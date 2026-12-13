import uuid
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .product_gallery import GalleryInput

PhotoKey = Annotated[str, Field(pattern=r'^[a-f0-9]{64}$')]


class PhotoPlan(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source_id: uuid.UUID
    source_version: PhotoKey
    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    mode: Literal['replace', 'add', 'primary', 'remove', 'references'] = 'replace'
    gallery: list[PhotoKey] = Field(max_length=5)
    references: list[PhotoKey] = Field(max_length=5)
    # Send each new photograph once, even when applying it to 100 products.
    uploads: list[str] = Field(default_factory=list, max_length=10)

    @model_validator(mode='after')
    def validate_plan(self):
        self.item_ids = list(dict.fromkeys(self.item_ids))
        if len(set(self.gallery)) != len(self.gallery) or len(set(self.references)) != len(self.references):
            raise ValueError('Não repita fotos na mesma galeria ou nas referências.')
        if self.mode in ('add', 'primary') and (not self.gallery or not set(self.references) <= set(self.gallery)):
            raise ValueError('Escolha de uma a cinco fotos e use apenas referências dessas fotos.')
        if self.mode == 'remove' and (not self.gallery and not self.references or self.uploads):
            raise ValueError('Escolha fotos existentes para remover.')
        if self.mode == 'references' and (self.gallery or not self.references or self.uploads):
            raise ValueError('Escolha referências existentes para reutilizar.')
        GalleryInput(photo_references=self.uploads[:5])
        GalleryInput(photo_references=self.uploads[5:])
        return self


class PhotoApply(PhotoPlan):
    confirmed: Literal[True]
    preview_token: str = Field(min_length=1, max_length=40000)


class PhotoExport(BaseModel):
    model_config = ConfigDict(extra='forbid')
    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    scope: Literal['primary', 'gallery'] = 'primary'
