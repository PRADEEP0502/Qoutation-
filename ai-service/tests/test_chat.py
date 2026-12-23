from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import app
from app.services.chat import TOOLS, chat_turn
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
