"""The Python wrapper around the engine"""

from __future__ import annotations

import numpy as np
import pytest

from forge.actions import ClearFault, InjectFault, SetControls
from forge.registry import FAULTS, SIGNAL_INDEX, SIGNALS
from forge.run import Run


def test_time_starts_at_zero_after_a_warm_start() -> None:
    run = Run(warm=True)
    assert run.time == 0.0
    samples = run.advance(2.0)
    assert samples.time[0] == pytest.approx(0.1)
    assert samples.time[-1] == pytest.approx(2.0)
    # Two hours of production have already heated the die.
    assert samples.actual[0, SIGNAL_INDEX["PR-301.die_temp"]] > 120


def test_runs_with_equal_inputs_are_identical() -> None:
    first, second = Run(seed=5), Run(seed=5)
    a = first.advance(120.0)
    b = [second.advance(1.0) for _ in range(120)]
    np.testing.assert_array_equal(
        a.measured, np.concatenate([part.measured for part in b])
    )


def test_every_keeps_whole_seconds_across_pieces() -> None:
    run = Run(warm=False)
    kept = np.concatenate([run.advance(0.7).every(1.0).time for _ in range(20)])
    np.testing.assert_allclose(kept, np.arange(0, 15))


def test_partial_control_change_keeps_the_rest() -> None:
    run = Run(warm=False)
    run.apply(SetControls(pump_speed=0.8))
    run.apply(SetControls(feed_interval=12))
    controls = run.view()["controls"]
    assert controls["pump_speed"] == 0.8
    assert controls["feed_interval"] == 12
    assert controls["conveyor_speed"] == 1.0


def test_injecting_twice_replaces_the_fault() -> None:
    run = Run()
    run.advance(5.0)
    run.apply(InjectFault(kind="hydraulic_leak", severity=0.2))
    run.apply(InjectFault(kind="hydraulic_leak", severity=0.9))
    faults = run.view()["faults"]
    assert [(f["kind"], f["severity"], f["start"]) for f in faults] == [
        ("hydraulic_leak", 0.9, 5.0)
    ]
    run.apply(ClearFault(kind="hydraulic_leak"))
    assert run.view()["faults"] == []


def test_registry_is_consistent() -> None:
    assert len(SIGNAL_INDEX) == len(SIGNALS)
    for signal in SIGNALS:
        assert signal.id.startswith(signal.equipment + ".")
        limits = [
            limit
            for limit in (
                signal.low_alarm,
                signal.low_warning,
                signal.high_warning,
                signal.high_alarm,
            )
            if limit is not None
        ]
        assert limits == sorted(limits), signal.id
    assert len(FAULTS) == 9


def test_cell_power_is_the_sum_of_its_parts() -> None:
    actual = Run().advance(60.0).actual
    parts = [
        i
        for i, s in enumerate(SIGNALS)
        if s.id.endswith(".power") and s.id != "CELL.power"
    ]
    np.testing.assert_allclose(
        actual[:, parts].sum(axis=1), actual[:, SIGNAL_INDEX["CELL.power"]], rtol=1e-12
    )
