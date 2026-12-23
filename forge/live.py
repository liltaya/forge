"""The live run: pacing, persistence and fan-out to browsers"""

from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

import numpy as np

from forge.actions import Action
from forge.alarms import AlarmEvent, AlarmMonitor
from forge.run import Run, Samples, finite
from forge.store import TelemetryStore

logger = logging.getLogger("forge.live")

TICK = 0.05  # s of wall time between frames
FLUSH_PERIOD = 1.0  # s of wall time between database writes
SNAPSHOT_PERIOD = 300  # s of simulated time
MAX_SPEED = 300.0  # times real time
QUEUE_LENGTH = 4  # frames a client may fall behind
IDLE_TIMEOUT = 120.0  # s without a client before the run pauses
MAX_PENDING = 20_000  # rows held while the database refuses writes, about 5 MB


class Subscriber:
    """A bounded queue. When it is full the oldest frame goes, never the newest."""

    def __init__(self) -> None:
        self._frames: deque[dict[str, Any]] = deque(maxlen=QUEUE_LENGTH)
        self._ready = asyncio.Event()
        self.dropped = 0

    def put(self, frame: dict[str, Any]) -> None:
        if len(self._frames) == QUEUE_LENGTH:
            self.dropped += 1
        self._frames.append(frame)
        self._ready.set()

    async def get(self) -> dict[str, Any]:
        while not self._frames:
            self._ready.clear()
            await self._ready.wait()
        return self._frames.popleft()


class LiveSession:
    """Owns the one interactive run. All methods belong to the event loop thread."""

    def __init__(self, store: TelemetryStore) -> None:
        self._store = store
        self._lock = asyncio.Lock()
        self._subscribers: set[Subscriber] = set()
        self._task: asyncio.Task[None] | None = None
        self._pending: list[Samples] = []
        self._pending_events: list[tuple[float, str, Any]] = []

        self.running = False
        self.speed = 1.0
        self.sequence = 0
        self.event_count = 0
        self.lag = 0.0
        self.session_id = 0
        self.name = ""
        self._run: Run
        self._alarms: AlarmMonitor
        self._latest: np.ndarray[Any, np.dtype[np.float64]]
        self._last_seen = time.monotonic()

    # ------------------------------------------------------------ lifecycle

    async def start(self) -> None:
        await self.reset(name="Live session")
        self.running = True
        self._task = asyncio.create_task(self._loop(), name="forge-live")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
        async with self._lock:
            await self._flush()

    async def reset(
        self,
        *,
        name: str,
        seed: int = 1,
        warm: bool = True,
        parameters: dict[str, float] | None = None,
    ) -> None:
        """Close the current session and begin a new one."""
        # The new run is prepared first, so a bad parameter leaves the old one alone.
        run = await asyncio.to_thread(Run, parameters, seed=seed, warm=warm)
        async with self._lock:
            if self.session_id:
                await self._flush()
            self.session_id = await asyncio.to_thread(
                self._store.create_session,
                name,
                seed=seed,
                warm=warm,
                parameters=run.parameters,
            )
            await asyncio.to_thread(self._store.apply_retention)
            self.name = name
            self._run = run
            self._alarms = AlarmMonitor(warm=warm)
            self.event_count = 0
            first = await asyncio.to_thread(run.advance, 0.1)
            self._latest = first.measured[-1]
            self._publish([])

    # ------------------------------------------------------------ commands

    async def set_running(self, running: bool) -> None:
        async with self._lock:
            self.running = running
            self._last_seen = time.monotonic()
            self._publish([])

    async def set_speed(self, speed: float) -> None:
        async with self._lock:
            self.speed = min(max(speed, 0.1), MAX_SPEED)
            self._publish([])

    async def step(self, seconds: float) -> None:
        async with self._lock:
            await self._advance(seconds)

    async def apply(self, action: Action) -> None:
        async with self._lock:
            self._run.apply(action)
            event = (self._run.time, "action", action.model_dump(mode="json"))
            self._pending_events.append(event)
            self._publish([event])

    async def waveform(self, machine: str, *, sample_rate: float, count: int) -> Any:
        async with self._lock:
            return await asyncio.to_thread(
                self._run.waveform, machine, sample_rate=sample_rate, count=count
            )

    # ------------------------------------------------------------ streaming

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[Subscriber]:
        subscriber = Subscriber()
        subscriber.put(self.frame([]))
        self._subscribers.add(subscriber)
        self._last_seen = time.monotonic()
        try:
            yield subscriber
        finally:
            self._subscribers.discard(subscriber)
            self._last_seen = time.monotonic()

    @property
    def clients(self) -> int:
        return len(self._subscribers)

    def frame(self, events: list[tuple[float, str, Any]]) -> dict[str, Any]:
        """The newest state. `event_count` lets a client notice missed events."""
        return {
            "type": "frame",
            "seq": self.sequence,
            "session": self.session_id,
            "t": self._run.time,
            "running": self.running,
            "speed": self.speed,
            "lag": round(self.lag, 3),
            "values": [finite(float(value)) for value in self._latest],
            "alarms": self._alarms.active(),
            "events": [
                {"t": t, "kind": kind, "data": data} for t, kind, data in events
            ],
            "event_count": self.event_count,
            "cell": self._run.view(),
        }

    def _publish(self, events: list[tuple[float, str, Any]]) -> None:
        self.sequence += 1
        self.event_count += len(events)
        if not self._subscribers:
            return
        frame = self.frame(events)
        for subscriber in self._subscribers:
            subscriber.put(frame)

    # ------------------------------------------------------------ the loop

    async def _loop(self) -> None:
        last_tick = time.monotonic()
        last_flush = last_tick
        while True:
            await asyncio.sleep(max(0.0, TICK - (time.monotonic() - last_tick)))
            now = time.monotonic()
            # After a stall, resume from now and do not race to catch up.
            elapsed, last_tick = min(now - last_tick, 4 * TICK), now
            try:
                async with self._lock:
                    if self.running and self._idle(now):
                        logger.info("pausing, no client for %.0f s", IDLE_TIMEOUT)
                        self.running = False
                    if self.running:
                        await self._advance(self.speed * elapsed)
                        self.lag = time.monotonic() - now
                    if now - last_flush >= FLUSH_PERIOD:
                        await self._flush()
                        last_flush = now
            except Exception:
                # A failed write must not end the simulation. The samples stay
                # pending and are written on the next attempt.
                logger.exception("live tick failed")
                last_flush = now
                if sum(len(part.time) for part in self._pending) > MAX_PENDING:
                    logger.error("pausing, telemetry cannot be stored")
                    self.running = False

    def _idle(self, now: float) -> bool:
        return not self._subscribers and now - self._last_seen > IDLE_TIMEOUT

    async def _advance(self, seconds: float) -> None:
        before = self._run.time
        samples = await asyncio.to_thread(self._run.advance, seconds)
        events: list[tuple[float, str, Any]] = []
        if len(samples.time):
            self._latest = samples.measured[-1]
            recorded = samples.every(1.0)
            if len(recorded.time):
                self._pending.append(recorded)
                for t, row in zip(recorded.time, recorded.measured, strict=True):
                    events.extend(
                        (event.time, "alarm", _alarm_data(event))
                        for event in self._alarms.update(float(t), row)
                    )
            self._pending_events.extend(events)
            if before // SNAPSHOT_PERIOD != self._run.time // SNAPSHOT_PERIOD:
                state = self._run.snapshot()
                await asyncio.to_thread(
                    self._store.save_snapshot, self.session_id, self._run.time, state
                )
        self._publish(events)

    async def _flush(self) -> None:
        pending, events = self._pending, self._pending_events
        if pending:
            joined = Samples(
                np.concatenate([part.time for part in pending]),
                np.concatenate([part.measured for part in pending]),
                np.concatenate([part.actual for part in pending]),
            )
            await asyncio.to_thread(self._store.append, self.session_id, joined)
            self._pending = []
        if events:
            await asyncio.to_thread(self._store.add_events, self.session_id, events)
            self._pending_events = []


def _alarm_data(event: AlarmEvent) -> dict[str, Any]:
    data = asdict(event)
    del data["time"]
    return data
