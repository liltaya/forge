"""History, export, experiments and the local-only guard"""

from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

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
            socket.__exit__(None, None, None)
