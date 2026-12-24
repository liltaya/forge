"""Signals, equipment, faults and parameters known to the engine"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from forge.live import MAX_SPEED
from forge.registry import describe

router = APIRouter(
    prefix="/api/registry",
    tags=["registry"],
)


@router.get("")
async def registry() -> dict[str, Any]:
    return {**describe(), "max_speed": MAX_SPEED}
