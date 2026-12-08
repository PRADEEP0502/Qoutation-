"""Gemini Vision extraction (Google AI Studio / Generative Language API) with the same safety rules as the Claude path.

The model is asked for JSON only; the reply is validated by the same Pydantic models, so an invalid or invented-looking
result is rejected, never silently stored.
"""
from __future__ import annotations

import base64
import json
import logging
import threading
import time
from typing import Any

import httpx
from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.extraction import ExtractionResult, claude_tool_schema
from app.services.claude import SYSTEM_PROMPT, ExtractionError

log = logging.getLogger(__name__)

ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
# Statuses that mean "this model cannot take the request right now"; none of them is billed, so another model is tried.
FALL_OVER = {503, 429, 404}


class GeminiExtractor:
    def __init__(self, settings: Settings, client: Any | None = None):
        self.settings = settings
        self._client = client
        self._used = threading.local()  # which model answered, per request thread

    @property
    def models(self) -> list[str]:
        chain = [self.settings.gemini_model] + [m.strip() for m in self.settings.gemini_fallback_models.split(",")]
        return list(dict.fromkeys(m for m in chain if m))

    @property
    def model(self) -> str:
        """The model that answered the last request on this thread (the main model before any request)."""
        return getattr(self._used, "model", None) or self.settings.gemini_model

    def _post(self, body: dict) -> dict:
        if not self.settings.gemini_api_key:
            raise ExtractionError("GEMINI_API_KEY is not configured on the AI service")
        client = self._client or httpx.Client(timeout=self.settings.claude_timeout_s)
        failures = []
        for model in self.models:
            for wait in (3, None):  # a 503 "high demand" often clears in seconds: one quick retry, then the next model
                try:
                    r = client.post(ENDPOINT.format(model=model), json=body,
                                    headers={"x-goog-api-key": self.settings.gemini_api_key})
                except httpx.HTTPError as e:  # never include the request (it carries the key header) in the message
                    raise ExtractionError(f"Gemini request failed: {type(e).__name__}") from None
                if r.status_code != 503 or wait is None:
                    break
                time.sleep(wait)
            if r.status_code == 200:
                if model != self.settings.gemini_model:
                    log.info("Gemini fallback: %s answered (%s)", model, "; ".join(failures))
                self._used.model = model
                return r.json()
            detail = ""
            try:
                detail = r.json().get("error", {}).get("message", "")[:300]
            except Exception:  # noqa: BLE001
                pass
            if r.status_code not in FALL_OVER:
                raise ExtractionError(f"Gemini returned HTTP {r.status_code}: {detail}")
            failures.append(f"{model} HTTP {r.status_code}")
            log.warning("Gemini %s returned HTTP %s, trying the next model", model, r.status_code)
        raise ExtractionError(f"Gemini returned HTTP {r.status_code}: every model was unavailable "
                              f"({', '.join(failures)}). Retry in a few minutes. Last: {detail}")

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
