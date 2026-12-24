"""One simulation run with its own clock, behind a lock"""

from __future__ import annotations

import json
import math
import threading
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from forge._engine import Simulation
from forge.actions import (
    Action,
    ClearFault,
    InjectFault,
    ReplaceBearing,
    ResetTrips,
    SetControls,
)

type Array = NDArray[np.float64]

STEP = 0.002  # s
SAMPLE_PERIOD = 0.1  # s
WARM_UP = 7200.0  # s, long enough for the slowest thermal mode to settle


@dataclass(frozen=True, slots=True)
class Samples:
    """Rows are sampling instants, columns follow the signal registry."""

    time: Array
    measured: Array
    actual: Array

    def every(self, period: float) -> Samples:
        """Keep the samples that fall on whole multiples of a period."""
        stride = round(period / SAMPLE_PERIOD)
        index = np.rint(self.time / SAMPLE_PERIOD).astype(np.int64)
        keep = index % stride == 0
        return Samples(self.time[keep], self.measured[keep], self.actual[keep])


_warm_states: OrderedDict[tuple[str, int], bytes] = OrderedDict()
_warm_lock = threading.Lock()


def _warm_snapshot(parameters: dict[str, float], seed: int) -> bytes:
    """State after two hours of healthy production, cached per parameter set."""
    key = (json.dumps(parameters, sort_keys=True), seed)
    with _warm_lock:
        if key not in _warm_states:
            simulation = Simulation(
                parameters, step=STEP, sample_period=SAMPLE_PERIOD, seed=seed
            )
            # Short pieces keep the sample buffer small.
            for _ in range(24):
                simulation.run(WARM_UP / 24)
                simulation.take_samples()
            _warm_states[key] = simulation.snapshot()
            while len(_warm_states) > 16:
                _warm_states.popitem(last=False)
        return _warm_states[key]


class Run:
    """Wraps the engine so that time zero is the start of the run, warm or cold."""

    def __init__(
        self,
        parameters: dict[str, float] | None = None,
        *,
        seed: int = 1,
        warm: bool = True,
    ) -> None:
        self.parameters = dict(parameters or {})
        self.seed = seed
        self.warm = warm
        self._lock = threading.Lock()
        self._simulation = Simulation(
            self.parameters, step=STEP, sample_period=SAMPLE_PERIOD, seed=seed
        )
        self._origin = 0.0
        if warm:
            self._simulation.restore(_warm_snapshot(self.parameters, seed))
            self._origin = self._simulation.time

    @property
    def time(self) -> float:
        # Engine time is a step count times the step; rounding removes the
        # representation error left by the subtraction.
        with self._lock:
            return round(self._simulation.time - self._origin, 6)

    def advance(self, seconds: float) -> Samples:
        """Run forward and return what the sensors saw on the way."""
        with self._lock:
            self._simulation.run(seconds)
            time, measured, actual = self._simulation.take_samples()
        return Samples(np.round(time - self._origin, 6), measured, actual)

    def apply(self, action: Action) -> None:
        simulation = self._simulation
        with self._lock:
            match action:
                case SetControls():
                    changes = action.model_dump(exclude={"type"}, exclude_none=True)
                    simulation.set_controls(**{**simulation.controls(), **changes})
                case InjectFault():
                    # A second injection of the same fault replaces the first.
                    simulation.clear_fault(action.kind, action.target)
                    simulation.inject(
                        action.kind,
                        action.target,
                        severity=action.severity,
                        start=simulation.time,
                        ramp=action.ramp,
                    )
                case ClearFault():
                    simulation.clear_fault(action.kind, action.target)
                case ResetTrips():
                    simulation.reset_trips()
                case ReplaceBearing():
                    simulation.replace_bearing(action.machine)

    def view(self) -> dict[str, Any]:
        """Geometry-level state for the 3D scene, plus controls and energy."""
        with self._lock:
            view = self._simulation.view()
            view["controls"] = self._simulation.controls()
            view["energy"] = self._simulation.energy()
        for fault in view["faults"]:
            fault["start"] = round(fault["start"] - self._origin, 6)
        return view

    def waveform(self, machine: str, *, sample_rate: float, count: int) -> Array:
        with self._lock:
            return self._simulation.waveform(machine, sample_rate, count)

    def energy(self) -> dict[str, float]:
        with self._lock:
            return self._simulation.energy()

    def meter(self) -> tuple[float, dict[str, float]]:
        """The time and the cumulative counters: joules, and finished parts."""
        with self._lock:
            counters: dict[str, float] = dict(self._simulation.energy())
            counters["parts"] = float(self._simulation.view()["parts_done"])
            return round(self._simulation.time - self._origin, 6), counters

    @property
    def energy_residual(self) -> float:
        with self._lock:
            return self._simulation.energy_residual


def finite(value: float) -> float | None:
    """JSON has no NaN, so a missing reading travels as null."""
    return value if math.isfinite(value) else None
