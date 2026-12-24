"""Twin runs and the order in which a fault spreads"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from forge.actions import InjectFault, Scenario, SetControls, TimedAction
from forge.experiment import Departure, compare, propagation, run_scenario
from forge.registry import SIGNAL_INDEX, SIGNALS
from forge.run import Array, Samples

EXAMPLES = Path(__file__).parents[2] / "examples" / "scenarios"


def scenario(
    action: InjectFault, *, at: float = 600, duration: float = 3600
) -> Scenario:
    return Scenario(
        name="t", duration=duration, actions=(TimedAction(at=at, action=action),)
    )


def order(departures: tuple[Departure, ...]) -> list[str]:
    return [departure.signal for departure in departures]


def test_twins_are_identical_until_the_fault() -> None:
    healthy, faulty, _ = compare(scenario(InjectFault(kind="hydraulic_leak")))
    before = healthy.samples.time <= 600
    np.testing.assert_array_equal(
        healthy.samples.measured[before], faulty.samples.measured[before]
    )
    assert not np.array_equal(healthy.samples.measured[-1], faulty.samples.measured[-1])


def test_fan_failure_spreads_downstream_in_physical_order() -> None:
    _, _, found = compare(
        scenario(InjectFault(kind="cooler_fan_failure"), duration=5400)
    )
    names = order(found)
    chain = ["CT-401.fan_speed", "T-401.temp", "HPU-301.oil_temp", "PR-301.die_temp"]
    positions = [names.index(name) for name in chain]
    assert positions == sorted(positions)
    # The belt has no thermal link to the cooler.
    assert not [name for name in names if name.startswith("CV-101")]


def test_sensor_drift_stays_in_one_signal() -> None:
    _, _, found = compare(
        scenario(InjectFault(kind="sensor_drift", target="T-401.temp"))
    )
    assert order(found) == ["T-401.temp"]


def test_equal_runs_have_no_departures() -> None:
    samples = run_scenario(Scenario(name="t", duration=1800)).samples
    assert propagation(samples, samples, start=300) == ()


def test_lost_readings_have_no_size() -> None:
    _, _, found = compare(
        scenario(
            InjectFault(kind="communication_loss", target="P-401", ramp=0),
            duration=1200,
        )
    )
    assert {departure.equipment for departure in found} == {"P-401"}
    assert {departure.change for departure in found} == {None}


@pytest.mark.timeout(60)
def test_times_off_the_step_grid_finish() -> None:
    steps = (TimedAction(at=10.0005, action=SetControls(feed_interval=12)),)
    result = run_scenario(Scenario(name="t", duration=60.0005, actions=steps))
    assert result.samples.time[-1] == 60


def test_a_healthy_scenario_reports_no_propagation() -> None:
    plain = Scenario(
        name="t",
        duration=900,
        actions=(TimedAction(at=60, action=SetControls(feed_interval=14)),),
    )
    healthy, variant, found = compare(plain)
    assert found == ()
    np.testing.assert_array_equal(healthy.samples.measured, variant.samples.measured)


def test_threshold_and_onset_on_a_known_step() -> None:
    column = SIGNAL_INDEX["T-401.temp"]
    time = np.arange(1, 1201, dtype=float)
    base = np.zeros((1200, len(SIGNALS)))
    shifted = base.copy()
    shifted[300:, column] = 1.2  # ten standard deviations, first at t = 301
    [found] = propagation(
        Samples(time, base, base), Samples(time, shifted, shifted), start=200
    )
    assert found.signal == "T-401.temp"
    assert found.change == pytest.approx(1.2)
    # The one-minute mean crosses 0.36 after 19 of 60 samples.
    assert found.time == pytest.approx(301 + 18 - 200)


def twin(column: int, healthy: Array, change: Array) -> tuple[Samples, Samples]:
    """Two runs that differ in one signal."""
    time = np.arange(1, len(healthy) + 1, dtype=float)
    base = np.zeros((len(healthy), len(SIGNALS)))
    base[:, column] = healthy
    shifted = base.copy()
    shifted[:, column] += change
    return Samples(time, base, base), Samples(time, shifted, shifted)


def test_a_short_deviation_is_not_a_departure() -> None:
    column = SIGNAL_INDEX["T-401.temp"]  # limit 0.36, three standard deviations
    for length, departed in ((60, False), (90, True)):
        change = np.zeros(1200)
        change[300 : 300 + length] = 0.4
        # The one-minute mean is above the limit for 11 s, and for 41 s.
        found = propagation(*twin(column, np.zeros(1200), change), start=200)
        assert bool(found) is departed, length


def test_a_reading_that_varies_anyway_needs_a_larger_change() -> None:
    column = SIGNAL_INDEX["T-401.temp"]
    swing = np.sin(2 * np.pi * np.arange(1200) / 300)
    for step, departed in ((0.8, False), (5.0, True)):
        change = np.where(np.arange(1200) >= 600, step, 0.0)
        assert bool(propagation(*twin(column, swing, change), start=200)) is departed
        # The same change in a steady reading is clear.
        assert propagation(*twin(column, np.zeros(1200), change), start=200)


def test_times_count_from_the_first_fault() -> None:
    steps = tuple(
        TimedAction(at=at, action=InjectFault(kind="sensor_drift", target=t, ramp=0))
        for at, t in ((900, "CELL.ambient_temp"), (300, "T-401.temp"))
    )
    _, _, found = compare(Scenario(name="t", duration=1500, actions=steps))
    assert order(found) == ["T-401.temp", "CELL.ambient_temp"]
    assert found[0].time < 10
    assert found[1].time == pytest.approx(600, abs=10)


def test_summary_counts_alarms_and_takes_the_highest_power() -> None:
    # A mild unbalance only warns, a strong one passes both limits.
    for severity, levels in ((0.35, ["warning"]), (1.0, ["warning", "alarm"])):
        fault = InjectFault(
            kind="rotor_unbalance", target="M-401", severity=severity, ramp=300
        )
        result = run_scenario(scenario(fault, at=60, duration=900))
        assert [event.level for event in result.alarms] == levels
        assert result.summary["alarms"] == levels.count("alarm")
        power = result.samples.actual[:, SIGNAL_INDEX["CELL.power"]]
        assert result.summary["peak_power_kw"] == power.max() > 1.5 * power.mean()


def test_summary_matches_the_energy_counters() -> None:
    healthy, _, _ = compare(Scenario(name="t", duration=1200))
    parts = [v for k, v in healthy.summary.items() if k.startswith("energy_kwh.")]
    assert sum(parts) == pytest.approx(healthy.summary["energy_kwh"])
    # Averaging the power readings is an independent route to the same energy.
    power = healthy.samples.measured[:, SIGNAL_INDEX["CELL.power"]]
    assert power.mean() * 1200 / 3600 == pytest.approx(
        healthy.summary["energy_kwh"], rel=0.02
    )


@pytest.mark.parametrize("path", sorted(EXAMPLES.glob("*.json")), ids=lambda p: p.stem)
def test_examples_are_valid_and_round_trip(path: Path) -> None:
    loaded = Scenario.model_validate_json(path.read_text())
    assert Scenario.model_validate_json(loaded.model_dump_json()) == loaded


@pytest.mark.parametrize(
    "bad",
    [
        {"name": "x", "duration": 1e9},
        {"name": "x", "parameters": {"loop.resistance": 1e12}},
        {"name": "x", "parameters": {"pump.colour": 1}},
        {"name": "x", "actions": [{"at": 9e3, "action": {"type": "reset_trips"}}]},
        {
            "name": "x",
            "actions": [{"at": 1, "action": {"type": "fault", "kind": "gremlins"}}],
        },
        {
            "name": "x",
            "actions": [{"at": 1, "action": {"type": "fault", "kind": "bearing_wear"}}],
        },
        {"name": "x", "surprise": True},
    ],
)
def test_bad_scenarios_are_rejected(bad: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        Scenario.model_validate(bad)
