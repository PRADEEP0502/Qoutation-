import json

import pytest

from app.core.config import Settings
from app.services.claude import ExtractionError
from app.services.gemini import GeminiExtractor
from tests.conftest import GOOD_ONE


class Resp:
    def __init__(self, status, body):
        self.status_code, self._b = status, body

    def json(self):
        return self._b


def ok(payload):
    return Resp(200, {"candidates": [{"content": {"parts": [{"text": payload if isinstance(payload, str) else json.dumps(payload)}]}}],
                      "usageMetadata": {"promptTokenCount": 900, "candidatesTokenCount": 120}})


class StubHttp:
    """TEST DOUBLE for httpx.Client."""
    def __init__(self, *responses):
        self.responses, self.calls = list(responses), []

    def post(self, url, json=None, headers=None):
        self.calls.append((url, json, headers))
        return self.responses.pop(0)


@pytest.fixture
def gs():
    return Settings(_env_file=None, internal_token="t", gemini_api_key="k-test", ai_provider="gemini", ocr_engine="none")


def test_sends_image_asks_for_json_and_validates(gs):
    http = StubHttp(ok(GOOD_ONE))
    r = GeminiExtractor(gs, http).extract(b"\xff\xd8jpeg", "ocr here", 2, 5)
    assert r.quotations[0].fields["supplier_name"].value == "ABC Engineering"
    url, body, headers = http.calls[0]
    assert "gemini-3.8-flash:generateContent" in url and headers == {"x-goog-api-key": "k-test"}
    assert "k-test" not in url  # key travels in a header, never the URL
    assert body["generationConfig"]["responseMimeType"] == "application/json" and body["generationConfig"]["temperature"] == 0
    assert "inline_data" in body["contents"][0]["parts"][0] and "never invent" in body["systemInstruction"]["parts"][0]["text"].lower()


def test_unreadable_value_is_not_filled_in(gs):
    r = GeminiExtractor(gs, StubHttp(ok(GOOD_ONE))).extract(b"x", "", 1)
    assert r.quotations[0].fields["quotation_date"].value is None


def test_malformed_output_gets_one_corrective_retry_then_fails(gs):
    http = StubHttp(ok("not json"), ok(GOOD_ONE))
    assert GeminiExtractor(gs, http).extract(b"x", "", 1).page_contains_quotation
    assert len(http.calls) == 2
    with pytest.raises(ExtractionError, match="malformed output twice"):
        GeminiExtractor(gs, StubHttp(ok("nope"), ok("{}"))).extract(b"x", "", 1)


def test_invented_fields_are_rejected(gs):
    bad = {"page_contains_quotation": True, "quotations": [{"fields": {"made_up": {"value": "x"}}, "items": []}]}
    with pytest.raises(ExtractionError):
        GeminiExtractor(gs, StubHttp(ok(bad), ok(bad))).extract(b"x", "", 1)


def test_http_errors_and_missing_key_do_not_leak_or_retry(gs):
    http = StubHttp(Resp(400, {"error": {"message": "bad request"}}))
    with pytest.raises(ExtractionError, match="400.*bad request"):
        GeminiExtractor(gs, http).extract(b"x", "", 1)
    assert len(http.calls) == 1  # no retry and no other model on a real error
    with pytest.raises(ExtractionError, match="GEMINI_API_KEY"):
        GeminiExtractor(Settings(_env_file=None, internal_token="t", ocr_engine="none"), StubHttp()).extract(b"x", "", 1)


def test_503_is_retried_but_other_errors_are_not(gs, monkeypatch):
    monkeypatch.setattr("app.services.gemini.time.sleep", lambda s: None)
    http = StubHttp(Resp(503, {"error": {"message": "high demand"}}), ok(GOOD_ONE))
    assert GeminiExtractor(gs, http).extract(b"x", "", 1).page_contains_quotation and len(http.calls) == 2
    one = Settings(_env_file=None, internal_token="t", gemini_api_key="k-test", ocr_engine="none", gemini_fallback_models="")
    http = StubHttp(*[Resp(503, {"error": {"message": "busy"}})] * 2)
    with pytest.raises(ExtractionError, match="503.*every model"):
        GeminiExtractor(one, http).extract(b"x", "", 1)
    assert len(http.calls) == 2


def test_busy_quota_or_retired_model_falls_over_to_the_next(gs, monkeypatch):
    monkeypatch.setattr("app.services.gemini.time.sleep", lambda s: None)
    busy = Resp(503, {"error": {"message": "high demand"}})
    http = StubHttp(busy, busy, Resp(429, {"error": {"message": "quota"}}), Resp(404, {"error": {"message": "gone"}}), ok(GOOD_ONE))
    ex = GeminiExtractor(gs, http)
    assert ex.extract(b"x", "", 1).page_contains_quotation
    assert [c[0].split("/models/")[1].split(":")[0] for c in http.calls] == [
        "gemini-3.8-flash", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-flash-lite-latest"]
    assert ex.model == "gemini-flash-lite-latest"  # the stored analysis names the model that actually read the page
    http = StubHttp(*[busy] * 8)
    with pytest.raises(ExtractionError, match="every model was unavailable"):
        GeminiExtractor(gs, http).extract(b"x", "", 1)


def test_bare_null_fields_mean_not_on_the_page(gs):
    page = json.loads(json.dumps(GOOD_ONE))
    page["quotations"][0]["fields"]["discount"] = None
    http = StubHttp(ok(page))
    r = GeminiExtractor(gs, http).extract(b"x", "", 1)
    assert "discount" not in r.quotations[0].fields and len(http.calls) == 1  # accepted first time, no second paid call
