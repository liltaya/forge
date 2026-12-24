"""Energy analytics: the report is the engine's counters, cut into intervals"""

from __future__ import annotations

import numpy as np
import pytest

from forge.energy import (
    CONSUMERS,
    HEAT_PATHS,
    JOULES_PER_KWH,
    METER_PERIOD,
    Reading,
    analyse,
)
from forge.registry import SIGNAL_INDEX
from forge.run import Array, Run

Metered = tuple[Run, list[Reading], Array, Array]


@pytest.fixture(scope="module")
def metered() -> Metered:
    """47.5 minutes of production with a reading every minute and one at the end."""
    run = Run()
    readings = [run.meter()]
    time, power = [], []
    for seconds in [METER_PERIOD] * 47 + [30.0]:
        samples = run.advance(seconds)
        readings.append(run.meter())
        time.append(samples.time)
        power.append(samples.actual[:, SIGNAL_INDEX["CELL.power"]])
    return run, readings, np.concatenate(time), np.concatenate(power)


def test_total_is_the_difference_of_the_engine_counters(metered: Metered) -> None:
    run, readings, _, _ = metered
    before, (_, after) = readings[0][1], run.meter()
    report = analyse(readings, 900)

    expected = sum(after[name] - before[name] for name in CONSUMERS) / JOULES_PER_KWH
    assert report.energy_kwh == pytest.approx(expected, rel=1e-12)
    assert sum(report.consumers.values()) == pytest.approx(expected, rel=1e-12)
    assert report.parts == run.view()["parts_done"] - before["parts"]
    assert report.energy_per_part_wh == pytest.approx(
        1000 * expected / report.parts, rel=1e-12
    )


def test_sampled_power_agrees_with_the_counters(metered: Metered) -> None:
    # An independent route to the same number: the cell power signal, sampled ten
    # times a second, integrated by the trapezoid rule. The hydraulic unit switches
    # between 4 and 17 kW, so the agreement is close and not exact.
    _, readings, time, power = metered
    integral = float(np.sum((power[1:] + power[:-1]) / 2 * np.diff(time))) / 3600.0
    assert analyse(readings, 900).energy_kwh == pytest.approx(integral, rel=2e-3)


def test_intervals_add_up_and_the_peak_ignores_the_unfinished_one(
    metered: Metered,
) -> None:
    _, readings, _, _ = metered
    for interval in (60, 300, 900):
        report = analyse(readings, interval)
        assert sum(one.energy_kwh for one in report.intervals) == pytest.approx(
            report.energy_kwh, rel=1e-12
        )
        assert sum(one.parts for one in report.intervals) == report.parts
        assert [one.complete for one in report.intervals[:-1]] == [True] * (
            len(report.intervals) - 1
        )
        last = report.intervals[-1]
        assert not last.complete and last.end == 2850.0

        complete = [one.demand_kw for one in report.intervals if one.complete]
        assert report.peak_kw == max(complete)
        assert report.load_factor == pytest.approx(
            sum(complete) / len(complete) / max(complete)
        )
        assert report.load_factor is not None and 0.0 < report.load_factor <= 1.0

    # Averaging over longer intervals can only lower the peak.
    peaks = [analyse(readings, interval).peak_kw or 0.0 for interval in (60, 300, 900)]
    assert peaks[0] >= peaks[1] >= peaks[2] > 0.0


def reading(t: float, joules: float, parts: float = 0.0) -> Reading:
    """All energy enters at HPU-301 and leaves to the air."""
    counters = dict.fromkeys((*CONSUMERS, *HEAT_PATHS), 0.0)
    return t, {**counters, "HPU-301": joules, "rejected_heat": joules, "parts": parts}


def test_demand_is_energy_over_time() -> None:
    # 6 kW for five minutes, then 12 kW for five minutes.
    readings = [reading(0, 0.0, 0), reading(300, 1.8e6, 10), reading(600, 5.4e6, 30)]
    report = analyse(readings, 300)
    assert [one.demand_kw for one in report.intervals] == pytest.approx([6.0, 12.0])
    assert [one.parts for one in report.intervals] == [10, 20]
    assert report.energy_kwh == pytest.approx(1.5)
    assert (report.peak_kw, report.peak_start) == (pytest.approx(12.0), 300.0)
    assert report.average_kw == pytest.approx(9.0)
    assert report.load_factor == pytest.approx(0.75)
    assert report.energy_per_part_wh == pytest.approx(50.0)
    assert report.balance["stored"] == pytest.approx(0.0)

    # Fifteen-minute demand needs fifteen minutes.
    short = analyse(readings, 900)
    assert short.peak_kw is None and short.load_factor is None
    assert [one.complete for one in short.intervals] == [False]


def test_load_factor_never_exceeds_one() -> None:
    # 1 kW for a full minute, then 20 kW for half a minute that does not count as a
    # peak. Dividing the session average by the peak would give 7.3.
    report = analyse([reading(0, 0), reading(60, 6e4), reading(90, 6.6e5)], 60)
    assert report.average_kw == pytest.approx(22 / 3)
    assert report.peak_kw == pytest.approx(1.0)
    assert report.load_factor == pytest.approx(1.0)


def test_a_lost_reading_is_bridged_and_the_parts_still_add_up() -> None:
    # No reading at 60 s. Three parts in two minutes cannot be split evenly.
    readings = [reading(0, 0, 0), reading(120, 1.2e6, 3), reading(180, 1.8e6, 9)]
    report = analyse(readings, 60)
    assert [one.demand_kw for one in report.intervals] == pytest.approx([10.0] * 3)
    assert sum(one.parts for one in report.intervals) == report.parts == 9


def test_readings_from_another_version_are_ignored() -> None:
    old: Reading = (30.0, {"P-401": 5.0})
    report = analyse([reading(0, 0), old, reading(60, 6e4)], 60)
    assert report.energy_kwh == pytest.approx(6e4 / JOULES_PER_KWH)
    assert analyse([old, old], 60).intervals == []


def test_the_balance_closes_and_can_fail(metered: Metered) -> None:
    _, readings, _, _ = metered
    balance = analyse(readings, 900).balance
    supplied = balance["electrical"] + balance["billet_heat"]
    # A warm cell stores little of what flows through it.
    assert abs(balance["stored"]) < 0.05 * supplied
    assert abs(balance["unaccounted"]) < 1e-7 * supplied

    # Heat that vanishes between two counters must show up.
    end, counters = readings[-1]
    leaky = {**counters, "rejected_heat": counters["rejected_heat"] - 3.6e6}
    report = analyse([*readings[:-1], (end, leaky)], 900)
    assert report.balance["unaccounted"] == pytest.approx(1.0, rel=1e-6)


def test_too_few_readings_give_an_empty_report() -> None:
    assert analyse([], 900).intervals == []
    one = analyse([reading(120.0, 5e4)], 900)
    assert (one.start, one.end, one.energy_kwh, one.peak_kw) == (
        120.0,
        120.0,
        0.0,
        None,
    )
    with pytest.raises(ValueError):
        analyse([], 600)
