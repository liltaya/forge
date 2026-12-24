"""Live control, streaming, reconnection and backpressure"""

from __future__ import annotations

import asyncio
import contextlib
import math
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from forge import live as live_module
from forge.actions import InjectFault, ResetTrips
from forge.live import QUEUE_LENGTH, LiveSession, Subscriber
from forge.registry import SIGNAL_INDEX, SIGNALS
from forge.store import TelemetryStore

STREAM = "ws://127.0.0.1:8000/api/live/stream"


def pause(client: TestClient) -> None:
    assert client.post("/api/live/run", json={"running": False}).status_code == 204


def test_the_run_advances_and_streams(client: TestClient) -> None:
    client.post("/api/live/speed", json={"speed": 20})
    with client.websocket_connect(STREAM) as socket:
        frames = [socket.receive_json() for _ in range(12)]
    times = [frame["t"] for frame in frames]
    assert times == sorted(times) and times[-1] > times[0]
    assert len(frames[-1]["values"]) == len(SIGNALS)


def test_step_moves_exactly_that_far(client: TestClient) -> None:
    pause(client)
    before = client.get("/api/live").json()["t"]
    client.post("/api/live/step", json={"seconds": 7.5})
    assert client.get("/api/live").json()["t"] == pytest.approx(before + 7.5)


def test_reconnecting_client_can_fill_the_gap(client: TestClient) -> None:
    pause(client)
    with client.websocket_connect(STREAM) as socket:
        seen = socket.receive_json()
    client.post(
        "/api/live/actions",
        json={"type": "fault", "kind": "rotor_unbalance", "target": "M-401", "ramp": 0},
    )
    client.post("/api/live/step", json={"seconds": 60})
    time.sleep(1.3)  # one flush period

    with client.websocket_connect(STREAM) as socket:
        now = socket.receive_json()
    assert now["event_count"] > seen["event_count"]
    assert now["alarms"]["P-401.vibration"] in ("warning", "alarm")

    session = now["session"]
    [series] = client.get(
        f"/api/sessions/{session}/series", params={"signals": "P-401.vibration"}
    ).json()
    recorded = [t for t in series["t"] if t > seen["t"]]
    assert recorded == list(range(recorded[0], int(now["t"]) + 1))
    kinds = [
        event["kind"] for event in client.get(f"/api/sessions/{session}/events").json()
    ]
    assert kinds[0] == "action" and "alarm" in kinds


def test_control_requests_are_validated(client: TestClient) -> None:
    cases: list[tuple[str, dict[str, Any]]] = [
        ("speed", {"speed": 1e6}),
        ("speed", {"speed": "fast"}),
        ("actions", {"type": "fault", "kind": "sensor_drift", "target": "P-999.flow"}),
        ("step", {"seconds": 1e9}),
        ("actions", {"type": "controls", "pump_speed": 9}),
        (
            "actions",
            {"type": "fault", "kind": "sensor_drift", "target": "CELL.throughput"},
        ),
        ("actions", {"type": "launch"}),
        ("reset", {"name": "x", "parameters": {"nope": 1}}),
        ("reset", {"name": "x", "parameters": {"loop.resistance": 1e12}}),
    ]
    session = client.get("/api/live").json()["session"]
    nan = client.post(
        "/api/live/speed",
        content='{"speed": NaN}',
        headers={"content-type": "application/json"},
    )
    assert nan.status_code == 422
    for path, body in cases:
        assert client.post(f"/api/live/{path}", json=body).status_code == 422, (
            path,
            body,
        )
    assert client.get("/api/live").json()["session"] == session


def test_reset_starts_a_new_session(client: TestClient) -> None:
    old = client.get("/api/live").json()["session"]
    new = client.post(
        "/api/live/reset",
        json={
            "name": "Narrow pipe",
            "parameters": {"loop.resistance": 1.2e7},
            "warm": False,
        },
    ).json()["session"]
    assert new != old
    stored = client.get(f"/api/sessions/{new}").json()
    assert stored["name"] == "Narrow pipe"
    assert stored["parameters"] == {"loop.resistance": 1.2e7}


def test_spectrum_is_in_millimetres_per_second(client: TestClient) -> None:
    pause(client)
    body = client.get("/api/live/spectrum", params={"machine": "M-401"}).json()
    frame = client.get("/api/live").json()
    # Line powers add up to the level that the vibration sensor reports.
    level = math.sqrt(sum(a * a for a in body["amplitude"]) / 1.5)
    assert level == pytest.approx(
        frame["values"][SIGNAL_INDEX["P-401.vibration"]], rel=0.2
    )
    assert (
        client.get("/api/live/spectrum", params={"machine": "M-1"}).status_code == 404
    )


def test_slow_subscriber_is_bounded_and_keeps_the_newest() -> None:
    subscriber = Subscriber()
    for i in range(1000):
        subscriber.put({"t": i})

    async def drain() -> list[int]:
        return [(await subscriber.get())["t"] for _ in range(QUEUE_LENGTH)]

    assert asyncio.run(drain()) == [996, 997, 998, 999]


def test_failed_writes_are_retried(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = TelemetryStore(tmp_path / "flaky.db")
    append = store.append
    failures = iter([True, True])

    def flaky(*args: Any) -> None:
        if next(failures, False):
            raise OSError("disk full")
        append(*args)

    monkeypatch.setattr(store, "append", flaky)

    async def scenario() -> tuple[int, float]:
        live = LiveSession(store)
        await live.start()
        await live.set_speed(50)
        await asyncio.sleep(4.0)
        await live.apply(InjectFault(kind="hydraulic_leak"))
        await live.stop()
        return live.session_id, live.frame([])["t"]

    session, end = asyncio.run(scenario())
    [series] = store.query(session, ["T-401.temp"], 0, int(end))
    assert end > 100
    assert series.t == list(range(series.t[0], int(end) + 1)), "a second is missing"
    store.close()


def test_values_match_the_signal_order(client: TestClient) -> None:
    pause(client)
    frame = client.get("/api/live").json()
    ambient = frame["values"][SIGNAL_INDEX["CELL.ambient_temp"]]
    assert 18 < ambient < 26


def test_alarms_arrive_in_the_stream_and_are_counted(client: TestClient) -> None:
    pause(client)
    with client.websocket_connect(STREAM) as socket:
        socket.receive_json()
        client.post(
            "/api/live/actions",
            json={
                "type": "fault",
                "kind": "rotor_unbalance",
                "target": "M-401",
                "ramp": 0,
            },
        )
        client.post("/api/live/step", json={"seconds": 20})
        frames = [socket.receive_json() for _ in range(2)]
    events = [event for frame in frames for event in frame["events"]]
    assert [event["kind"] for event in events][:2] == ["action", "alarm"]
    assert events[1]["data"]["signal"] == "P-401.vibration"
    assert frames[-1]["event_count"] == len(events)


@pytest.fixture
def quick_store(tmp_path: Path) -> Iterator[TelemetryStore]:
    store = TelemetryStore(tmp_path / "live.db")
    yield store
    store.close()


def test_the_run_pauses_when_nobody_watches(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_module, "IDLE_TIMEOUT", 0.3)

    async def scenario() -> tuple[bool, bool]:
        live = LiveSession(quick_store)
        await live.start()
        async with live.subscribe():
            await asyncio.sleep(0.8)
            watched = live.running
        await asyncio.sleep(0.8)
        unwatched = live.running
        await live.stop()
        return watched, unwatched

    assert asyncio.run(scenario()) == (True, False)


def test_a_full_session_stops(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_module, "MAX_DURATION", 20.0)

    async def scenario() -> dict[str, Any]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_speed(100)
        await asyncio.sleep(0.8)
        frame = await live.state()
        await live.stop()
        return frame

    frame = asyncio.run(scenario())
    assert frame["full"] and not frame["running"]
    assert 20 <= frame["t"] < 45


def test_a_full_session_takes_no_more_steps(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pause(client)
    now = client.get("/api/live").json()["t"]
    monkeypatch.setattr(live_module, "MAX_DURATION", now + 5)
    assert client.post("/api/live/step", json={"seconds": 10}).status_code == 204
    assert client.post("/api/live/step", json={"seconds": 10}).status_code == 409
    assert client.get("/api/live").json()["t"] == pytest.approx(now + 10)


def test_only_a_few_clients_can_stream(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_module, "MAX_CLIENTS", 1)
    with client.websocket_connect(STREAM) as first:
        first.receive_json()
        with (
            pytest.raises(WebSocketDisconnect) as refused,
            client.websocket_connect(STREAM),
        ):
            pass
        assert refused.value.code in (1013, 1006)
        first.receive_json()


def test_the_run_pauses_when_storage_stays_broken(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_module, "MAX_PENDING", 50)

    def broken(*_: Any) -> None:
        raise OSError("disk full")

    async def newest(subscriber: Subscriber) -> dict[str, Any]:
        """The last frame a client was sent, once no more arrive."""
        frame: dict[str, Any] = {}
        with contextlib.suppress(TimeoutError):
            while True:
                frame = await asyncio.wait_for(subscriber.get(), 1.5)
        return frame

    async def scenario() -> tuple[dict[str, Any], dict[str, Any]]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_speed(100)
        async with live.subscribe() as subscriber:
            with monkeypatch.context() as patch:
                patch.setattr(quick_store, "append", broken)
                stopped = await newest(subscriber)
            recovered = await newest(subscriber)
        await live.stop()
        return stopped, recovered

    stopped, recovered = asyncio.run(scenario())
    # The client is told, or it would show a frozen cell as running.
    assert not stopped["running"] and "stored" in stopped["problem"]
    # Nothing was lost, and the run waits for the user.
    assert recovered["problem"] is None and not recovered["running"]
    end = int(recovered["t"])
    [series] = quick_store.query(recovered["session"], ["CELL.power"], 0, end)
    assert series.t == list(range(1, end + 1))


def test_shutdown_stores_everything_once(quick_store: TelemetryStore) -> None:
    async def scenario() -> tuple[int, float]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_speed(300)
        for _ in range(4):
            await asyncio.sleep(0.15)
            await live.apply(ResetTrips())
        await live.stop()
        return live.session_id, live.frame([])["t"]

    session, end = asyncio.run(scenario())
    [series] = quick_store.query(session, ["CELL.power"], 0, int(end))
    assert series.t == list(range(series.t[0], int(end) + 1))
    actions = [e for e in quick_store.list_events(session) if e["kind"] == "action"]
    assert len(actions) == 4


def test_a_failed_reset_keeps_the_old_session(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def scenario() -> tuple[int, int, float]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_running(False)
        await live.step(30)
        before = live.session_id
        monkeypatch.setattr(quick_store, "_apply_retention", _refuse)
        with pytest.raises(OSError):
            await live.reset(name="next")
        await live.step(30)
        await live.stop()
        return before, live.session_id, live.frame([])["t"]

    before, after, end = asyncio.run(scenario())
    assert before == after and end > 60
    assert [row["id"] for row in quick_store.list_sessions()] == [before]
    [series] = quick_store.query(before, ["CELL.power"], 0, 100)
    assert series.t == list(range(1, int(end) + 1))


def test_a_cold_session_starts_without_alarms(client: TestClient) -> None:
    client.post("/api/live/reset", json={"name": "cold", "warm": False})
    pause(client)
    client.post("/api/live/step", json={"seconds": 30})
    frame = client.get("/api/live").json()
    # Flow and pressure are still low. That is a start-up and not a fault.
    assert frame["values"][SIGNAL_INDEX["HPU-301.oil_temp"]] < 30
    assert frame["alarms"] == {}
    assert frame["event_count"] == 0


def test_the_idle_clock_starts_when_the_last_client_leaves(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_module, "IDLE_TIMEOUT", 1.0)

    async def scenario() -> tuple[bool, bool]:
        live = LiveSession(quick_store)
        await live.start()
        async with live.subscribe():
            await asyncio.sleep(1.5)  # longer than the limit
        await asyncio.sleep(0.4)
        soon = live.running
        await asyncio.sleep(1.2)
        later = live.running
        await live.stop()
        return soon, later

    assert asyncio.run(scenario()) == (True, False)


def test_a_stalled_loop_skips_the_time_it_lost(
    quick_store: TelemetryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def scenario() -> tuple[float, float]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_speed(10)
        await asyncio.sleep(0.3)
        before = (await live.state())["t"]
        time.sleep(2.0)  # noqa: ASYNC251, the hang is the point
        await asyncio.sleep(0.3)
        after = (await live.state())["t"]
        lag = live.lag
        await live.stop()
        return after - before, lag

    moved, lag = asyncio.run(scenario())
    # At most four ticks of the lost two seconds, and what ran since.
    assert moved < 10
    assert 0 < lag < 1


def test_slow_speeds_do_not_run_fast(quick_store: TelemetryStore) -> None:
    async def scenario() -> tuple[float, float]:
        live = LiveSession(quick_store)
        await live.start()
        await live.set_speed(0.1)
        start, clock = (await live.state())["t"], time.monotonic()
        await asyncio.sleep(3.0)
        end, elapsed = (await live.state())["t"], time.monotonic() - clock
        await live.stop()
        return end - start, elapsed

    simulated, elapsed = asyncio.run(scenario())
    assert simulated == pytest.approx(0.1 * elapsed, rel=0.1)


def test_the_meter_survives_a_failed_write_and_closes_on_stop(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def scenario() -> tuple[list[float], list[float]]:
        store = TelemetryStore(tmp_path / "meter.db")
        live = LiveSession(store)
        # No background loop, so nothing is written unless this test asks for it.
        await live.reset(name="meter")
        await live.step(90)
        session = live.session_id

        write = store.add_meter_readings
        with monkeypatch.context() as patch:
            patch.setattr(store, "add_meter_readings", _refuse)
            await live.step(1)
            with pytest.raises(OSError):
                await live._flush()
        monkeypatch.setattr(store, "add_meter_readings", write)
        await live._flush()
        kept = [t for t, _ in store.list_meter_readings(session)]

        await live.stop()
        closed = [t for t, _ in store.list_meter_readings(session)]
        store.close()
        return kept, closed

    kept, closed = asyncio.run(scenario())
    assert kept == [0.0, 60.0]
    assert closed == [0.0, 60.0, 91.1]


def test_stop_after_a_failed_start_is_quiet(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def scenario() -> None:
        store = TelemetryStore(tmp_path / "failed.db")
        monkeypatch.setattr(store, "create_session", _refuse)
        live = LiveSession(store)
        with pytest.raises(OSError):
            await live.start()
        await live.stop()
        store.close()

    asyncio.run(scenario())


def _refuse(*_: object, **__: object) -> None:
    raise OSError("disk full")
