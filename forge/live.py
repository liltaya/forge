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
from forge.energy import METER_PERIOD, Reading
from forge.run import STEP, Run, Samples, finite
from forge.store import TelemetryStore

logger = logging.getLogger("forge.live")

TICK = 0.05  # s of wall time between frames
FLUSH_PERIOD = 1.0  # s of wall time between database writes
MAX_SPEED = 300.0  # times real time
QUEUE_LENGTH = 4  # frames a client may fall behind
IDLE_TIMEOUT = 120.0  # s without a client before the run pauses
MAX_PENDING = 20_000  # rows held while the database refuses writes, about 10 MB
MAX_DURATION = 86400.0  # s of simulated time in one session, about 70 MB
MAX_CLIENTS = 8


class SessionFullError(RuntimeError):
    """The session has reached MAX_DURATION."""


class TooManyClientsError(RuntimeError):
    """MAX_CLIENTS are already connected."""


class Subscriber:
    """A bounded queue. When it is full the oldest frame goes, never the newest."""

    def __init__(self) -> None:
        self._frames: deque[dict[str, Any]] = deque(maxlen=QUEUE_LENGTH)
        self._ready = asyncio.Event()

    def put(self, frame: dict[str, Any]) -> None:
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
        self._pending_meter: list[Reading] = []

        self.running = False
        self.speed = 1.0
        self.problem: str | None = None  # why the run paused by itself
        self.event_count = 0
        self.lag = 0.0
        self._owed = 0.0  # s of simulated time shorter than one step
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
        # With the lock held the loop is between ticks, so no engine call or write is
        # abandoned in a thread.
        async with self._lock:
            if self._task:
                self._task.cancel()
            if self.session_id:  # not after a start that failed
                self._pending_meter.append(self._run.meter())
            await self._flush()
        if self._task:
            await asyncio.gather(self._task, return_exceptions=True)

    async def reset(
        self,
        *,
        name: str,
        seed: int = 1,
        warm: bool = True,
        parameters: dict[str, float] | None = None,
    ) -> None:
        """Close the current session and begin a new one."""
        # Prepared first, so a bad parameter leaves the current session untouched.
        run = await asyncio.to_thread(Run, parameters, seed=seed, warm=warm)
        async with self._lock:
            if self.session_id:
                # Closing reading for the unfinished minute.
                self._pending_meter.append(self._run.meter())
                await self._flush()
            opening = run.meter()
            first = await asyncio.to_thread(run.advance, 0.1)
            session_id = await asyncio.to_thread(
                self._store.create_session,
                name,
                seed=seed,
                warm=warm,
                parameters=run.parameters,
            )
            # Nothing below can fail, so the switch is atomic.
            self.session_id = session_id
            self.name = name
            self.problem = None
            self.event_count = 0
            self._run = run
            self._alarms = AlarmMonitor(warm=warm)
            self._latest = first.measured[-1]
            self._owed = 0.0
            self._pending_meter.append(opening)
            self._publish([])

    # ------------------------------------------------------------ commands

    async def set_running(self, running: bool) -> None:
        async with self._lock:
            self.running = running
            self.problem = None
            self._last_seen = time.monotonic()
            self._publish([])

    async def set_speed(self, speed: float) -> None:
        async with self._lock:
            self.speed = min(max(speed, 0.1), MAX_SPEED)
            self._publish([])

    async def step(self, seconds: float) -> None:
        async with self._lock:
            if self.full:
                raise SessionFullError
            await self._advance(seconds)

    async def apply(self, action: Action) -> None:
        async with self._lock:
            self._run.apply(action)
            event = (self._run.time, "action", action.model_dump(mode="json"))
            self._pending_events.append(event)
            self._publish([event])

    async def meter(self) -> tuple[int, list[Reading]]:
        """The session, and its readings that are not stored yet, ending with now."""
        async with self._lock:
            return self.session_id, [*self._pending_meter, self._run.meter()]

    async def waveform(self, machine: str, *, sample_rate: float, count: int) -> Any:
        async with self._lock:
            return await asyncio.to_thread(
                self._run.waveform, machine, sample_rate=sample_rate, count=count
            )

    # ------------------------------------------------------------ streaming

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[Subscriber]:
        subscriber = Subscriber()
        async with self._lock:
            if len(self._subscribers) >= MAX_CLIENTS:
                raise TooManyClientsError
            subscriber.put(self.frame([]))
            self._subscribers.add(subscriber)
        self._last_seen = time.monotonic()
        try:
            yield subscriber
        finally:
            self._subscribers.discard(subscriber)
            self._last_seen = time.monotonic()

    @property
    def full(self) -> bool:
        return self._run.time >= MAX_DURATION

    @property
    def clients(self) -> int:
        return len(self._subscribers)

    async def state(self) -> dict[str, Any]:
        async with self._lock:
            return self.frame([])

    def frame(self, events: list[tuple[float, str, Any]]) -> dict[str, Any]:
        """The newest state. `event_count` lets a client notice missed events."""
        return {
            "type": "frame",
            "session": self.session_id,
            "t": self._run.time,
            "running": self.running,
            "speed": self.speed,
            "full": self.full,
            "problem": self.problem,
            "values": [finite(float(value)) for value in self._latest],
            "alarms": self._alarms.active(),
            "events": [
                {"t": t, "kind": kind, "data": data} for t, kind, data in events
            ],
            "event_count": self.event_count,
            "cell": self._run.view(),
        }

    def _publish(self, events: list[tuple[float, str, Any]]) -> None:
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
            # Do not catch up after a stall.
            elapsed, last_tick = min(now - last_tick, 4 * TICK), now
            try:
                async with self._lock:
                    if self.running and self._idle(now):
                        logger.info("pausing, no client for %.0f s", IDLE_TIMEOUT)
                        self.running = False
                    if self.running and self.full:
                        logger.info("pausing, the session is full")
                        self.running = False
                        self._publish([])
                    if self.running:
                        # Whole steps only; the rest waits for the next tick.
                        self._owed += self.speed * elapsed
                        steps = int(self._owed / STEP)
                        self._owed -= steps * STEP
                        await self._advance(steps * STEP)
                        self.lag = time.monotonic() - now
                    if now - last_flush >= FLUSH_PERIOD:
                        await self._flush()
                        last_flush = now
                        if self.problem:
                            self.problem = None
                            self._publish([])
            except Exception:
                # Samples stay pending and are written on the next attempt.
                logger.exception("live tick failed")
                last_flush = now
                waiting = sum(len(part.time) for part in self._pending)
                if waiting > MAX_PENDING and not self.problem:
                    logger.error("pausing, telemetry cannot be stored")
                    self.running = False
                    self.problem = "Readings cannot be stored, so the run has paused"
                    self._publish([])

    def _idle(self, now: float) -> bool:
        return not self._subscribers and now - self._last_seen > IDLE_TIMEOUT

    async def _advance(self, seconds: float) -> None:
        """Run forward, stopping at every whole minute to read the energy meter."""
        events: list[tuple[float, str, Any]] = []
        target = self._run.time + seconds
        # Less than half a step rounds to zero steps.
        while (remaining := target - self._run.time) >= STEP / 2:
            minute = (self._run.time + STEP / 2) // METER_PERIOD + 1
            to_reading = minute * METER_PERIOD - self._run.time
            samples = await asyncio.to_thread(
                self._run.advance, min(remaining, to_reading)
            )
            # Decided from the actual stop: the engine rounds to whole steps and can
            # reach a minute that `to_reading` just misses.
            now = self._run.time
            if abs(now - round(now / METER_PERIOD) * METER_PERIOD) < STEP / 2:
                self._pending_meter.append(self._run.meter())
            if not len(samples.time):
                continue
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
        if meter := self._pending_meter:
            await asyncio.to_thread(
                self._store.add_meter_readings, self.session_id, meter
            )
            self._pending_meter = []


def _alarm_data(event: AlarmEvent) -> dict[str, Any]:
    data = asdict(event)
    del data["time"]
    return data
