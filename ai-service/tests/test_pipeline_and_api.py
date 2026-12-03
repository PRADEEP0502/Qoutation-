import base64

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api.routes import get_pipeline
from app.core.config import Settings, get_settings
from app.main import app
from app.services.claude import ClaudeExtractor, ExtractionError
from app.services.pipeline import PagePipeline
from tests.conftest import GOOD_TWO, StubClient, pdf_bytes, png_bytes, text_page


def pipeline(settings, outputs):
    client = StubClient(outputs)
    return PagePipeline(settings, ClaudeExtractor(settings, client)), client


def test_multi_quotation_page_returns_all_quotations_and_processed_image(settings):
    p, _ = pipeline(settings, [GOOD_TWO])
    r = p.analyze_page(pdf_bytes([text_page()]), 1)
    assert not r.blank and len(r.quotations) == 2 and r.model == settings.claude_model
    raw = base64.b64decode(r.image_base64)
    assert raw[:3] == b"\xff\xd8\xff" and r.image_format == "jpeg"  # JPEG, not PNG
    assert len(raw) < 400_000  # a full A4 page stays small


def test_blank_page_is_not_sent_to_claude(settings):
    p, client = pipeline(settings, [])
    r = p.analyze_page(pdf_bytes([Image.new("RGB", (1000, 1400), "white")]), 1)
    assert r.blank and r.quotations == [] and client.messages.calls == []


def test_page_without_quotation_returns_none(settings):
    p, _ = pipeline(settings, [{"page_contains_quotation": False, "quotations": []}])
    assert p.analyze_page(png_bytes(text_page()), 1).quotations == []


# ---------------- HTTP API ----------------
@pytest.fixture
def client(settings):
    app.dependency_overrides[get_settings] = lambda: settings
    yield TestClient(app)
    app.dependency_overrides.clear()


H = {"X-Internal-Token": "secret-token"}


def test_health_is_open_but_processing_requires_internal_token(client):
    assert client.get("/health").status_code == 200
    files = {"file": ("a.png", png_bytes(text_page()), "image/png")}
    assert client.post("/v1/inspect", files=files).status_code == 401
    assert client.post("/v1/inspect", files=files, headers={"X-Internal-Token": "wrong"}).status_code == 401


def test_unconfigured_token_refuses_everything(client):
    app.dependency_overrides[get_settings] = lambda: Settings(internal_token="")
    files = {"file": ("a.png", png_bytes(text_page()), "image/png")}
    assert client.post("/v1/inspect", files=files, headers=H).status_code == 503


def test_inspect_and_analyze_page(client, settings):
    data = pdf_bytes([text_page(), text_page()])
    r = client.post("/v1/inspect", files={"file": ("n.pdf", data, "application/pdf")}, headers=H)
    assert r.json() == {"kind": "PDF", "page_count": 2}

    p, _ = pipeline(settings, [GOOD_TWO])
    app.dependency_overrides[get_pipeline] = lambda: p
    r = client.post("/v1/analyze/page", files={"file": ("n.pdf", data, "application/pdf")}, data={"page_number": "2"}, headers=H)
    body = r.json()
    assert r.status_code == 200 and body["page_number"] == 2 and len(body["quotations"]) == 2
    assert body["quotations"][0]["fields"]["quotation_date"]["value"] is None  # contract with Spring Boot (snake_case)


def test_garbage_is_422_and_claude_failure_is_502(client):
    r = client.post("/v1/inspect", files={"file": ("x.pdf", b"garbage", "application/pdf")}, headers=H)
    assert r.status_code == 422

    class Boom:
        def inspect(self, d):
            return type("I", (), {"kind": "IMAGE", "page_count": 1})()

        def analyze_page(self, d, n):
            raise ExtractionError("Claude returned malformed output twice")

    app.dependency_overrides[get_pipeline] = lambda: Boom()
    r = client.post("/v1/analyze/page", files={"file": ("a.png", png_bytes(text_page()), "image/png")}, data={"page_number": "1"}, headers=H)
    assert r.status_code == 502
