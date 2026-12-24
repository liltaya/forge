"""Control and streaming of the live run"""

from __future__ import annotations

import asyncio
import contextlib
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, WebSocket
from starlette.websockets import WebSocketDisconnect

from forge.actions import Action
from forge.api.dependencies import Live
from forge.api.schemas.live import ResetRequest, RunRequest, SpeedRequest, StepRequest
from forge.api.security import require_local_request
from forge.live import SessionFullError, Subscriber, TooManyClientsError
from forge.registry import MACHINES
from forge.spectrum import amplitude_spectrum

router = APIRouter(prefix="/api/live", tags=["live"])


@router.get("")
async def state(live: Live) -> dict[str, Any]:
    return await live.state()


@router.post("/run", status_code=204)
async def run(body: RunRequest, live: Live) -> None:
    await live.set_running(body.running)


@router.post("/speed", status_code=204)
async def speed(body: SpeedRequest, live: Live) -> None:
    await live.set_speed(body.speed)


@router.post("/step", status_code=204)
async def step(body: StepRequest, live: Live) -> None:
    try:
        await live.step(body.seconds)
    except SessionFullError as exc:
        raise HTTPException(
            status_code=409, detail="The session is full, start a new one"
        ) from exc


@router.post("/reset")
async def reset(body: ResetRequest, live: Live) -> dict[str, int]:
    try:
        await live.reset(
            name=body.name, seed=body.seed, warm=body.warm, parameters=body.parameters
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"session": live.session_id}


@router.post("/actions", status_code=204)
async def act(action: Annotated[Action, Body()], live: Live) -> None:
    try:
        await live.apply(action)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/spectrum")
async def spectrum(
    live: Live,
    machine: str,
    sample_rate: Annotated[float, Query(ge=8000, le=51200)] = 12800,
    count: Annotated[int, Query(ge=1024, le=65536)] = 8192,
) -> dict[str, Any]:
    """Velocity spectrum of one motor in mm/s, from a synthesised waveform."""
    if machine not in MACHINES:
        raise HTTPException(status_code=404, detail=f"unknown motor: {machine}")
    wave = 1000 * await live.waveform(machine, sample_rate=sample_rate, count=count)
    result = amplitude_spectrum(wave, sample_rate)
    return {
        "machine": machine,
        "frequency": result.frequency.round(3).tolist(),
        "amplitude": result.amplitude.round(5).tolist(),
    }


@router.websocket("/stream", dependencies=[Depends(require_local_request)])
async def stream(websocket: WebSocket, live: Live) -> None:
    """Push frames until the client leaves. Anything the client sends is refused."""
    try:
        async with live.subscribe() as subscriber:
            await websocket.accept()
            await _relay(websocket, subscriber)
    except TooManyClientsError:
        await websocket.close(code=1013, reason="Too many clients")
        return
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await websocket.close(code=1008, reason="This socket only sends")


async def _relay(websocket: WebSocket, subscriber: Subscriber) -> None:
    sender = asyncio.create_task(_send(websocket, subscriber))
    receiver = asyncio.create_task(websocket.receive())
    _, unfinished = await asyncio.wait(
        {sender, receiver}, return_when=asyncio.FIRST_COMPLETED
    )
    for task in unfinished:
        task.cancel()
    # wait() does not swallow a cancellation of this handler, gather() can.
    done, _ = await asyncio.wait({sender, receiver})
    for task in done:
        if not task.cancelled():
            task.exception()  # a closed socket is the normal way to end


async def _send(websocket: WebSocket, subscriber: Subscriber) -> None:
    while True:
        await websocket.send_json(await subscriber.get())
