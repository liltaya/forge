"""Stored sessions: listing, series, events, energy and export"""

from __future__ import annotations

import asyncio
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi import Path as PathParameter
from fastapi.responses import StreamingResponse

from apps.api.dependencies import Live, Store
from apps.api.schemas.history import (
    EnergyResponse,
    EventResponse,
    SeriesResponse,
    SessionResponse,
)
from forge.energy import DEMAND_INTERVALS, EnergyReport, analyse
from forge.store import Series

router = APIRouter(prefix="/api/sessions", tags=["sessions"])

MAX_ID = 2**63 - 1  # largest integer SQLite can compare with
MAX_TIME = 10**9

SessionId = Annotated[int, PathParameter(ge=1, le=MAX_ID)]
SignalList = Annotated[
    str, Query(description="comma-separated signal ids", max_length=2000)
]


def _split(value: str) -> list[str]:
    names = (name.strip() for name in value.split(","))
    return list(dict.fromkeys(name for name in names if name))


# These run in FastAPI's thread pool because SQLite calls block. A missing session
# becomes a 404 in apps/api/main.py.


@router.get("", response_model=list[SessionResponse])
def list_sessions(
    store: Store, limit: Annotated[int, Query(ge=1, le=200)] = 50
) -> list[dict[str, Any]]:
    return store.list_sessions(limit)


@router.get("/{session_id}", response_model=SessionResponse)
def get_session(session_id: SessionId, store: Store) -> dict[str, Any]:
    return store.get_session(session_id)


@router.delete("/{session_id}", status_code=204)
def delete_session(session_id: SessionId, store: Store, live: Live) -> None:
    if session_id == live.session_id:
        raise HTTPException(
            status_code=409, detail="The live session cannot be deleted"
        )
    store.delete_session(session_id)


@router.get("/{session_id}/series", response_model=list[SeriesResponse])
def series(
    session_id: SessionId,
    store: Store,
    signals: SignalList,
    start: Annotated[int, Query(ge=0, le=MAX_TIME)] = 0,
    end: Annotated[int | None, Query(ge=0, le=MAX_TIME)] = None,
    max_points: Annotated[int, Query(ge=10, le=10000)] = 1500,
) -> list[Series]:
    session = store.get_session(session_id)
    last = end if end is not None else int(session["duration"])
    try:
        return store.query(
            session_id, _split(signals), start, max(last, start), max_points=max_points
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{session_id}/events", response_model=list[EventResponse])
def events(
    session_id: SessionId,
    store: Store,
    after: Annotated[int, Query(ge=0, le=MAX_ID)] = 0,
) -> list[dict[str, Any]]:
    return store.list_events(session_id, after=after)


@router.get("/{session_id}/energy", response_model=EnergyResponse)
async def energy(
    session_id: SessionId,
    store: Store,
    live: Live,
    interval: Annotated[int, Query(description="demand interval in seconds")] = 900,
) -> EnergyReport:
    if interval not in DEMAND_INTERVALS:
        raise HTTPException(
            status_code=422, detail=f"interval must be one of {DEMAND_INTERVALS}"
        )
    # The live session also gets what is not written yet, and the running minute.
    current, recent = await live.meter()
    readings = await asyncio.to_thread(store.list_meter_readings, session_id)
    if session_id == current:
        readings.extend(recent)
    return analyse(readings, interval)


@router.get("/{session_id}/export.{fmt}")
def export(
    session_id: SessionId,
    fmt: Literal["csv", "json"],
    store: Store,
    signals: SignalList = "",
) -> Response:
    names = _split(signals)
    try:
        # An error after the first byte could only cut the download short.
        store.check_export(session_id, names)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    chunks = (
        store.export_csv(session_id, names)
        if fmt == "csv"
        else store.export_json(session_id, names)
    )
    return StreamingResponse(
        chunks,
        media_type="text/csv" if fmt == "csv" else "application/json",
        headers={
            "Content-Disposition": f'attachment; filename="forge-session-{session_id}.{fmt}"'
        },
    )
