"""Typed view of the tables compiled into the engine"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from forge import _engine


@dataclass(frozen=True, slots=True)
class Signal:
    id: str
    equipment: str
    name: str
    unit: str
    noise: float
    resolution: float
    low_alarm: float | None
    low_warning: float | None
    high_warning: float | None
    high_alarm: float | None
    drift_span: float
    physical: bool


ENGINE_VERSION = _engine.version

SIGNALS = tuple(Signal(**row) for row in _engine.signals())
SIGNAL_INDEX = {signal.id: index for index, signal in enumerate(SIGNALS)}

MACHINES = tuple(row["id"] for row in _engine.machines())
EQUIPMENT = tuple(row["id"] for row in _engine.equipment())
FAULTS = {row["id"]: row for row in _engine.faults()}
PARAMETERS = {row["id"]: row for row in _engine.parameters()}

# What flows between machines. The engine computes these couplings; this list only
# names them so the interface can draw them.
COUPLINGS = (
    ("CV-101", "R-201", "billets"),
    ("R-201", "PR-301", "billets"),
    ("PR-301", "R-202", "billets"),
    ("R-202", "CV-101", "billets"),
    ("HPU-301", "PR-301", "oil pressure"),
    ("P-401", "HPU-301", "coolant"),
    ("P-401", "PR-301", "coolant"),
    ("HPU-301", "CT-401", "coolant"),
    ("PR-301", "CT-401", "coolant"),
    ("CT-401", "T-401", "coolant"),
    ("T-401", "P-401", "coolant"),
)


def describe() -> dict[str, Any]:
    """Every table in plain types, as the interface reads it."""
    return {
        "engine": ENGINE_VERSION,
        "signals": _engine.signals(),
        "equipment": _engine.equipment(),
        "machines": _engine.machines(),
        "faults": _engine.faults(),
        "parameters": _engine.parameters(),
        "couplings": [
            {"source": source, "target": target, "medium": medium}
            for source, target, medium in COUPLINGS
        ],
    }
