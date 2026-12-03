import pytest
from pydantic import ValidationError

from app.schemas.extraction import ITEM_FIELDS, QUOTATION_FIELDS, ExtractionResult, FieldValue, claude_tool_schema
from app.services.claude import ClaudeExtractor, ExtractionError
from tests.conftest import GOOD_ONE, GOOD_TWO, StubClient


def test_null_value_stays_null_and_low_confidence():
    f = FieldValue(value="  ", confidence="high")
    assert f.value is None and f.confidence == "low"


def test_value_without_evidence_needs_review():
    f = FieldValue(value="ABC", confidence="high", evidence=None)
    assert f.confidence == "low" and f.status == "needs_review"


def test_unknown_or_malformed_fields_are_rejected():
    bad = {"page_contains_quotation": True, "quotations": [{"fields": {"made_up_field": {"value": "x"}}, "items": []}]}
    with pytest.raises(ValidationError):
        ExtractionResult.model_validate(bad)
    with pytest.raises(ValidationError):
        ExtractionResult.model_validate({"quotations": []})  # required key missing
    with pytest.raises(ValidationError):
        ExtractionResult.model_validate({"page_contains_quotation": True, "quotations": [{"fields": {}, "items": [{"bogus": {"value": 1}}]}]})


def test_tool_schema_matches_models():
    s = claude_tool_schema()
    q = s["properties"]["quotations"]["items"]["properties"]
    assert set(q["fields"]["properties"]) == set(QUOTATION_FIELDS)
    assert set(q["items"]["items"]["properties"]) == set(ITEM_FIELDS)


def test_extract_sends_image_forces_tool_and_returns_validated_result(settings):
    client = StubClient([GOOD_TWO])
    ex = ClaudeExtractor(settings, client)
    r = ex.extract(b"\xff\xd8jpeg", "some ocr", 3, 10)
    assert len(r.quotations) == 2  # several quotations on one page
    call = client.messages.calls[0]
    assert call["tool_choice"] == {"type": "tool", "name": "record_quotations"}
    kinds = [b["type"] for b in call["messages"][0]["content"]]
    assert kinds[0] == "image" and "never invent" in call["system"].lower()
    assert "some ocr" in call["messages"][0]["content"][1]["text"]


def test_unreadable_value_is_not_filled_in(settings):
    r = ClaudeExtractor(settings, StubClient([GOOD_ONE])).extract(b"x", "", 1)
    assert r.quotations[0].fields["quotation_date"].value is None


def test_malformed_output_retried_once_then_ok(settings):
    client = StubClient([{"quotations": "oops"}, GOOD_ONE])
    assert ClaudeExtractor(settings, client).extract(b"x", "", 1).page_contains_quotation
    assert len(client.messages.calls) == 2


def test_malformed_twice_or_no_tool_call_fails_loudly(settings):
    with pytest.raises(ExtractionError):
        ClaudeExtractor(settings, StubClient([{"x": 1}, {"y": 2}])).extract(b"x", "", 1)
    with pytest.raises(ExtractionError):
        ClaudeExtractor(settings, StubClient([None, None])).extract(b"x", "", 1)


def test_missing_api_key_is_an_error_not_a_fake_result(settings):
    with pytest.raises(ExtractionError, match="ANTHROPIC_API_KEY"):
        ClaudeExtractor(settings).extract(b"x", "", 1)
