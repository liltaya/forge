"""History, export, experiments and the local-only guard"""

from __future__ import annotations

import contextlib
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from forge.api.main import create_app
from forge.energy import CONSUMERS
from forge.store import TelemetryStore

STREAM = "ws://127.0.0.1:8000/api/live/stream"


@pytest.fixture
def session(client: TestClient) -> int:
    """The live session with two stored minutes."""
    client.post("/api/live/run", json={"running": False})
    client.post("/api/live/step", json={"seconds": 120})
    time.sleep(1.3)
    return int(client.get("/api/live").json()["session"])


def test_export_download(client: TestClient, session: int) -> None:
    response = client.get(
        f"/api/sessions/{session}/export.csv",
        params={"signals": "CELL.power,P-401.flow"},
    )
    lines = response.text.splitlines()
    assert lines[0] == "t_s,CELL.power [kW],P-401.flow [L/min]"
    assert len(lines) > 100
    assert f"forge-session-{session}.csv" in response.headers["content-disposition"]


def test_errors_are_reported_before_a_download_starts(
    client: TestClient, session: int
) -> None:
    bad = client.get(f"/api/sessions/{session}/export.csv", params={"signals": "nope"})
    assert bad.status_code == 422
    assert client.get("/api/sessions/9999/export.json").status_code == 404
    assert client.get(f"/api/sessions/{session}/export.xlsx").status_code == 422


def test_live_session_cannot_be_deleted(client: TestClient, session: int) -> None:
    assert client.delete(f"/api/sessions/{session}").status_code == 409
    client.post("/api/live/reset", json={"name": "next"})
    assert client.delete(f"/api/sessions/{session}").status_code == 204
    assert client.get(f"/api/sessions/{session}").status_code == 404


def test_experiment_endpoint(client: TestClient) -> None:
    body = client.post(
        "/api/experiments",
        json={
            "name": "leak",
            "duration": 1800,
            "actions": [
                {"at": 300, "action": {"type": "fault", "kind": "hydraulic_leak"}}
            ],
        },
    ).json()
    assert len(body["t"]) == len(body["variant"]["values"]["CELL.power"]) <= 720
    # The curves are the averaged readings, so their mean gives the energy again.
    for side in ("baseline", "variant"):
        power = body[side]["values"]["CELL.power"]
        energy = sum(power) / len(power) * 1800 / 3600
        assert energy == pytest.approx(body[side]["summary"]["energy_kwh"], rel=0.03)
    assert (
        body["variant"]["summary"]["energy_kwh"]
        > body["baseline"]["summary"]["energy_kwh"]
    )
    assert body["propagation"][0]["equipment"] in ("HPU-301", "CELL")


@pytest.mark.parametrize(
    "headers",
    [
        {"host": "evil.example"},
        {"origin": "https://evil.example"},
        {"origin": "http://127.0.0.1:9999"},
        {"origin": "null"},
        {"origin": "http://["},
        {"host": "["},
    ],
)
def test_foreign_requests_are_refused(
    client: TestClient, headers: dict[str, str]
) -> None:
    assert client.get("/api/live", headers=headers).status_code == 403
    assert (
        client.post(
            "/api/live/run", json={"running": True}, headers=headers
        ).status_code
        == 403
    )
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(STREAM, headers=headers),
    ):
        pass


def test_remote_clients_are_refused(client: TestClient) -> None:
    remote = TestClient(
        client.app, base_url="http://127.0.0.1:8000", client=("10.0.0.7", 1)
    )
    for path in ("/api/live", "/health", "/openapi.json"):
        assert remote.get(path).status_code == 403
        assert client.get(path, headers={"host": "evil.example"}).status_code == 403
    with pytest.raises(WebSocketDisconnect), remote.websocket_connect(STREAM):
        pass


def test_pages_carry_a_content_policy(client: TestClient) -> None:
    headers = client.get("/api/live").headers
    assert "default-src 'self'" in headers["content-security-policy"]
    assert headers["x-content-type-options"] == "nosniff"


def test_one_experiment_at_a_time(client: TestClient) -> None:
    body = {"name": "x", "duration": 7200, "seed": 77}
    with ThreadPoolExecutor() as pool:
        first = pool.submit(client.post, "/api/experiments", json=body)
        time.sleep(1.0)
        assert client.post("/api/experiments", json=body).status_code == 429
        assert first.result().status_code == 200


def test_numbers_beyond_the_database_are_rejected(client: TestClient) -> None:
    assert client.get(f"/api/sessions/{2**70}").status_code == 422
    query: dict[str, str | int] = {"signals": "CELL.power", "end": 2**70}
    assert client.get("/api/sessions/1/series", params=query).status_code == 422


def test_a_locked_database_is_reported(client: TestClient, tmp_path: Path) -> None:
    client.post("/api/live/run", json={"running": False})
    time.sleep(1.2)  # the last write of the live run
    blocker = sqlite3.connect(tmp_path / "api.db", isolation_level=None)
    blocker.execute("BEGIN IMMEDIATE")
    try:
        response = client.post("/api/live/reset", json={"name": "next", "warm": False})
        assert response.status_code == 503
        assert "locked" in response.json()["detail"]
        assert client.get("/api/sessions").status_code == 200  # reading still works
    finally:
        blocker.close()


def test_the_store_is_closed_when_the_last_write_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    closed = []
    close = TelemetryStore.close

    def refuse(*_: object) -> None:
        raise OSError("disk full")

    def record(store: TelemetryStore) -> None:
        closed.append(store)
        close(store)

    monkeypatch.setattr(TelemetryStore, "close", record)
    with (
        pytest.raises(OSError),
        TestClient(create_app(database=tmp_path / "api.db")),
    ):
        monkeypatch.setattr(TelemetryStore, "add_meter_readings", refuse)
    assert len(closed) == 1


def test_socket_closes_when_a_client_talks(client: TestClient) -> None:
    with client.websocket_connect(STREAM) as socket:
        socket.receive_json()
        socket.send_text("hello")
        with pytest.raises(WebSocketDisconnect):
            for _ in range(200):
                socket.receive_json()


def test_client_limit(client: TestClient) -> None:
    sockets = [client.websocket_connect(STREAM) for _ in range(8)]
    for socket in sockets:
        socket.__enter__()
    try:
        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect(STREAM),
        ):
            pass
    finally:
        for socket in sockets:
            with contextlib.suppress(Exception):
                socket.__exit__(None, None, None)


def test_energy_report_of_the_live_session(client: TestClient, session: int) -> None:
    report = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()

    # A reading on every whole minute, then the part of a minute that is running.
    edges = [(one["start"], one["end"], one["complete"]) for one in report["intervals"]]
    assert edges[:2] == [(0.0, 60.0, True), (60.0, 120.0, True)]
    assert [complete for _, _, complete in edges[2:]] == [False] * len(edges[2:])
    assert report["end"] == client.get("/api/live").json()["t"]

    # Demand is close to the mean of the stored cell power over the same two minutes.
    # Only close: 120 stored samples of a load that switches between 4 and 17 kW
    # miss the true mean by a few per cent, which is why the report uses counters.
    [power] = client.get(
        f"/api/sessions/{session}/series",
        params={"signals": "CELL.power", "start": 1, "end": 120, "max_points": 200},
    ).json()
    stored = sum(power["mean"]) / len(power["mean"])
    metered = sum(one["demand_kw"] for one in report["intervals"][:2]) / 2
    assert metered == pytest.approx(stored, rel=0.08)
    assert report["peak_kw"] == max(one["demand_kw"] for one in report["intervals"][:2])
    assert sum(report["consumers"].values()) == pytest.approx(report["energy_kwh"])
    assert report["parts"] > 0


def test_each_minute_is_the_difference_of_the_counters_at_its_ends(
    client: TestClient,
) -> None:
    client.post("/api/live/reset", json={"name": "minutes"})
    client.post("/api/live/run", json={"running": False})

    def counted() -> float:
        _, energy = cast(FastAPI, client.app).state.live._run.meter()
        return sum(energy[name] for name in CONSUMERS) / 3.6e6

    # The session begins 0.1 s after its opening reading, so stepping 59.9 s ends on
    # the first whole minute.
    marks = []
    for seconds in (59.9, 60, 60):
        client.post("/api/live/step", json={"seconds": seconds})
        marks.append(counted())

    session = client.get("/api/live").json()["session"]
    report = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()
    second, third = report["intervals"][1:3]
    assert second["energy_kwh"] == pytest.approx(marks[1] - marks[0], rel=1e-9)
    assert third["energy_kwh"] == pytest.approx(marks[2] - marks[1], rel=1e-9)
    assert second["energy_kwh"] != pytest.approx(third["energy_kwh"], rel=1e-4)


def test_energy_report_does_not_wait_for_the_database(client: TestClient) -> None:
    # Readings are written once a second. A report asked for before that must
    # still start at zero and know every whole minute.
    client.post("/api/live/reset", json={"name": "fresh"})
    client.post("/api/live/run", json={"running": False})
    client.post("/api/live/step", json={"seconds": 180})
    session = client.get("/api/live").json()["session"]
    report = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()
    assert [one["start"] for one in report["intervals"][:3]] == [0.0, 60.0, 120.0]
    assert all(one["complete"] for one in report["intervals"][:3])
    assert report["energy_kwh"] > 0.3


def test_energy_report_of_a_finished_session(client: TestClient, session: int) -> None:
    client.post("/api/live/step", json={"seconds": 45})
    end = client.get("/api/live").json()["t"]
    client.post("/api/live/reset", json={"name": "next"})

    # The closing reading keeps the last 45 seconds.
    report = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()
    assert report["end"] == end
    assert report["intervals"][-1]["end"] == end
    assert not report["intervals"][-1]["complete"]

    fifteen = client.get(f"/api/sessions/{session}/energy").json()
    assert fifteen["interval"] == 900 and fifteen["peak_kw"] is None
    assert fifteen["energy_kwh"] == pytest.approx(report["energy_kwh"])


def test_a_minute_reached_by_an_odd_step_still_gets_its_reading(
    client: TestClient,
) -> None:
    # 0.1 + 179.899 s is half an engine step short of the third minute. The engine
    # rounds up and stops on the minute, and the reading must not be skipped.
    client.post("/api/live/reset", json={"name": "odd"})
    client.post("/api/live/run", json={"running": False})
    for seconds in (179.899, 60, 60):
        assert (
            client.post("/api/live/step", json={"seconds": seconds}).status_code == 204
        )
    session = client.get("/api/live").json()["session"]
    time.sleep(1.3)
    client.post("/api/live/reset", json={"name": "next"})
    report = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()
    assert [one["end"] for one in report["intervals"]] == [
        60.0,
        120.0,
        180.0,
        240.0,
        300.0,
    ]
    demands = [one["demand_kw"] for one in report["intervals"]]
    assert len({round(demand, 6) for demand in demands}) == 5


def test_a_report_belongs_to_one_session(client: TestClient, session: int) -> None:
    before = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()

    # The next session uses another seed and runs for longer than the first.
    client.post("/api/live/reset", json={"name": "next", "seed": 2})
    client.post("/api/live/step", json={"seconds": 200})
    after = client.get(
        f"/api/sessions/{session}/energy", params={"interval": 60}
    ).json()
    assert after == before


def test_energy_report_refuses_what_it_cannot_do(
    client: TestClient, session: int
) -> None:
    bad = client.get(f"/api/sessions/{session}/energy", params={"interval": 600})
    assert bad.status_code == 422
    assert client.get("/api/sessions/9999/energy").status_code == 404
