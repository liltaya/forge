"""Storage: what goes in must come out, at every resolution"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import sqlalchemy as sa

from forge.actions import InjectFault
from forge.registry import SIGNAL_INDEX, SIGNALS
from forge.run import Run, Samples
from forge.store import SessionNotFoundError, TelemetryStore


def new_session(store: TelemetryStore, name: str = "test") -> int:
    return store.create_session(name, seed=1, warm=True, parameters={"ageing": 2.0})


def recorded(seconds: float, *, lose_pump: bool = False) -> Samples:
    run = Run()
    if lose_pump:
        run.advance(30)
        run.apply(InjectFault(kind="communication_loss", target="P-401", ramp=0))
    return run.advance(seconds).every(1.0)


def test_raw_readings_round_trip(store: TelemetryStore) -> None:
    session, samples = new_session(store), recorded(120)
    store.append(session, samples)
    [flow, power] = store.query(session, ["P-401.flow", "CELL.power"], 0, 120)
    assert flow.width == 1 and flow.unit == "L/min"
    assert flow.t == [int(t) for t in samples.time]
    assert flow.mean == samples.measured[:, SIGNAL_INDEX["P-401.flow"]].tolist()
    assert power.mean == samples.measured[:, SIGNAL_INDEX["CELL.power"]].tolist()


@pytest.mark.parametrize("pieces", [1, 7, 200])
def test_rollups_equal_a_direct_aggregate(store: TelemetryStore, pieces: int) -> None:
    session, samples = new_session(store), recorded(200)
    for part in np.array_split(np.arange(len(samples.time)), pieces):
        store.append(
            session,
            Samples(samples.time[part], samples.measured[part], samples.actual[part]),
        )
    column = SIGNAL_INDEX["HPU-301.pressure"]
    [series] = store.query(session, ["HPU-301.pressure"], 0, 200, max_points=30)
    assert series.width == 10
    for t, low, mean, high in zip(
        series.t, series.minimum, series.mean, series.maximum, strict=True
    ):
        inside = (samples.time >= t) & (samples.time < t + 10)
        values = samples.measured[inside, column]
        assert low == values.min() and high == values.max()
        assert mean == pytest.approx(values.mean(), rel=1e-12)


def test_writing_twice_changes_nothing(store: TelemetryStore) -> None:
    session, samples = new_session(store), recorded(60)
    store.append(session, samples)
    once = store.query(session, ["CELL.power"], 0, 60, max_points=10)
    store.append(session, samples)
    assert store.query(session, ["CELL.power"], 0, 60, max_points=10) == once
    [raw] = store.query(session, ["CELL.power"], 0, 60)
    assert len(raw.t) == 60


def test_a_view_that_starts_inside_a_bucket_shows_all_of_it(
    store: TelemetryStore,
) -> None:
    session = new_session(store)
    store.append(session, recorded(60))
    [whole] = store.query(session, ["CELL.power"], 0, 60, max_points=10)
    [part] = store.query(session, ["CELL.power"], 15, 60, max_points=10)
    assert part.width == 10
    assert part.t == [10, 20, 30, 40, 50, 60]
    assert part.mean == whole.mean[1:]


def test_events_are_read_from_where_the_client_stopped(store: TelemetryStore) -> None:
    session = new_session(store)
    store.add_events(session, [(float(t), "action", {"n": t}) for t in range(5)])
    events = store.list_events(session)
    later = store.list_events(session, after=events[2]["id"])
    assert [event["data"]["n"] for event in later] == [3, 4]


def test_duration_is_the_time_of_the_last_reading(store: TelemetryStore) -> None:
    session, samples = new_session(store), recorded(60)
    last = int(samples.time[-1])
    first, second = samples.time <= 40, samples.time > 40
    for part in (second, first):  # a retry can write the older part last
        store.append(
            session,
            Samples(samples.time[part], samples.measured[part], samples.actual[part]),
        )
    assert store.get_session(session)["duration"] == last


def test_missing_readings_stay_missing(store: TelemetryStore) -> None:
    session, samples = new_session(store), recorded(60, lose_pump=True)
    store.append(session, samples)
    [flow, tank] = store.query(session, ["P-401.flow", "T-401.temp"], 0, 200)
    assert flow.mean == [None] * 60
    assert None not in tank.mean
    [rolled] = store.query(session, ["P-401.flow"], 0, 90, max_points=10)
    assert rolled.width == 10 and set(rolled.mean) == {None}


def test_resolution_follows_the_span(store: TelemetryStore) -> None:
    session = new_session(store)
    assert store.query(session, ["CELL.power"], 0, 1000)[0].width == 1
    assert store.query(session, ["CELL.power"], 0, 10000)[0].width == 10
    assert store.query(session, ["CELL.power"], 0, 80000)[0].width == 60
    assert (
        store.query(session, ["CELL.power"], 0, 86400, max_points=300)[0].width == 300
    )


def test_unknown_names_are_rejected(store: TelemetryStore) -> None:
    session = new_session(store)
    with pytest.raises(ValueError, match="P-999"):
        store.query(session, ["P-999.flow"], 0, 10)
    with pytest.raises(SessionNotFoundError):
        store.query(session + 1, ["CELL.power"], 0, 10)


def test_a_new_session_thins_and_deletes_old_ones(tmp_path: Path) -> None:
    store = TelemetryStore(tmp_path / "small.db", keep_raw=2, keep_sessions=4)
    samples = recorded(60)
    ids = []
    for i in range(5):
        ids.append(new_session(store, f"run {i}"))
        store.append(ids[-1], samples)

    assert [row["id"] for row in store.list_sessions()] == ids[:0:-1]
    assert [row["raw_kept"] for row in store.list_sessions()] == [1, 1, 0, 0]
    # Thinned sessions still answer, from rollups.
    [series] = store.query(ids[1], ["CELL.power"], 0, 60)
    assert series.width == 10 and len(series.t) == 7
    with pytest.raises(ValueError, match="expired"):
        store.check_export(ids[1], [])
    # Nothing is left of the deleted one.
    with store._engine.connect() as connection:
        orphans: int = connection.execute(
            sa.text("SELECT count(*) FROM rollups WHERE session_id = :id"),
            {"id": ids[0]},
        ).scalar_one()
    assert orphans == 0
    store.close()


def test_csv_and_json_exports_agree(store: TelemetryStore) -> None:
    session, samples = new_session(store), recorded(30, lose_pump=True)
    store.append(session, samples)

    rows = list(csv.reader(io.StringIO("".join(store.export_csv(session)))))
    assert rows[0][0] == "t_s" and rows[0][1] == "CV-101.belt_speed [m/s]"
    assert len(rows) == 31 and len(rows[0]) == len(SIGNALS) + 1

    data = json.loads("".join(store.export_json(session)))
    assert data["session"]["parameters"] == {"ageing": 2.0}
    for text, values in zip(rows[1:], data["rows"], strict=True):
        assert [None if cell == "" else float(cell) for cell in text] == values
    flow = 1 + SIGNAL_INDEX["P-401.flow"]
    assert rows[1][flow] == "" and data["rows"][0][flow] is None


def test_writes_use_the_whole_key(store: TelemetryStore) -> None:
    """A write must not get slower as the session grows."""
    session = new_session(store)
    plans: list[str] = []

    def explain(_c: Any, cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if statement.startswith(("DELETE FROM r", "INSERT INTO rollups")):
            rows = cursor.connection.execute(
                "EXPLAIN QUERY PLAN " + statement, parameters
            )
            plans.extend(
                row[3] for row in rows if row[3].startswith(("SEARCH", "SCAN"))
            )

    sa.event.listen(store._engine, "before_cursor_execute", explain)
    store.append(session, recorded(5))
    assert plans
    for plan in plans:
        assert "session_id=? AND signal=?" in plan and "t>" in plan, plan


def test_newer_schema_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "future.db"
    TelemetryStore(path).close()
    engine = sa.create_engine(f"sqlite:///{path}")
    with engine.begin() as connection:
        connection.exec_driver_sql("PRAGMA user_version = 99")
    engine.dispose()
    with pytest.raises(RuntimeError, match="schema 99"):
        TelemetryStore(path)


def test_meter_readings_round_trip_and_leave_with_their_session(
    store: TelemetryStore,
) -> None:
    session = new_session(store)
    store.add_meter_readings(session, [(0.0, {"P-401": 0.0}), (60.0, {"P-401": 9e4})])
    # A retry, or a closing reading on a whole minute, writes the same instant again.
    store.add_meter_readings(
        session, [(60.0, {"P-401": 9.5e4}), (97.5, {"P-401": 1e5})]
    )
    assert store.list_meter_readings(session) == [
        (0.0, {"P-401": 0.0}),
        (60.0, {"P-401": 9.5e4}),
        (97.5, {"P-401": 1e5}),
    ]

    store.delete_session(session)
    with pytest.raises(SessionNotFoundError):
        store.list_meter_readings(session)
    with store._engine.connect() as connection:
        assert (
            connection.execute(sa.text("SELECT count(*) FROM meter_readings")).scalar()
            == 0
        )
