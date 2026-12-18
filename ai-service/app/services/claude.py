"""Claude Vision extraction with forced tool use and strict Pydantic validation."""
from __future__ import annotations

import base64
import logging
from typing import Any, Protocol

from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.extraction import ExtractionResult, claude_tool_schema

log = logging.getLogger(__name__)

TOOL_NAME = "record_quotations"

SYSTEM_PROMPT = """You read scanned pages from a company's physical quotation notebooks and photos of quotations and bills.
Extract every quotation or bill on the page by calling the `record_quotations` tool.

ABSOLUTE RULES
1. Never invent, infer or "complete" information. If a value is not clearly legible or not present, return null for it.
2. For every non-null value, put the text exactly as it appears on the page in `evidence`.
3. Handwriting is uncertain: use confidence "low" or "medium" unless the writing is unmistakably clear. Use "high" only for clear printed text or unmistakable writing.
4. A page may contain several quotations, or only part of one. Return each separately. Set continued_from_previous=true when the page continues a quotation that began on an earlier page, and spans_to_next_page=true when it clearly continues on the next page.
5. Bills are kept too: a tax invoice, service invoice, proforma invoice, estimate or cash bill is extracted exactly like a
   quotation (it counts as page_contains_quotation=true). Set fields.document_type to "quotation", "invoice", "proforma" or
   "estimate", with the title printed on the page (for example "TAX INVOICE") as evidence; use "quotation" when no title is
   printed. For a bill, put the invoice/bill number in quotation_number and the invoice date in quotation_date.
   If the page has no quotation or bill (cover, blank notes, index, a letter), return page_contains_quotation=false and no quotations.
6. Dates must be ISO YYYY-MM-DD; if the day/month order is ambiguous, return null and say so in `evidence`.
7. Amounts are plain numbers in the document's currency, without symbols or thousands separators. Do not convert currencies.

DO NOT CONFUSE
- basic_amount (before tax) with grand_total (final payable). GST-exclusive with GST-inclusive figures.
- The quotation date with any upload/printing/received date.
- The supplier (who is selling) with the manufacturer or brand, or with the buyer the quotation or bill is addressed to.
- unit_rate (price per unit) with amount (line total).
Use item_type "machine" for machinery/equipment and "material" for consumables, chemicals, spares and stationery.
In `summary` write 1-3 plain sentences: what is quoted, by whom, the quoted price, key specifications and terms, and what is missing or unclear.
The OCR text (if provided) may contain mistakes. The image is authoritative."""


class MessagesClient(Protocol):
    def create(self, **kwargs: Any) -> Any: ...


class ExtractionError(RuntimeError):
    """Claude did not return a valid, schema-conforming result."""


class ClaudeExtractor:
    def __init__(self, settings: Settings, client: Any | None = None):
        self.settings = settings
        self._client = client

    @property
    def model(self) -> str:
        return self.settings.claude_model

    def _messages(self):
        if self._client is None:
            if not self.settings.anthropic_api_key:
                raise ExtractionError("ANTHROPIC_API_KEY is not configured on the AI service")
            import anthropic

            self._client = anthropic.Anthropic(
                api_key=self.settings.anthropic_api_key, timeout=self.settings.claude_timeout_s, max_retries=1
            )
        return self._client.messages

    def extract(self, image_jpeg: bytes, ocr_text: str, page_number: int, total_pages: int | None = None) -> ExtractionResult:
        user_text = (
            f"This is page {page_number}" + (f" of {total_pages}" if total_pages else "") + " of a scanned document.\n"
            + (f"OCR text (may be wrong):\n---\n{ocr_text[:3000]}\n---\n" if ocr_text else "No OCR text is available; read the image.\n")
            + "Call record_quotations."
        )
        content = [
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(image_jpeg).decode()}},
            {"type": "text", "text": user_text},
        ]
        last_error = "unknown"
        for attempt in (1, 2):  # one corrective retry on malformed output
            msgs = [{"role": "user", "content": content}]
            if attempt == 2:
                msgs[0]["content"] = content + [{"type": "text", "text": f"Your previous output was invalid ({last_error}). Return a valid tool call."}]
            resp = self._messages().create(
                model=self.settings.claude_model,
                max_tokens=self.settings.claude_max_tokens,
                system=SYSTEM_PROMPT,
                tools=[{"name": TOOL_NAME, "description": "Record the quotations found on this page.", "input_schema": claude_tool_schema()}],
                tool_choice={"type": "tool", "name": TOOL_NAME},
                messages=msgs,
            )
            u = getattr(resp, "usage", None)
            if u is not None:
                log.info("Claude usage page=%s attempt=%s input_tokens=%s output_tokens=%s", page_number, attempt,
                         getattr(u, "input_tokens", "?"), getattr(u, "output_tokens", "?"))
            block = next((b for b in resp.content if getattr(b, "type", None) == "tool_use" and b.name == TOOL_NAME), None)
            if block is None:
                last_error = "no tool call returned"
                continue
            try:
                return ExtractionResult.model_validate(block.input)
            except ValidationError as e:
                last_error = "; ".join(f"{'.'.join(map(str, err['loc']))}: {err['msg']}" for err in e.errors()[:5])
                log.warning("Claude output failed validation (attempt %s): %s", attempt, last_error)
        raise ExtractionError(f"Claude returned malformed output twice: {last_error}")
