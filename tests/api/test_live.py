"""Live control, streaming, reconnection and backpressure"""

from __future__ import annotations

import asyncio
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from forge.actions import InjectFault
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
    sequence = [frame["seq"] for frame in frames]
    assert sequence == sorted(set(sequence))
    assert frames[-1]["t"] > frames[0]["t"]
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
        ("step", {"seconds": 1e9}),
        ("actions", {"type": "controls", "pump_speed": 9}),
        (
            "actions",
            {"type": "fault", "kind": "sensor_drift", "target": "CELL.throughput"},
        ),
        ("actions", {"type": "launch"}),
        ("reset", {"name": "x", "parameters": {"nope": 1}}),
        ("reset", {"name": "x", "parameters": {"pump.shutoff_head": 1e9}}),
    ]
    session = client.get("/api/live").json()["session"]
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
            "name": "Tall pump",
            "parameters": {"pump.shutoff_head": 45},
            "warm": False,
        },
    ).json()["session"]
    assert new != old
    stored = client.get(f"/api/sessions/{new}").json()
    assert stored["name"] == "Tall pump"
    assert stored["parameters"] == {"pump.shutoff_head": 45}


def test_spectrum_endpoint(client: TestClient) -> None:
    body = client.get("/api/live/spectrum", params={"machine": "M-401"}).json()
    assert len(body["frequency"]) == len(body["amplitude"]) == 4097
    assert (
        client.get("/api/live/spectrum", params={"machine": "M-1"}).status_code == 404
    )


def test_slow_subscriber_is_bounded_and_keeps_the_newest() -> None:
    subscriber = Subscriber()
    for i in range(1000):
        subscriber.put({"seq": i})
    assert subscriber.dropped == 1000 - QUEUE_LENGTH

    async def drain() -> list[int]:
        return [(await subscriber.get())["seq"] for _ in range(QUEUE_LENGTH)]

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
