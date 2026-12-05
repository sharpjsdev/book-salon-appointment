"""
SalonAI FastAPI Application Entry Point
"""
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.api.v1.router import api_router

logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan: startup and shutdown events."""
    logger.info("SalonAI starting up", env=settings.APP_ENV)
    try:
        from app.voice.tunnel_sync import detect_active_ngrok_url, update_backend_url

        ngrok_url = await detect_active_ngrok_url()
        if ngrok_url and ngrok_url != settings.BACKEND_URL.rstrip("/"):
            update_backend_url(ngrok_url)
            logger.info("Auto-detected active ngrok tunnel", backend_url=ngrok_url)
    except Exception as exc:
        logger.warning("Tunnel auto-detection skipped", error=str(exc))
    yield
    logger.info("SalonAI shutting down")


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        description="Multi-Tenant AI Voice Salon & Spa Appointment Booking SaaS",
        version="0.1.0",
        docs_url="/docs" if settings.APP_DEBUG else None,
        redoc_url="/redoc" if settings.APP_DEBUG else None,
        lifespan=lifespan,
    )

    env_frontend_origins = [
        o.strip().rstrip("/")
        for o in settings.FRONTEND_URL.split(",")
        if o.strip()
    ]
    cors_origins = list(dict.fromkeys([
        *env_frontend_origins,
        settings.BACKEND_URL.rstrip("/"),
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]))

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        #allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.ngrok(-free)?\.(app|io|dev)$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix="/api/v1")

    @app.get("/health")
    async def health():
        return {"status": "ok", "app": settings.APP_NAME}

    return app


app = create_app()
