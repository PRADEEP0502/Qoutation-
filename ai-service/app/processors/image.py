"""Image enhancement with OpenCV: blank detection, rotation / deskew, denoise, contrast."""
from __future__ import annotations

import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image


@dataclass
class Processed:
    image: Image.Image
    blank: bool
    rotation: int  # degrees applied (multiple of 90) + fine deskew is reported via skew_deg
    skew_deg: float


def to_gray(img: Image.Image) -> np.ndarray:
    return cv2.cvtColor(np.array(img.convert("RGB")), cv2.COLOR_RGB2GRAY)


def is_blank(gray: np.ndarray, ink_threshold: float = 0.002) -> bool:
    """A page is blank when almost no pixel is meaningfully darker than the paper."""
    g = cv2.GaussianBlur(gray, (5, 5), 0)
    paper = np.percentile(g, 90)
    ink = (g < paper - 40).mean()
    return bool(ink < ink_threshold)


def estimate_skew(gray: np.ndarray) -> float:
    """Skew in degrees (-15..15) from the minimum-area rectangle around ink pixels."""
    small = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA) if max(gray.shape) > 1600 else gray
    _, bw = cv2.threshold(cv2.GaussianBlur(small, (5, 5), 0), 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    pts = cv2.findNonZero(bw)
    if pts is None or len(pts) < 200:
        return 0.0
    angle = cv2.minAreaRect(pts)[-1]
    if angle > 45:
        angle -= 90
    elif angle < -45:
        angle += 90
    return float(angle) if abs(angle) <= 15 else 0.0


def rotate(img: np.ndarray, angle: float) -> np.ndarray:
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def detect_orientation(img: Image.Image, ocr_osd=None) -> int:
    """Quarter-turn correction in degrees (0/90/180/270). Needs an OSD-capable OCR; returns 0 when unavailable."""
    if ocr_osd is None:
        return 0
    try:
        return int(ocr_osd(img)) % 360
    except Exception:
        return 0


def enhance(img: Image.Image, deskew: bool = True, ocr_osd=None) -> Processed:
    """Rotation correction, deskew, denoise, contrast (CLAHE). Original colours are preserved for Claude."""
    quarter = detect_orientation(img, ocr_osd)
    if quarter:
        img = img.rotate(-quarter, expand=True)
    rgb = np.array(img.convert("RGB"))
    gray = to_gray(img)
    if is_blank(gray):
        return Processed(Image.fromarray(rgb), True, quarter, 0.0)

    skew = estimate_skew(gray) if deskew else 0.0
    if abs(skew) >= 0.3:
        rgb = rotate(rgb, skew)

    den = cv2.fastNlMeansDenoisingColored(rgb, None, 3, 3, 7, 21) if max(rgb.shape) <= 3000 else rgb
    lab = cv2.cvtColor(den, cv2.COLOR_RGB2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(l)
    out = cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB)
    return Processed(Image.fromarray(out), False, quarter, skew)


def resize_max_edge(img: Image.Image, max_edge: int) -> Image.Image:
    w, h = img.size
    s = max_edge / max(w, h)
    return img if s >= 1 else img.resize((round(w * s), round(h * s)), Image.LANCZOS)


def to_png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def to_jpeg_bytes(img: Image.Image, quality: int = 90) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=quality)
    return buf.getvalue()
