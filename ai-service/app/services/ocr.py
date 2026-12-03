"""OCR (Tesseract). OCR text is only a hint for Claude; handwriting recognition is treated as uncertain."""
from __future__ import annotations

import logging
import re
import shutil

from PIL import Image

log = logging.getLogger(__name__)


class OcrResult:
    def __init__(self, text: str, engine: str, warning: str | None = None):
        self.text, self.engine, self.warning = text, engine, warning


def tesseract_available() -> bool:
    if shutil.which("tesseract"):
        return True
    try:
        import pytesseract

        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def run_ocr(img: Image.Image, engine: str) -> OcrResult:
    if engine == "none":
        return OcrResult("", "none")
    if engine != "tesseract":
        return OcrResult("", "none", f"unknown OCR engine '{engine}'")
    if not tesseract_available():
        return OcrResult("", "none", "Tesseract is not installed; Claude vision read the page without OCR hints")
    import pytesseract

    try:
        text = pytesseract.image_to_string(img, lang="eng", config="--psm 6")
        return OcrResult(text.strip(), "tesseract")
    except Exception as e:  # keep the pipeline alive; Claude still sees the image
        log.warning("OCR failed: %s", e)
        return OcrResult("", "none", f"OCR failed: {e}")


def osd_rotation(img: Image.Image) -> int:
    """Degrees to rotate the page clockwise to make it upright (0/90/180/270)."""
    import pytesseract

    out = pytesseract.image_to_osd(img)
    m = re.search(r"Rotate: (\d+)", out)
    return int(m.group(1)) if m else 0
