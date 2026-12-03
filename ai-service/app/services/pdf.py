"""PDF / image page loading. PyMuPDF is preferred; pypdfium2 is used where PyMuPDF cannot be loaded."""
from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image

Image.MAX_IMAGE_PIXELS = 200_000_000  # decompression-bomb guard


class DocumentError(ValueError):
    """The uploaded file is unreadable or not a supported document."""


@dataclass
class Inspect:
    kind: str  # PDF | IMAGE
    page_count: int


def _is_pdf(data: bytes) -> bool:
    return data[:5] == b"%PDF-"


def _load_backend():
    try:
        import pymupdf  # noqa: F401

        return "pymupdf"
    except Exception:  # ImportError, or OSError when native DLLs are blocked
        pass
    try:
        import pypdfium2  # noqa: F401

        return "pypdfium2"
    except Exception as e:  # pragma: no cover
        raise RuntimeError("No PDF renderer available (install pymupdf or pypdfium2)") from e


BACKEND = None


def backend() -> str:
    global BACKEND
    if BACKEND is None:
        BACKEND = _load_backend()
    return BACKEND


def inspect(data: bytes, max_pages: int) -> Inspect:
    if _is_pdf(data):
        n = _pdf_page_count(data)
        if n < 1:
            raise DocumentError("PDF has no pages")
        if n > max_pages:
            raise DocumentError(f"PDF has {n} pages; the limit is {max_pages}")
        return Inspect("PDF", n)
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.verify()
    except Exception as e:
        raise DocumentError("File is neither a readable PDF nor a supported image") from e
    return Inspect("IMAGE", 1)


def _pdf_page_count(data: bytes) -> int:
    try:
        if backend() == "pymupdf":
            import pymupdf

            with pymupdf.open(stream=data, filetype="pdf") as doc:
                if doc.needs_pass:
                    raise DocumentError("PDF is password protected")
                return doc.page_count
        import pypdfium2 as pdfium

        return len(pdfium.PdfDocument(data))
    except DocumentError:
        raise
    except Exception as e:
        raise DocumentError("PDF could not be read") from e


def render_page(data: bytes, page_number: int, dpi: int = 200) -> Image.Image:
    """Return page `page_number` (1-based) as an RGB image. Only the requested page is rendered, so huge PDFs stay cheap."""
    if not _is_pdf(data):
        if page_number != 1:
            raise DocumentError("An image has a single page")
        with Image.open(io.BytesIO(data)) as im:
            from PIL import ImageOps

            return ImageOps.exif_transpose(im).convert("RGB")  # honour phone camera orientation
    try:
        if backend() == "pymupdf":
            import pymupdf

            with pymupdf.open(stream=data, filetype="pdf") as doc:
                if not 1 <= page_number <= doc.page_count:
                    raise DocumentError(f"page {page_number} out of range 1..{doc.page_count}")
                pix = doc[page_number - 1].get_pixmap(dpi=dpi, alpha=False)
                return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(data)
        if not 1 <= page_number <= len(pdf):
            raise DocumentError(f"page {page_number} out of range 1..{len(pdf)}")
        return pdf[page_number - 1].render(scale=dpi / 72).to_pil().convert("RGB")
    except DocumentError:
        raise
    except Exception as e:
        raise DocumentError(f"could not render page {page_number}") from e
