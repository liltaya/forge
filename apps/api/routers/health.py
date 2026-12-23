"""Liveness and engine self-check"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from apps.api.dependencies import Live
from forge import __version__, _engine

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(live: Live) -> dict[str, Any]:
    return {
        "status": "ok",
        "version": __version__,
        "engine": _engine.version,
        "clients": live.clients,
        "running": live.running,
        "lag_seconds": round(live.lag, 4),
    }
