"""Delay, hysteresis and missing data in the alarm logic"""

from __future__ import annotations

import math

import pytest

from forge.alarms import CLEAR_DELAY, RAISE_DELAY, AlarmMonitor, Level
from forge.registry import SIGNAL_INDEX, SIGNALS

TANK = SIGNAL_INDEX["T-401.temp"]
FLOW = SIGNAL_INDEX["P-401.flow"]


def healthy() -> list[float]:
    """A value safely inside every limit."""
    values = []
    for signal in SIGNALS:
        low = signal.low_warning if signal.low_warning is not None else -math.inf
        high = signal.high_warning if signal.high_warning is not None else math.inf
        if math.isinf(low) and math.isinf(high):
            values.append(0.0)
        elif math.isinf(low):
            values.append(high / 2)
        elif math.isinf(high):
            values.append(low * 2)
        else:
            values.append((low + high) / 2)
    return values


def feed(
    monitor: AlarmMonitor, index: int, trace: list[float]
) -> list[tuple[float, Level]]:
    events: list[tuple[float, Level]] = []
    for t, value in enumerate(trace):
        row = healthy()
        row[index] = value
        events.extend((e.time, e.level) for e in monitor.update(float(t), row))
    return events


def test_healthy_values_raise_nothing() -> None:
    assert feed(AlarmMonitor(), TANK, [30.0] * 100) == []


def test_a_short_spike_is_ignored() -> None:
    assert feed(AlarmMonitor(), TANK, [30.0, 60.0, 60.0, 30.0, 30.0]) == []


def test_warning_then_alarm_then_clear() -> None:
    warning, alarm = SIGNALS[TANK].high_warning, SIGNALS[TANK].high_alarm
    assert warning is not None and alarm is not None
    trace = [30.0] * 5 + [warning + 1] * 10 + [alarm + 1] * 10 + [30.0] * 10
    assert feed(AlarmMonitor(), TANK, trace) == [
        (5 + RAISE_DELAY, Level.WARNING),
        (15 + RAISE_DELAY, Level.ALARM),
        (25 + CLEAR_DELAY, Level.NORMAL),
    ]


def test_hovering_at_the_limit_raises_one_alarm() -> None:
    limit = SIGNALS[TANK].high_warning
    assert limit is not None
    # Two samples out, one just inside, for ten minutes.
    trace = [limit + 0.2] * 10 + [limit - 0.2, limit + 0.2, limit + 0.2] * 200
    assert feed(AlarmMonitor(), TANK, trace) == [(RAISE_DELAY, Level.WARNING)]


def test_missing_is_reported_and_recovers() -> None:
    trace = [200.0] * 3 + [math.nan] * 10 + [200.0] * 10
    events = feed(AlarmMonitor(), FLOW, trace)
    assert events == [
        (3 + RAISE_DELAY, Level.MISSING),
        (13 + CLEAR_DELAY, Level.NORMAL),
    ]


@pytest.mark.parametrize("warm", [True, False])
def test_low_limits_are_quiet_during_a_cold_start(warm: bool) -> None:
    events = feed(AlarmMonitor(warm=warm), FLOW, [0.0] * 20)
    assert bool(events) is warm
