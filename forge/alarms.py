"""Alarm levels of the measured signals

The logic (delay, hysteresis, start-up) is in engine/src/alarms.cpp, where the browser
demo uses it too. This module gives its events names and types.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum

import numpy as np

from forge import _engine
from forge.registry import SIGNALS


class Level(StrEnum):
    NORMAL = "normal"
    WARNING = "warning"
    ALARM = "alarm"
    MISSING = "missing"


LEVELS = tuple(Level)  # in the order of forge::AlarmLevel


@dataclass(frozen=True, slots=True)
class AlarmEvent:
    time: float
    signal: str
    level: Level
    previous: Level
    value: float | None
    limit: float | None


class AlarmMonitor:
    """Tracks one level per signal. Feed it samples in time order."""

    def __init__(self, *, warm: bool = True) -> None:
        self._monitor = _engine.AlarmMonitor(warm)

    def update(self, time: float, values: Sequence[float]) -> list[AlarmEvent]:
        return [
            AlarmEvent(
                at,
                SIGNALS[signal].id,
                LEVELS[level],
                LEVELS[previous],
                _finite(value),
                _finite(limit),
            )
            for at, signal, level, previous, value, limit in self._monitor.update(
                time, np.asarray(values, dtype=np.float64)
            )
        ]

    def active(self) -> dict[str, Level]:
        levels = (self._monitor.level(index) for index in range(len(SIGNALS)))
        return {
            signal.id: LEVELS[level]
            for signal, level in zip(SIGNALS, levels, strict=True)
            if level
        }


def _finite(value: float) -> float | None:
    return value if math.isfinite(value) else None
