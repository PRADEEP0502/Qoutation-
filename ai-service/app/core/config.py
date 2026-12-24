from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All configuration comes from environment variables. Secrets are never hard-coded."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Shared secret the Spring Boot backend sends in X-Internal-Token
    internal_token: str = ""
    # Which vision model reads the pages: "claude" or "gemini"
    ai_provider: str = "claude"
    # Gemini API (Google AI Studio key)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"  # change via GEMINI_MODEL if Google renames/retires it
    # Tried in order when the main model is overloaded (503), out of free quota (429) or retired (404). Comma-separated.
    gemini_fallback_models: str = "gemini-3.6-flash,gemini-3.5-flash,gemini-flash-lite-latest"
    # Chat assistant: raced against the main model when it is slow or busy (see app/services/chat.py). Only models the
    # key has free quota for belong here; the Flash models answer 429 on the free tier and would only waste time.
    chat_fallback_models: str = "gemini-flash-lite-latest"
    # Claude API
    anthropic_api_key: str = ""
    claude_model: str = "claude-sonnet-5-5"
    claude_max_tokens: int = 8000
    claude_timeout_s: float = 90.0
    # Image / PDF
    render_dpi: int = 200
    max_pdf_pages: int = 1000
    max_upload_bytes: int = 100 * 1024 * 1024
    stored_image_quality: int = 85  # JPEG quality of the page image kept for the review screen
    claude_image_max_edge: int = 1568  # Claude downsizes larger images anyway; extra pixels only cost tokens
    # OCR: "tesseract" or "none". Claude vision is the primary reader; OCR text is a hint.
    ocr_engine: str = "tesseract"


@lru_cache
def get_settings() -> Settings:
    return Settings()
