"""Liveness and engine self-check"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from forge import __version__
from forge.api.dependencies import Live
from forge.registry import ENGINE_VERSION

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(live: Live) -> dict[str, Any]:
    return {
        "status": "ok",
        "version": __version__,
        "engine": ENGINE_VERSION,
        "clients": live.clients,
        "running": live.running,
        "lag_seconds": round(live.lag, 4),
    }
