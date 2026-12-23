"""Alarm logic on measured signals, with delay and hysteresis"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum

from forge.registry import SIGNALS, Signal

RAISE_DELAY = 3.0  # s a limit must be exceeded before an alarm is raised
CLEAR_DELAY = 5.0  # s back inside the limit before it clears
HYSTERESIS = 0.02  # fraction of the limit
START_UP = 30.0  # s without low alarms after a cold start


class Level(StrEnum):
    NORMAL = "normal"
    WARNING = "warning"
    ALARM = "alarm"
    MISSING = "missing"


@dataclass(frozen=True, slots=True)
class AlarmEvent:
    time: float
    signal: str
    level: Level
    previous: Level
    value: float | None
    limit: float | None


@dataclass(slots=True)
class _Watch:
    level: Level = Level.NORMAL
    candidate: Level = Level.NORMAL
    since: float = 0.0


_RANK = {Level.NORMAL: 0, Level.WARNING: 1, Level.ALARM: 2, Level.MISSING: 3}


class AlarmMonitor:
    """Tracks one level per signal. Feed it samples in time order."""

    def __init__(self, *, warm: bool = True) -> None:
        self._watch = [_Watch() for _ in SIGNALS]
        self._quiet_until = 0.0 if warm else START_UP

    def update(self, time: float, values: Sequence[float]) -> list[AlarmEvent]:
        events: list[AlarmEvent] = []
        for signal, watch, raw in zip(SIGNALS, self._watch, values, strict=True):
            value = float(raw)
            level, limit = self._classify(signal, value, time, watch.level)
            if level != watch.candidate:
                watch.candidate, watch.since = level, time
            if level == watch.level:
                continue
            rising = _RANK[level] > _RANK[watch.level]
            if time - watch.since < (RAISE_DELAY if rising else CLEAR_DELAY):
                continue
            events.append(
                AlarmEvent(
                    time,
                    signal.id,
                    level,
                    watch.level,
                    value if math.isfinite(value) else None,
                    limit,
                )
            )
            watch.level = level
        return events

    def active(self) -> dict[str, Level]:
        return {
            signal.id: watch.level
            for signal, watch in zip(SIGNALS, self._watch, strict=True)
            if watch.level is not Level.NORMAL
        }

    def _classify(
        self, signal: Signal, value: float, time: float, current: Level
    ) -> tuple[Level, float | None]:
        if not math.isfinite(value):
            return Level.MISSING, None

        def beyond(limit: float | None, level: Level, sign: int) -> bool:
            if limit is None or (sign < 0 and time < self._quiet_until):
                return False
            # An active alarm lets go only once the value is clearly inside.
            held = current is not Level.MISSING and _RANK[current] >= _RANK[level]
            margin = HYSTERESIS * abs(limit) if held else 0.0
            return sign * (value - limit) > -margin

        for level, low, high in (
            (Level.ALARM, signal.low_alarm, signal.high_alarm),
            (Level.WARNING, signal.low_warning, signal.high_warning),
        ):
            if beyond(high, level, 1):
                return level, high
            if beyond(low, level, -1):
                return level, low
        return Level.NORMAL, None
