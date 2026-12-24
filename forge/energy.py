"""Energy analytics from the engine's own counters

The engine integrates the electrical power of every consumer and the heat flows of
the cell as states of the model. A meter reading is a copy of those counters. All
numbers here are differences of readings, so they are exact averages over their
interval, the way a utility meter measures demand. Nothing is integrated from the
sampled power signals.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

METER_PERIOD = 60.0  # s between stored readings
DEMAND_INTERVALS = (60, 300, 900)  # s, every one a multiple of the meter period
CONSUMERS = ("HPU-301", "P-401", "CV-101", "CT-401", "robots")
HEAT_PATHS = ("billet_heat", "forming_work", "rejected_heat")
JOULES_PER_KWH = 3.6e6

Reading = tuple[float, dict[str, float]]
"""Simulated time, and cumulative joules per counter plus the finished parts."""


@dataclass(frozen=True, slots=True)
class Interval:
    start: float
    end: float
    energy_kwh: float
    demand_kw: float
    parts: int
    complete: bool


@dataclass(frozen=True, slots=True)
class EnergyReport:
    start: float
    end: float
    interval: int
    energy_kwh: float
    consumers: dict[str, float]
    parts: int
    energy_per_part_wh: float | None
    average_kw: float | None
    peak_kw: float | None
    peak_start: float | None
    load_factor: float | None  # mean demand of the complete intervals over the peak
    balance: dict[str, float]
    intervals: list[Interval]


def analyse(readings: Sequence[Reading], interval: int) -> EnergyReport:
    """Totals, demand per interval and the energy balance between two readings.

    The peak is the highest demand of a complete interval. An interval that the
    session did not finish is reported and left out of the peak, because a short
    average is not comparable with a full one. The load factor leaves it out as
    well, so that it cannot exceed one.

    A reading that lacks a counter, from a version that counted something else, is
    ignored.
    """
    if interval not in DEMAND_INTERVALS:
        raise ValueError(f"interval must be one of {DEMAND_INTERVALS}")
    # Two readings of the same instant are the same reading.
    needed = {*CONSUMERS, *HEAT_PATHS, "parts"}
    usable = [reading for reading in readings if needed <= reading[1].keys()]
    ordered = list(dict(sorted(usable, key=lambda reading: reading[0])).items())
    if len(ordered) < 2:
        start = ordered[0][0] if ordered else 0.0
        return EnergyReport(
            start, start, interval, 0.0, dict.fromkeys(CONSUMERS, 0.0), 0,
            None, None, None, None, None, {}, [],
        )  # fmt: skip

    times = np.array([time for time, _ in ordered])
    (start, first), (end, last) = ordered[0], ordered[-1]
    electrical = np.array(
        [sum(counters[name] for name in CONSUMERS) for _, counters in ordered]
    )
    parts = np.array([counters["parts"] for _, counters in ordered])

    consumers = {
        name: (last[name] - first[name]) / JOULES_PER_KWH for name in CONSUMERS
    }
    energy = sum(consumers.values())
    made = round(last["parts"] - first["parts"])
    average = energy * 3600.0 / (end - start)

    # Readings lie on whole minutes, so every boundary is a reading. Interpolation
    # only matters if one was lost.
    edges = (
        np.arange(np.floor(start / interval), np.ceil(end / interval) + 1) * interval
    )
    edges = np.clip(edges, start, end)
    edges = edges[np.concatenate(([True], np.diff(edges) > 1e-6))]
    joules = np.interp(edges, times, electrical)
    # Rounded before the difference, so the intervals add up to the total.
    counted = np.round(np.interp(edges, times, parts))
    intervals = [
        Interval(
            start=float(a),
            end=float(b),
            energy_kwh=float(e) / JOULES_PER_KWH,
            demand_kw=float(e) / float(b - a) / 1000.0,
            parts=round(float(n)),
            complete=bool(b - a > interval - 1e-6),
        )
        for a, b, e, n in zip(
            edges[:-1], edges[1:], np.diff(joules), np.diff(counted), strict=True
        )
    ]

    complete = [one for one in intervals if one.complete]
    peak = max(complete, key=lambda one: one.demand_kw, default=None)
    load_factor = None
    if peak and peak.demand_kw > 0:
        mean_demand = sum(one.demand_kw for one in complete) / len(complete)
        load_factor = mean_demand / peak.demand_kw

    def moved(name: str) -> float:
        return (last[name] - first[name]) / JOULES_PER_KWH

    balance = {
        "electrical": energy,
        "billet_heat": moved("billet_heat"),
        "forming_work": moved("forming_work"),
        "to_air": moved("rejected_heat"),
    }
    balance["stored"] = (
        balance["electrical"]
        + balance["billet_heat"]
        - balance["forming_work"]
        - balance["to_air"]
    )

    return EnergyReport(
        start=start,
        end=end,
        interval=interval,
        energy_kwh=energy,
        consumers=consumers,
        parts=made,
        energy_per_part_wh=1000.0 * energy / made if made else None,
        average_kw=average,
        peak_kw=peak.demand_kw if peak else None,
        peak_start=peak.start if peak else None,
        load_factor=load_factor,
        balance=balance,
        intervals=intervals,
    )
