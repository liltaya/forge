"""Delay, hysteresis and missing data in the alarm logic"""

from __future__ import annotations

import math

import pytest

from forge.actions import Scenario
from forge.alarms import AlarmMonitor, Level
from forge.experiment import run_scenario
from forge.registry import SIGNAL_INDEX, SIGNALS

RAISE_DELAY = 3.0  # s, engine/src/alarms.cpp
CLEAR_DELAY = 5.0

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


def test_moving_between_two_bad_levels_still_raises() -> None:
    limit = SIGNALS[TANK].high_alarm
    assert limit is not None
    trace = [30.0] * 5 + [limit + 0.3, limit - 0.3] * 60
    events = feed(AlarmMonitor(), TANK, trace)
    # The mildest level that held is a warning, so that is what comes first.
    assert events[0] == (5 + RAISE_DELAY, Level.WARNING)


def test_gaps_do_not_hide_an_alarm() -> None:
    limit = SIGNALS[TANK].high_alarm
    assert limit is not None
    events = feed(AlarmMonitor(), TANK, [limit + 5, limit + 5, math.nan] * 20)
    assert events[0] == (RAISE_DELAY, Level.ALARM)


def test_hysteresis_belongs_to_one_side() -> None:
    # After a low warning, a value just under the high limit is healthy.
    signal = SIGNALS[SIGNAL_INDEX["HPU-301.pressure"]]
    assert signal.low_warning is not None and signal.high_warning is not None
    trace = [signal.low_warning - 5] * 10 + [0.99 * signal.high_warning] * 20
    levels = [
        level
        for _, level in feed(AlarmMonitor(), SIGNAL_INDEX["HPU-301.pressure"], trace)
    ]
    assert levels == [Level.WARNING, Level.NORMAL]


def test_a_healthy_cold_start_is_quiet() -> None:
    result = run_scenario(Scenario(name="t", duration=900, warm=False))
    assert result.alarms == ()
