from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings
from app.core.security import require_internal_token
from app.schemas.extraction import InspectResult, PageAnalysis
from app.services.claude import ClaudeExtractor, ExtractionError
from app.services.gemini import GeminiExtractor
from app.services.pdf import DocumentError
from app.services.pipeline import PagePipeline

router = APIRouter()


def get_pipeline(settings: Settings = Depends(get_settings)) -> PagePipeline:
    provider = settings.ai_provider.lower()
    if provider not in ('claude', 'gemini'):
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, f"AI_PROVIDER must be 'claude' or 'gemini', got '{settings.ai_provider}'")
    return PagePipeline(settings, GeminiExtractor(settings) if provider == 'gemini' else ClaudeExtractor(settings))


async def _read(file: UploadFile, settings: Settings) -> bytes:
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "file too large")
    return data


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


@router.post("/v1/inspect", response_model=InspectResult, dependencies=[Depends(require_internal_token)])
async def inspect(file: UploadFile = File(...), pipeline: PagePipeline = Depends(get_pipeline), settings: Settings = Depends(get_settings)):
    data = await _read(file, settings)
    try:
        info = await run_in_threadpool(pipeline.inspect, data)
    except DocumentError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
    return InspectResult(kind=info.kind, page_count=info.page_count)


@router.post("/v1/analyze/page", response_model=PageAnalysis, dependencies=[Depends(require_internal_token)])
async def analyze_page(
    file: UploadFile = File(...),
    page_number: int = Form(1, ge=1),
    pipeline: PagePipeline = Depends(get_pipeline),
    settings: Settings = Depends(get_settings),
):
    data = await _read(file, settings)
    try:
        # The model call takes up to a minute and blocks; run it off the event loop so health checks and
        # other pages are served at the same time instead of queueing behind it.
        return await run_in_threadpool(pipeline.analyze_page, data, page_number)
    except DocumentError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
    except ExtractionError as e:
        # upstream AI problem: Spring Boot marks the page FAILED and can retry it
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e))
