import pytest
from PIL import Image

from app.processors import image as ip
from app.services import pdf
from tests.conftest import pdf_bytes, png_bytes, text_page


def test_blank_page_detected_and_text_page_is_not():
    assert ip.is_blank(ip.to_gray(Image.new("RGB", (800, 1000), "white")))
    assert not ip.is_blank(ip.to_gray(text_page()))


def test_skew_is_estimated_and_corrected():
    skewed = text_page(angle=6)
    est = ip.estimate_skew(ip.to_gray(skewed))
    assert abs(abs(est) - 6) < 2.0
    out = ip.enhance(skewed)
    assert not out.blank and abs(out.skew_deg) >= 3
    residual = ip.estimate_skew(ip.to_gray(out.image))
    assert abs(residual) < abs(est)


def test_enhance_marks_blank_page():
    assert ip.enhance(Image.new("RGB", (900, 1200), "white")).blank


def test_resize_keeps_aspect_and_never_upscales():
    assert ip.resize_max_edge(Image.new("RGB", (4000, 2000)), 2000).size == (2000, 1000)
    assert ip.resize_max_edge(Image.new("RGB", (500, 400)), 2000).size == (500, 400)


def test_multi_page_pdf_inspect_and_render_single_pages():
    data = pdf_bytes([text_page(), Image.new("RGB", (1240, 1754), "white"), text_page()])
    info = pdf.inspect(data, 100)
    assert (info.kind, info.page_count) == ("PDF", 3)
    p2 = pdf.render_page(data, 2, dpi=72)
    assert ip.is_blank(ip.to_gray(p2))  # page order preserved: page 2 is the blank one
    assert not ip.is_blank(ip.to_gray(pdf.render_page(data, 3, dpi=72)))


def test_image_is_a_single_page():
    data = png_bytes(text_page())
    assert pdf.inspect(data, 10).page_count == 1
    assert pdf.render_page(data, 1).size == (1240, 1754)
    with pytest.raises(pdf.DocumentError):
        pdf.render_page(data, 2)


def test_garbage_and_out_of_range_rejected():
    with pytest.raises(pdf.DocumentError):
        pdf.inspect(b"not a document at all", 10)
    data = pdf_bytes([text_page()])
    with pytest.raises(pdf.DocumentError):
        pdf.render_page(data, 5)
    with pytest.raises(pdf.DocumentError):
        pdf.inspect(pdf_bytes([text_page(), text_page(), text_page()]), 2)  # over the page limit
