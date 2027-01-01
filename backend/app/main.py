"""FastAPI application entry point."""
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .core.logging_config import configure_logging
from .core.security import is_placeholder_secret
from .database import init_db
from .api.routes import (
    auth,
    admin,
    teacher,
    internal_evaluation,
    internal_email,
    internal_question_extraction,
    contact,
)

configure_logging()
logger = logging.getLogger(__name__)

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if is_placeholder_secret():
        raise RuntimeError("Configure a strong SECRET_KEY before starting the API")
    await init_db()
    yield
    # Cleanup if needed


app = FastAPI(
    title=settings.APP_NAME,
    description="AI-based answer sheet evaluation system",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

# Include routers
app.include_router(auth.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(teacher.router, prefix="/api")
app.include_router(internal_evaluation.router, prefix="/api")
app.include_router(internal_email.router, prefix="/api")
app.include_router(internal_question_extraction.router, prefix="/api")
app.include_router(contact.router, prefix="/api")


@app.get("/")
def root():
    return {"message": "AI Answer Sheet Evaluation API", "docs": "/docs"}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Log unexpected errors server-side without exposing internals to clients."""
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})
