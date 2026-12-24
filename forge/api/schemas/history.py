"""Responses for stored sessions and experiments"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel


class SessionResponse(BaseModel):
    id: int
    name: str
    created_at: datetime
    seed: int
    warm: bool
    parameters: dict[str, float]
    engine_version: str
    duration: float
    raw_kept: bool


class SeriesResponse(BaseModel):
    signal: str
    unit: str
    width: int
    t: list[int]
    minimum: list[float | None]
    mean: list[float | None]
    maximum: list[float | None]


class EventResponse(BaseModel):
    id: int
    t: float
    kind: str
    data: dict[str, Any]


class IntervalResponse(BaseModel):
    start: float
    end: float
    energy_kwh: float
    demand_kw: float
    parts: int
    complete: bool


class EnergyResponse(BaseModel):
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
    load_factor: float | None
    balance: dict[str, float]
    intervals: list[IntervalResponse]


class DepartureResponse(BaseModel):
    signal: str
    equipment: str
    time: float
    change: float | None
    threshold: float


class RunResponse(BaseModel):
    summary: dict[str, float]
    alarms: list[dict[str, Any]]
    values: dict[str, list[float | None]]


class ExperimentResponse(BaseModel):
    t: list[float]
    baseline: RunResponse
    variant: RunResponse
    propagation: list[DepartureResponse]
