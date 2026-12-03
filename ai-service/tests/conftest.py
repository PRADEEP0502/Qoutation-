import io
from types import SimpleNamespace

import pytest
from PIL import Image, ImageDraw, ImageFont

from app.core.config import Settings


def text_page(lines=None, size=(1240, 1754), angle=0.0) -> Image.Image:
    """Synthetic scan-like page generated in code (test fixture, not production data)."""
    img = Image.new("RGB", size, "white")
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 34)
    except OSError:
        font = ImageFont.load_default()
    for i, line in enumerate(lines or [f"Line {i}: Hydraulic press 5 Ton price 250000" for i in range(25)]):
        d.text((120, 140 + i * 56), line, fill="black", font=font)
    return img.rotate(angle, expand=False, fillcolor="white") if angle else img


def png_bytes(img: Image.Image) -> bytes:
    b = io.BytesIO()
    img.save(b, "PNG")
    return b.getvalue()


def pdf_bytes(pages: list[Image.Image]) -> bytes:
    b = io.BytesIO()
    pages[0].save(b, "PDF", save_all=True, append_images=pages[1:], resolution=100)
    return b.getvalue()


def fv(value, conf="high", evidence="as written"):
    return {"value": value, "confidence": conf, "evidence": evidence if value is not None else None}


class StubMessages:
    """TEST DOUBLE for anthropic.Anthropic().messages. Records calls and replays scripted outputs."""

    def __init__(self, outputs):
        self.outputs, self.calls = list(outputs), []

    def create(self, **kw):
        self.calls.append(kw)
        out = self.outputs.pop(0)
        if out is None:
            return SimpleNamespace(content=[SimpleNamespace(type="text", text="sorry")])
        return SimpleNamespace(content=[SimpleNamespace(type="tool_use", name="record_quotations", input=out)])


class StubClient:
    def __init__(self, outputs):
        self.messages = StubMessages(outputs)


@pytest.fixture
def settings():
    return Settings(internal_token="secret-token", anthropic_api_key="", ocr_engine="none", render_dpi=100)


GOOD_ONE = {
    "page_contains_quotation": True,
    "quotations": [{
        "fields": {"supplier_name": fv("ABC Engineering"), "grand_total": fv(295000), "quotation_date": fv(None)},
        "items": [{"item_name": fv("5T Hydraulic Press"), "capacity": fv("5 Ton")}],
        "summary": "ABC quoted a 5 ton press.",
    }],
}
GOOD_TWO = {
    "page_contains_quotation": True,
    "quotations": [GOOD_ONE["quotations"][0], {
        "fields": {"supplier_name": fv("XYZ Traders", "low", "XYZ Trad..")},
        "items": [{"item_name": fv("Chemical Mixer", "low", "mixer")}],
    }],
}
