"""FastAPI application factory and lifecycle"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import OperationalError

from forge import __version__
from forge.api.routers.experiments import router as experiment_router
from forge.api.routers.health import router as health_router
from forge.api.routers.live import router as live_router
from forge.api.routers.registry import router as registry_router
from forge.api.routers.sessions import router as session_router
from forge.api.security import refusal
from forge.live import LiveSession
from forge.settings import database_path, web_directory
from forge.store import SessionNotFoundError, TelemetryStore

logger = logging.getLogger("forge.api")

ROUTERS = (
    health_router,
    registry_router,
    live_router,
    session_router,
    experiment_router,
)

CONTENT_POLICY = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "connect-src 'self' ws://127.0.0.1:* ws://localhost:* blob:; "
    "worker-src 'self' blob:; frame-ancestors 'none'"
)


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    """Open the store and keep the live run going while the server is up."""
    store = TelemetryStore(application.state.database_path)
    live = LiveSession(store)
    application.state.store = store
    application.state.live = live
    try:
        await live.start()
        yield
    finally:
        try:
            await live.stop()
        finally:
            store.close()


def create_app(*, database: Path, web: Path | None = None) -> FastAPI:
    """Create the API, and serve the built interface when there is one."""
    application = FastAPI(title="FORGE", version=__version__, lifespan=lifespan)
    application.state.database_path = database

    @application.middleware("http")
    async def guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        reason = refusal(request)
        if reason:
            return JSONResponse({"detail": reason}, status_code=403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        # The generated API page loads its script from a CDN, so it is left out.
        if request.url.path not in ("/docs", "/redoc"):
            response.headers["Content-Security-Policy"] = CONTENT_POLICY
        return response

    @application.exception_handler(SessionNotFoundError)
    async def missing(_request: Request, _error: SessionNotFoundError) -> Response:
        return JSONResponse({"detail": "Session not found"}, status_code=404)

    @application.exception_handler(OperationalError)
    async def unavailable(_request: Request, error: OperationalError) -> Response:
        logger.error("database unavailable: %s", error.orig)
        return JSONResponse(
            {"detail": "The database is locked or cannot be written"}, status_code=503
        )

    @application.exception_handler(RequestValidationError)
    async def invalid(_request: Request, error: RequestValidationError) -> Response:
        # The default answer repeats the input, which fails when that is NaN.
        detail = [{"loc": item["loc"], "msg": item["msg"]} for item in error.errors()]
        return JSONResponse({"detail": detail}, status_code=422)

    for router in ROUTERS:
        application.include_router(router)

    if web and (web / "index.html").is_file():
        application.mount("/", StaticFiles(directory=web, html=True), name="web")
    return application


def create_configured_app() -> FastAPI:
    """Entry point for uvicorn, configured by environment variables."""
    return create_app(database=database_path(), web=web_directory())
