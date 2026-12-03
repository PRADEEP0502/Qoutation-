"""Gemini Vision extraction (Google AI Studio / Generative Language API) with the same safety rules as the Claude path.

The model is asked for JSON only; the reply is validated by the same Pydantic models, so an invalid or invented-looking
result is rejected, never silently stored.
"""
from __future__ import annotations

import base64
import json
import logging
import time
from typing import Any

import httpx
from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.extraction import ExtractionResult, claude_tool_schema
from app.services.claude import SYSTEM_PROMPT, ExtractionError

log = logging.getLogger(__name__)

ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiExtractor:
    def __init__(self, settings: Settings, client: Any | None = None):
        self.settings = settings
        self._client = client

    @property
    def model(self) -> str:
        return self.settings.gemini_model

    def _post(self, body: dict) -> dict:
        if not self.settings.gemini_api_key:
            raise ExtractionError("GEMINI_API_KEY is not configured on the AI service")
        client = self._client or httpx.Client(timeout=self.settings.claude_timeout_s)
        for wait in (2, 6, None):  # 503 "high demand" is transient and not billed, so it alone is retried (twice)
            try:
                r = client.post(ENDPOINT.format(model=self.settings.gemini_model), json=body,
                                headers={"x-goog-api-key": self.settings.gemini_api_key})
            except httpx.HTTPError as e:  # never include the request (it carries the key header) in the message
                raise ExtractionError(f"Gemini request failed: {type(e).__name__}") from None
            if r.status_code != 503 or wait is None:
                break
            time.sleep(wait)
        if r.status_code != 200:
            detail = ""
            try:
                detail = r.json().get("error", {}).get("message", "")[:300]
            except Exception:  # noqa: BLE001
                pass
            raise ExtractionError(f"Gemini returned HTTP {r.status_code}: {detail}")
        return r.json()

    def extract(self, image_jpeg: bytes, ocr_text: str, page_number: int, total_pages: int | None = None) -> ExtractionResult:
        schema = json.dumps(claude_tool_schema(), separators=(",", ":"))
        system = SYSTEM_PROMPT.replace("by calling the `record_quotations` tool", "as a JSON object") + (
            "\n\nReturn ONLY one JSON object (no markdown) that conforms to this JSON schema. Use null for unknown values:\n" + schema
        )
        user_text = (
            f"This is page {page_number}" + (f" of {total_pages}" if total_pages else "") + " of a scanned document.\n"
            + (f"OCR text (may be wrong):\n---\n{ocr_text[:3000]}\n---\n" if ocr_text else "No OCR text is available; read the image.\n")
            + "Return the JSON object."
        )
        last_error = "unknown"
        for attempt in (1, 2):  # one corrective retry on malformed output
            parts = [{"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(image_jpeg).decode()}}, {"text": user_text}]
            if attempt == 2:
                parts.append({"text": f"Your previous output was invalid ({last_error}). Return a valid JSON object."})
            data = self._post({
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"temperature": 0, "responseMimeType": "application/json",
                                     "maxOutputTokens": self.settings.claude_max_tokens},
            })
            u = data.get("usageMetadata") or {}
            log.info("Gemini usage page=%s attempt=%s input_tokens=%s output_tokens=%s", page_number, attempt,
                     u.get("promptTokenCount", "?"), u.get("candidatesTokenCount", "?"))
            cands = data.get("candidates") or []
            text = "".join(p.get("text", "") for p in (cands[0].get("content", {}).get("parts", []) if cands else []))
            if not text.strip():
                last_error = "empty response" + (f" (blocked: {data['promptFeedback'].get('blockReason')})" if data.get("promptFeedback") else "")
                continue
            try:
                return ExtractionResult.model_validate(json.loads(text))
            except (json.JSONDecodeError, ValidationError) as e:
                last_error = (str(e).splitlines()[0] if isinstance(e, json.JSONDecodeError)
                              else "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()[:5]))
                log.warning("Gemini output failed validation (attempt %s): %s", attempt, last_error)
        raise ExtractionError(f"Gemini returned malformed output twice: {last_error}")
