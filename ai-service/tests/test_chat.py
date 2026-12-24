import time

import pytest

from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import app
from app.services import chat
from app.services.chat import TOOLS, chat_turn
from app.services.claude import ExtractionError
from tests.test_gemini import Resp, StubHttp


def settings():
    return Settings(_env_file=None, internal_token="t", gemini_api_key="k-test", ai_provider="gemini", ocr_engine="none")


def test_sends_prompt_tools_and_history_and_returns_parts_unchanged():
    call = {"functionCall": {"name": "find_item_rates", "args": {"item": "cpvc pipe"}}, "thoughtSignature": "sig"}
    http = StubHttp(Resp(200, {"candidates": [{"content": {"role": "model", "parts": [call]}}]}))
    contents = [{"role": "user", "parts": [{"text": "cpvc pipe lowest rate yaar?"}]}]
    out = chat_turn(settings(), contents, "2026-12-23", http)
    assert out["parts"] == [call]  # signature kept for the next turn
    _, body, headers = http.calls[0]
    assert body["contents"] == contents and body["tools"] == TOOLS
    assert "TODAY is 2026-12-23" in body["systemInstruction"]["parts"][0]["text"]
    assert headers == {"x-goog-api-key": "k-test"}
    names = {f["name"] for f in TOOLS[0]["functionDeclarations"]}
    assert names == {"find_item_rates", "find_quotations", "supplier_overview"}


def test_empty_or_blocked_reply_becomes_a_polite_message():
    http = StubHttp(Resp(200, {"candidates": [{"finishReason": "SAFETY"}]}))
    out = chat_turn(settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)
    assert "could not answer" in out["parts"][0]["text"] and "SAFETY" in out["parts"][0]["text"]


def test_endpoint_requires_the_internal_token_and_a_valid_body():
    app.dependency_overrides[get_settings] = settings
    try:
        c = TestClient(app)
        body = {"contents": [{"role": "user", "parts": [{"text": "hi"}]}], "today": "2026-12-23"}
        assert c.post("/v1/chat/turn", json=body).status_code == 401
        assert c.post("/v1/chat/turn", json={**body, "today": "23/12/2026"}, headers={"X-Internal-Token": "t"}).status_code == 422
        assert c.post("/v1/chat/turn", json={**body, "contents": []}, headers={"X-Internal-Token": "t"}).status_code == 422
    finally:
        app.dependency_overrides.clear()


class ModelStub:
    """TEST DOUBLE for httpx.Client: each model answers with its own status after its own delay."""
    def __init__(self, plan):
        self.plan, self.calls = plan, []

    def post(self, url, json=None, headers=None):
        model = url.split("/models/")[1].split(":")[0]
        self.calls.append(model)
        status, delay = self.plan[model].pop(0) if isinstance(self.plan[model], list) else self.plan[model]
        time.sleep(delay)
        text = {"candidates": [{"content": {"parts": [{"text": f"from {model}"}]}}]}
        return Resp(status, text if status == 200 else {"error": {"message": "busy"}})


def race_settings():
    return Settings(_env_file=None, internal_token="t", gemini_api_key="k-test", gemini_model="main-lite",
                    chat_fallback_models="other-lite", ocr_engine="none")


def test_a_slow_main_model_is_raced_and_the_first_answer_wins(monkeypatch):
    monkeypatch.setattr(chat, "HEDGE_AFTER_S", 0.2)
    http = ModelStub({"main-lite": (200, 3.0), "other-lite": (200, 0.1)})
    t = time.monotonic()
    out = chat_turn(race_settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)
    assert out == {"parts": [{"text": "from other-lite"}], "model": "other-lite"}
    assert time.monotonic() - t < 1.5  # did not wait for the slow model
    assert http.calls == ["main-lite", "other-lite"]


def test_a_fast_main_model_is_asked_alone(monkeypatch):
    monkeypatch.setattr(chat, "HEDGE_AFTER_S", 0.5)
    http = ModelStub({"main-lite": (200, 0.05), "other-lite": (200, 0.05)})
    out = chat_turn(race_settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)
    assert out["model"] == "main-lite" and http.calls == ["main-lite"]


def test_a_busy_model_moves_on_at_once_and_the_main_model_gets_one_more_try(monkeypatch):
    monkeypatch.setattr(chat, "HEDGE_AFTER_S", 5.0)
    http = ModelStub({"main-lite": [(503, 0.0), (200, 0.0)], "other-lite": (429, 0.0)})
    t = time.monotonic()
    out = chat_turn(race_settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)
    assert out["model"] == "main-lite" and http.calls == ["main-lite", "other-lite", "main-lite"]
    assert time.monotonic() - t < 1.0  # no sleeping between tries


def test_every_model_failing_gives_a_clear_error(monkeypatch):
    http = ModelStub({"main-lite": (503, 0.0), "other-lite": (429, 0.0)})
    with pytest.raises(ExtractionError, match="busy right now"):
        chat_turn(race_settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)


def test_a_bad_request_is_not_retried_on_other_models():
    http = ModelStub({"main-lite": (400, 0.0), "other-lite": (200, 0.0)})
    with pytest.raises(ExtractionError, match="HTTP 400"):
        chat_turn(race_settings(), [{"role": "user", "parts": [{"text": "x"}]}], "2026-12-23", http)
    assert http.calls == ["main-lite"]
