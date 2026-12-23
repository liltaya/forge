"""Stored sessions: listing, series, events and export"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse

from apps.api.dependencies import Live, Store
from apps.api.schemas.history import EventResponse, SeriesResponse, SessionResponse
from apps.api.security import require_local_request
from forge.store import Series, SessionNotFoundError

router = APIRouter(
    prefix="/api/sessions",
    tags=["sessions"],
    dependencies=[Depends(require_local_request)],
)

SignalList = Annotated[
    str, Query(description="comma-separated signal ids", max_length=2000)
]


def _split(value: str) -> list[str]:
    return [name.strip() for name in value.split(",") if name.strip()]


# These run in FastAPI's thread pool because SQLite calls block.


@router.get("", response_model=list[SessionResponse])
def list_sessions(
    store: Store, limit: Annotated[int, Query(ge=1, le=200)] = 50
) -> list[dict[str, Any]]:
    return store.list_sessions(limit)


@router.get("/{session_id}", response_model=SessionResponse)
def get_session(session_id: int, store: Store) -> dict[str, Any]:
    try:
        return store.get_session(session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc


@router.delete("/{session_id}", status_code=204)
def delete_session(session_id: int, store: Store, live: Live) -> None:
    if session_id == live.session_id:
        raise HTTPException(
            status_code=409, detail="The live session cannot be deleted"
        )
    try:
        store.delete_session(session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc


@router.get("/{session_id}/series", response_model=list[SeriesResponse])
def series(
    session_id: int,
    store: Store,
    signals: SignalList,
    start: Annotated[int, Query(ge=0)] = 0,
    end: Annotated[int | None, Query(ge=0)] = None,
    max_points: Annotated[int, Query(ge=10, le=10000)] = 1500,
) -> list[Series]:
    try:
        session = store.get_session(session_id)
        last = end if end is not None else int(session["duration"])
        return store.query(
            session_id, _split(signals), start, max(last, start), max_points=max_points
        )
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{session_id}/events", response_model=list[EventResponse])
def events(
    session_id: int, store: Store, after: Annotated[int, Query(ge=0)] = 0
) -> list[dict[str, Any]]:
    try:
        return store.list_events(session_id, after=after)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc


@router.get("/{session_id}/export.{fmt}")
def export(
    session_id: int, fmt: Literal["csv", "json"], store: Store, signals: SignalList = ""
) -> Response:
    try:
        # Building the generator checks the arguments before the first byte is sent.
        names = _split(signals)
        store.check_export(session_id, names)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc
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
