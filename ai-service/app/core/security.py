import hmac

from fastapi import Depends, Header, HTTPException, status

from app.core.config import Settings, get_settings


def require_internal_token(
    x_internal_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Only the Spring Boot backend may call the processing endpoints."""
    if not settings.internal_token:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "INTERNAL_TOKEN is not configured on the AI service")
    if not x_internal_token or not hmac.compare_digest(x_internal_token, settings.internal_token):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid internal token")
