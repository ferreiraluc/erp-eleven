from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field
from ..services.ocr_images import MAX_ENCODED_LENGTH


class PhotoRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    image: str = Field(min_length=1, max_length=MAX_ENCODED_LENGTH)


class PhotoEditRequest(PhotoRequest):
    confirmed: Literal[True]
    target_color: str | None = Field(default=None, max_length=50)
    instructions: str = Field(default="", max_length=1000)
    references: list[Annotated[str, Field(max_length=MAX_ENCODED_LENGTH)]] = Field(default_factory=list, max_length=4)
    color_references: list[Annotated[str, Field(max_length=MAX_ENCODED_LENGTH)]] = Field(default_factory=list, max_length=4)


class ProductPhotoResponse(BaseModel):
    model_config = ConfigDict(extra='ignore', str_strip_whitespace=True)
    name: str = Field(default='', max_length=200)
    description: str = Field(default='', max_length=1000)
    category: str = Field(default='', max_length=100)
    color: str = Field(default='', max_length=50)
    brand: str = Field(default='', max_length=100)
    size: str = Field(default='', max_length=50)
    brand_evidence: str = Field(default='', max_length=200)
    size_evidence: str = Field(default='', max_length=100)
    single_product: bool = False
    requires_review: Literal[True] = True


class PhotoEditResponse(BaseModel):
    image: str
    model: str
    quality: str = 'high'
    requires_review: Literal[True] = True
    estimated_cost_usd: float | None = None
    usage: dict[str, int] = Field(default_factory=dict)
