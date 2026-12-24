"""Shared resources handed to the routers"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from forge.live import LiveSession
from forge.store import TelemetryStore


def get_live(connection: HTTPConnection) -> LiveSession:
    live: LiveSession = connection.app.state.live
    return live


def get_store(connection: HTTPConnection) -> TelemetryStore:
    store: TelemetryStore = connection.app.state.store
    return store


Live = Annotated[LiveSession, Depends(get_live)]
Store = Annotated[TelemetryStore, Depends(get_store)]
