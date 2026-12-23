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
START_UP = 180.0  # s without low alarms after a cold start, until parts come out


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
    side: int = 0  # 1 above a high limit, -1 below a low limit
    direction: int = 0  # 1 while worse than `level`, -1 while better
    since: float = 0.0
    pending: Level = Level.NORMAL


_RANK = {Level.NORMAL: 0, Level.WARNING: 1, Level.ALARM: 2, Level.MISSING: 3}


def _limit(signal: Signal, level: Level, side: int) -> float | None:
    if level is Level.WARNING:
        return signal.high_warning if side > 0 else signal.low_warning
    if level is Level.ALARM:
        return signal.high_alarm if side > 0 else signal.low_alarm
    return None


class AlarmMonitor:
    """Tracks one level per signal. Feed it samples in time order."""

    def __init__(self, *, warm: bool = True) -> None:
        self._watch = [_Watch() for _ in SIGNALS]
        self._quiet_until = 0.0 if warm else START_UP

    def update(self, time: float, values: Sequence[float]) -> list[AlarmEvent]:
        events: list[AlarmEvent] = []
        for signal, watch, raw in zip(SIGNALS, self._watch, values, strict=True):
            value = float(raw)
            level, side = self._classify(signal, value, time, watch)
            step = _RANK[level] - _RANK[watch.level]
            direction = (step > 0) - (step < 0)

            # The delay runs from the moment the value got worse (or better) and keeps
            # running while it moves between two worse levels. What is raised is the
            # mildest level that held for the whole delay.
            if direction != watch.direction:
                watch.direction, watch.since, watch.pending = direction, time, level
            elif direction:
                nearest = min if direction > 0 else max
                watch.pending = nearest(watch.pending, level, key=_RANK.__getitem__)

            delay = RAISE_DELAY if direction > 0 else CLEAR_DELAY
            if not direction or time - watch.since < delay:
                continue
            events.append(
                AlarmEvent(
                    time,
                    signal.id,
                    watch.pending,
                    watch.level,
                    value if math.isfinite(value) else None,
                    _limit(signal, watch.pending, side),
                )
            )
            watch.level, watch.side, watch.direction = watch.pending, side, 0
        return events

    def active(self) -> dict[str, Level]:
        return {
            signal.id: watch.level
            for signal, watch in zip(SIGNALS, self._watch, strict=True)
            if watch.level is not Level.NORMAL
        }

    def _classify(
        self, signal: Signal, value: float, time: float, watch: _Watch
    ) -> tuple[Level, int]:
        if not math.isfinite(value):
            return Level.MISSING, 0

        def beyond(level: Level, side: int) -> bool:
            limit = _limit(signal, level, side)
            if limit is None or (side < 0 and time < self._quiet_until):
                return False
            # An active alarm lets go only once the value is clearly inside.
            held = watch.side == side and _RANK[watch.level] >= _RANK[level]
            margin = HYSTERESIS * abs(limit) if held else 0.0
            return side * (value - limit) > -margin

        for level in (Level.ALARM, Level.WARNING):
            for side in (1, -1):
                if beyond(level, side):
                    return level, side
        return Level.NORMAL, 0
