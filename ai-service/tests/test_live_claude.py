"""Live Claude call. Skipped unless ANTHROPIC_API_KEY is set. Uses a synthetic, clearly fictional page."""
import os

import pytest

from app.core.config import Settings
from app.processors import image as ip
from app.services.claude import ClaudeExtractor
from tests.conftest import text_page

pytestmark = pytest.mark.skipif(not os.getenv("ANTHROPIC_API_KEY"), reason="ANTHROPIC_API_KEY not set")


def test_live_extraction_on_synthetic_page():
    s = Settings(anthropic_api_key=os.environ["ANTHROPIC_API_KEY"], claude_model=os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5"))
    page = text_page(["QUOTATION", "Supplier: Test Supplier Pvt Ltd", "Quotation No: TS/001", "Date: 2025-03-12",
                      "5 Ton Hydraulic Press  Qty 1  Rate 250000", "GST 18%   45000", "Grand Total 295000", "Warranty: 12 months"])
    r = ClaudeExtractor(s).extract(ip.to_jpeg_bytes(page), "", 1)
    assert r.page_contains_quotation and r.quotations
    assert r.quotations[0].fields["grand_total"].value in (295000, 295000.0, "295000")
