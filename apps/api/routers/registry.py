"""Signals, equipment, faults and parameters known to the engine"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from apps.api.security import require_local_request
from forge import _engine
from forge.live import MAX_SPEED
from forge.registry import COUPLINGS

router = APIRouter(
    prefix="/api/registry",
    tags=["registry"],
    dependencies=[Depends(require_local_request)],
)


@router.get("")
async def registry() -> dict[str, Any]:
    return {
        "engine": _engine.version,
        "signals": _engine.signals(),
        "equipment": _engine.equipment(),
        "machines": _engine.machines(),
        "faults": _engine.faults(),
        "parameters": _engine.parameters(),
        "couplings": [
            {"source": source, "target": target, "medium": medium}
            for source, target, medium in COUPLINGS
        ],
        "max_speed": MAX_SPEED,
    }
