import logging

from fastapi import FastAPI

from app.api.routes import router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # httpx logs full request URLs; keep them out of the log

app = FastAPI(title="JPM AI Document Service", version="0.1.0",
              description="Internal service: PDF/image processing, OCR and Claude extraction. Called only by the Spring Boot backend.")
app.include_router(router)
