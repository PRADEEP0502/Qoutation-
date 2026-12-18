"""Pydantic schemas: the contract with Claude's tool output AND with the Spring Boot backend (snake_case JSON)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Confidence = Literal["high", "medium", "low"]
FieldStatus = Literal["extracted", "unreadable", "needs_review"]

QUOTATION_FIELDS = [
    "document_type",  # quotation / invoice / proforma / estimate, read from the title printed on the page
    "supplier_name", "supplier_address", "supplier_phone", "supplier_email", "supplier_gstin",
    "quotation_number", "quotation_date", "validity_date", "reference_number",
    "basic_amount", "discount", "gst_percent", "gst_amount", "transportation_charges",
    "installation_charges", "other_charges", "grand_total",
    "payment_terms", "delivery_period", "warranty", "installation_details", "other_conditions",
]
ITEM_FIELDS = [
    "item_name", "item_type", "model_number", "brand", "capacity", "specifications", "description",
    "quantity", "unit", "unit_rate", "amount",
]


class FieldValue(BaseModel):
    """One extracted field. value is None whenever the text cannot be read - values are never guessed."""

    model_config = ConfigDict(extra="forbid")

    value: str | float | int | None = None
    confidence: Confidence = "low"
    status: FieldStatus = "extracted"
    evidence: str | None = None  # the text exactly as written on the document

    @model_validator(mode="after")
    def _consistency(self) -> "FieldValue":
        if self.value is None or (isinstance(self.value, str) and not self.value.strip()):
            self.value = None
            self.status = "unreadable" if self.status == "unreadable" else self.status
            self.confidence = "low"
        elif not (self.evidence and self.evidence.strip()):
            # a value without evidence from the page cannot be trusted
            self.confidence = "low"
            self.status = "needs_review"
        return self


def _check_keys(d: dict[str, FieldValue], allowed: list[str], what: str) -> dict[str, FieldValue]:
    unknown = set(d) - set(allowed)
    if unknown:
        raise ValueError(f"unknown {what} field(s): {sorted(unknown)}")
    return d


class ExtractedQuotation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fields: dict[str, FieldValue]
    items: list[dict[str, FieldValue]] = Field(default_factory=list)
    summary: str | None = None
    continued_from_previous: bool = False
    spans_to_next_page: bool = False

    @field_validator("fields", mode="before")
    @classmethod
    def _drop_bare_null_fields(cls, v):
        # A model may write `"discount": null` for a field that is not on the page; that is the same as leaving it out.
        return {k: x for k, x in v.items() if x is not None} if isinstance(v, dict) else v

    @field_validator("items", mode="before")
    @classmethod
    def _drop_bare_null_item_fields(cls, v):
        return [{k: x for k, x in it.items() if x is not None} if isinstance(it, dict) else it for it in v] if isinstance(v, list) else v

    @field_validator("fields")
    @classmethod
    def _fields(cls, v: dict[str, FieldValue]) -> dict[str, FieldValue]:
        return _check_keys(v, QUOTATION_FIELDS, "quotation")

    @field_validator("items")
    @classmethod
    def _items(cls, v: list[dict[str, FieldValue]]) -> list[dict[str, FieldValue]]:
        for it in v:
            _check_keys(it, ITEM_FIELDS, "item")
        return v


class ExtractionResult(BaseModel):
    """What Claude must return (via forced tool use). Zero quotations is valid (e.g. a cover page)."""

    model_config = ConfigDict(extra="forbid")

    page_contains_quotation: bool
    quotations: list[ExtractedQuotation] = Field(default_factory=list)
    notes: str | None = None


# ---------- responses to Spring Boot ----------
class InspectResult(BaseModel):
    kind: Literal["PDF", "IMAGE"]
    page_count: int


class PageAnalysis(BaseModel):
    page_number: int
    blank: bool
    rotation_applied: int = 0
    image_base64: str | None = None  # processed page image, JPEG (about 5-10x smaller than PNG)
    image_format: str = "jpeg"
    ocr_text: str = ""
    ocr_engine: str = "none"
    model: str | None = None
    warnings: list[str] = Field(default_factory=list)
    quotations: list[ExtractedQuotation] = Field(default_factory=list)


def _field_schema() -> dict:
    return {
        "type": "object",
        "properties": {
            "value": {"type": ["string", "number", "null"], "description": "Value exactly as read; null if not legible or absent."},
            "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
            "evidence": {"type": ["string", "null"], "description": "The text on the page this value was read from."},
        },
        "required": ["value", "confidence", "evidence"],
    }


def claude_tool_schema() -> dict:
    """JSON schema for Claude's forced tool call (kept in sync with the models above by tests)."""
    fs = _field_schema()
    obj = lambda keys: {"type": "object", "properties": {k: fs for k in keys}, "additionalProperties": False}  # noqa: E731
    return {
        "type": "object",
        "properties": {
            "page_contains_quotation": {"type": "boolean"},
            "quotations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "fields": obj(QUOTATION_FIELDS),
                        "items": {"type": "array", "items": obj(ITEM_FIELDS)},
                        "summary": {"type": ["string", "null"]},
                        "continued_from_previous": {"type": "boolean"},
                        "spans_to_next_page": {"type": "boolean"},
                    },
                    "required": ["fields", "items"],
                },
            },
            "notes": {"type": ["string", "null"]},
        },
        "required": ["page_contains_quotation", "quotations"],
    }
