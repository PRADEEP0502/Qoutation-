"""Page pipeline: render -> enhance -> OCR -> Claude -> validated PageAnalysis. Spring Boot stores the results."""
from __future__ import annotations

import base64

from app.core.config import Settings
from app.processors import image as imgproc
from app.schemas.extraction import PageAnalysis
from app.services import ocr as ocrmod
from app.services import pdf
from typing import Any


class PagePipeline:
    def __init__(self, settings: Settings, extractor: Any):
        self.settings, self.extractor = settings, extractor

    def inspect(self, data: bytes) -> pdf.Inspect:
        return pdf.inspect(data, self.settings.max_pdf_pages)

    def analyze_page(self, data: bytes, page_number: int) -> PageAnalysis:
        warnings: list[str] = []
        info = pdf.inspect(data, self.settings.max_pdf_pages)
        raw = pdf.render_page(data, page_number, self.settings.render_dpi)

        osd = ocrmod.osd_rotation if self.settings.ocr_engine == "tesseract" and ocrmod.tesseract_available() else None
        proc = imgproc.enhance(raw, deskew=True, ocr_osd=osd)
        img_b64 = base64.b64encode(imgproc.to_jpeg_bytes(proc.image, self.settings.stored_image_quality)).decode()

        if proc.blank:
            return PageAnalysis(page_number=page_number, blank=True, rotation_applied=proc.rotation, image_base64=img_b64,
                                warnings=["page detected as blank; not sent to AI"])
        if abs(proc.skew_deg) >= 0.3:
            warnings.append(f"deskewed by {proc.skew_deg:.1f} degrees")

        ocr = ocrmod.run_ocr(proc.image, self.settings.ocr_engine)
        if ocr.warning:
            warnings.append(ocr.warning)

        small = imgproc.resize_max_edge(proc.image, self.settings.claude_image_max_edge)
        result = self.extractor.extract(imgproc.to_jpeg_bytes(small), ocr.text, page_number, info.page_count)
        if result.notes:
            warnings.append(result.notes)

        return PageAnalysis(
            page_number=page_number, blank=False, rotation_applied=proc.rotation, image_base64=img_b64,
            ocr_text=ocr.text, ocr_engine=ocr.engine, model=self.extractor.model, warnings=warnings,
            quotations=result.quotations if result.page_contains_quotation else [],
        )
