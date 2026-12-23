"""Scenario runs, healthy twins and measured fault propagation"""

from __future__ import annotations

from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import numpy as np

from forge.actions import InjectFault, Scenario
from forge.alarms import AlarmEvent, AlarmMonitor
from forge.registry import SIGNAL_INDEX, SIGNALS
from forge.run import STEP, Array, Run, Samples

RECORD_PERIOD = 1.0  # s
WINDOW = 60  # samples in the trailing mean used to compare runs
SUSTAIN = 30  # samples a departure must last


@dataclass(frozen=True, slots=True)
class Result:
    samples: Samples
    alarms: tuple[AlarmEvent, ...]
    summary: dict[str, float]


@dataclass(frozen=True, slots=True)
class Departure:
    """First time a signal left the healthy run, and how far it went.

    `change` is None when the reading stopped arriving and never differed before.
    """

    signal: str
    equipment: str
    time: float
    change: float | None
    threshold: float


def run_scenario(scenario: Scenario, *, include_faults: bool = True) -> Result:
    """Run to the end and record once per second."""
    run = Run(scenario.parameters, seed=scenario.seed, warm=scenario.warm)
    before = run.energy()
    parts_before = run.view()["parts_done"]

    pieces: list[Samples] = []
    timeline = sorted(scenario.actions, key=lambda step: step.at)
    for step in timeline:
        if isinstance(step.action, InjectFault) and not include_faults:
            continue
        _advance_to(run, step.at, pieces)
        run.apply(step.action)
    _advance_to(run, scenario.duration, pieces)

    samples = Samples(
        np.concatenate([piece.time for piece in pieces]),
        np.concatenate([piece.measured for piece in pieces]),
        np.concatenate([piece.actual for piece in pieces]),
    )

    monitor = AlarmMonitor(warm=scenario.warm)
    alarms: list[AlarmEvent] = []
    for time, row in zip(samples.time, samples.measured, strict=True):
        alarms.extend(monitor.update(float(time), row))

    after = run.energy()
    parts = run.view()["parts_done"] - parts_before
    machines = ("CV-101", "HPU-301", "P-401", "CT-401", "robots")
    electrical = {name: (after[name] - before[name]) / 3.6e6 for name in machines}
    total = sum(electrical.values())
    power = samples.actual[:, SIGNAL_INDEX["CELL.power"]]
    summary = {
        "parts": float(parts),
        "energy_kwh": total,
        "energy_per_part_wh": 1000 * total / parts if parts else 0.0,
        "peak_power_kw": float(np.max(power)),
        "alarms": float(sum(event.level == "alarm" for event in alarms)),
        "energy_residual": run.energy_residual,
        **{f"energy_kwh.{name}": value for name, value in electrical.items()},
    }
    return Result(samples, tuple(alarms), summary)


def _advance_to(run: Run, time: float, pieces: list[Samples]) -> None:
    # At most ten minutes at a time, so a long run does not hold every sample. Less
    # than half a step rounds to nothing and would never finish.
    while (remaining := time - run.time) >= STEP / 2:
        pieces.append(run.advance(min(remaining, 600.0)).every(RECORD_PERIOD))


def compare(scenario: Scenario) -> tuple[Result, Result, tuple[Departure, ...]]:
    """Run a scenario next to its healthy twin.

    The twin uses the same parameters, seed and set-point changes but no faults, so
    both runs are identical until the first fault starts.
    """
    with ThreadPoolExecutor(max_workers=2) as pool:
        healthy = pool.submit(run_scenario, scenario, include_faults=False)
        faulty = pool.submit(run_scenario, scenario)
        baseline, variant = healthy.result(), faulty.result()

    starts = [
        step.at for step in scenario.actions if isinstance(step.action, InjectFault)
    ]
    if not starts:
        return baseline, variant, ()
    return (
        baseline,
        variant,
        propagation(baseline.samples, variant.samples, min(starts)),
    )


def propagation(
    healthy: Samples, faulty: Samples, start: float
) -> tuple[Departure, ...]:
    """Find when each reading left the healthy run.

    The press makes many signals cycle, and a fault shifts the cycle in time. Raw
    differences would report that shift at once, so trailing one-minute means are
    compared. The threshold is the larger of three sensor standard deviations and
    three times the scatter of the healthy mean.

    A one-minute mean reacts to a large change sooner than to a small one, so the
    order of departures less than a minute apart carries no meaning. In a cold run
    the warm-up counts as scatter and hides slow signals.
    """
    out: list[Departure] = []
    a, b = _trailing_mean(healthy.measured), _trailing_mean(faulty.measured)
    first = int(np.searchsorted(healthy.time, start))

    for index, signal in enumerate(SIGNALS):
        if not signal.physical and signal.id != "CELL.throughput":
            continue
        reference = a[first:, index]
        detrended = reference - _trailing_mean(reference[:, None], 10 * WINDOW)[:, 0]
        scatter = float(np.nanstd(detrended))
        threshold = max(3 * signal.noise, 3 * scatter, 2 * signal.resolution)

        change = b[first:, index] - reference
        # A reading that stopped arriving has departed too.
        beyond = (np.abs(change) > threshold) | (
            np.isnan(change) & ~np.isnan(reference)
        )
        onset = _first_sustained(beyond, SUSTAIN)
        if onset is None:
            continue
        rest = change[onset:]
        largest = (
            None if np.all(np.isnan(rest)) else float(rest[np.nanargmax(np.abs(rest))])
        )
        out.append(
            Departure(
                signal.id,
                signal.equipment,
                float(healthy.time[first + onset]) - start,
                largest,
                threshold,
            )
        )
    return tuple(sorted(out, key=lambda departure: departure.time))


def _trailing_mean(values: Array, window: int = WINDOW) -> Array:
    """Mean of the last `window` rows; NaN only where the newest row is missing."""
    present = ~np.isnan(values)
    total = np.cumsum(np.where(present, values, 0.0), axis=0)
    count = np.cumsum(present, axis=0).astype(float)
    total[window:] = total[window:] - total[:-window]
    count[window:] = count[window:] - count[:-window]
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = total / count
    return np.where(present, mean, np.nan)


def _first_sustained(flags: Iterable[np.bool_], length: int) -> int | None:
    run = 0
    for index, flag in enumerate(flags):
        run = run + 1 if flag else 0
        if run == length:
            return index - length + 1
    return None
