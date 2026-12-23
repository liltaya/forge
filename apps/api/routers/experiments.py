"""Scenario runs next to a healthy twin"""

from __future__ import annotations

import asyncio

import numpy as np
from fastapi import APIRouter, Depends, HTTPException

from apps.api.schemas.history import (
    DepartureResponse,
    ExperimentResponse,
    RunResponse,
)
from apps.api.security import require_local_request
from forge.actions import Scenario
from forge.experiment import Result, as_dict, compare
from forge.registry import SIGNALS
from forge.run import finite

MAX_POINTS = 720

router = APIRouter(
    prefix="/api/experiments",
    tags=["experiments"],
    dependencies=[Depends(require_local_request)],
)

# A run uses two cores for several seconds, so one at a time is enough.
_busy = asyncio.Lock()


@router.post("", response_model=ExperimentResponse)
async def run_experiment(scenario: Scenario) -> ExperimentResponse:
    if _busy.locked():
        raise HTTPException(status_code=429, detail="Another experiment is running")
    async with _busy:
        try:
            baseline, variant, departures = await asyncio.to_thread(compare, scenario)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    stride = max(1, -(-len(baseline.samples.time) // MAX_POINTS))
    return ExperimentResponse(
        t=[float(t) for t in baseline.samples.time[::stride]],
        baseline=_response(baseline, stride),
        variant=_response(variant, stride),
        propagation=[
            DepartureResponse.model_validate(departure, from_attributes=True)
            for departure in departures
        ],
    )


def _response(result: Result, stride: int) -> RunResponse:
    """Thin each signal by averaging, so short press cycles do not alias."""
    measured = result.samples.measured
    starts = np.arange(0, len(measured), stride)
    present = ~np.isnan(measured)
    total = np.add.reduceat(np.where(present, measured, 0.0), starts, axis=0)
    count = np.add.reduceat(present, starts, axis=0, dtype=float)
    with np.errstate(invalid="ignore"):
        mean = total / count
    return RunResponse(
        summary=result.summary,
        alarms=[as_dict(alarm) for alarm in result.alarms],
        values={
            signal.id: [finite(round(float(value), 4)) for value in mean[:, index]]
            for index, signal in enumerate(SIGNALS)
        },
    )
