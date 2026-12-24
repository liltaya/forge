"""Telemetry storage: raw readings, rollups, events and meter readings"""

from __future__ import annotations

import csv
import io
import json
import math
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import sqlalchemy as sa

from forge import _engine
from forge.run import Samples

ROLLUP_WIDTHS = (10, 60, 300)  # s
SCHEMA_VERSION = 1

metadata = sa.MetaData()

sessions = sa.Table(
    "sessions",
    metadata,
    sa.Column("id", sa.Integer, primary_key=True),
    sa.Column("name", sa.String(80), nullable=False),
    sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("seed", sa.BigInteger, nullable=False),
    sa.Column("warm", sa.Boolean, nullable=False),
    sa.Column("parameters", sa.JSON, nullable=False),
    # The registry is stored with the data so old sessions stay readable when
    # signals are added or renamed.
    sa.Column("signals", sa.JSON, nullable=False),
    sa.Column("engine_version", sa.String(20), nullable=False),
    sa.Column("duration", sa.Float, nullable=False, default=0.0),
    sa.Column("raw_kept", sa.Boolean, nullable=False, default=True),
)

# No row means nothing was recorded at that instant. A row with a NULL value means
# the sensor was polled and did not answer.
readings = sa.Table(
    "readings",
    metadata,
    sa.Column(
        "session_id", sa.ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True
    ),
    sa.Column("signal", sa.SmallInteger, primary_key=True),
    sa.Column("t", sa.Integer, primary_key=True),  # whole simulated seconds
    sa.Column("value", sa.Float),
    sqlite_with_rowid=False,
)

rollups = sa.Table(
    "rollups",
    metadata,
    sa.Column(
        "session_id", sa.ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True
    ),
    sa.Column("signal", sa.SmallInteger, primary_key=True),
    sa.Column("width", sa.SmallInteger, primary_key=True),
    sa.Column("t", sa.Integer, primary_key=True),  # start of the bucket
    sa.Column("count", sa.Integer, nullable=False),
    sa.Column("minimum", sa.Float),
    sa.Column("mean", sa.Float),
    sa.Column("maximum", sa.Float),
    sqlite_with_rowid=False,
)

events = sa.Table(
    "events",
    metadata,
    sa.Column("id", sa.Integer, primary_key=True),
    sa.Column(
        "session_id", sa.ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    ),
    sa.Column("t", sa.Float, nullable=False),
    sa.Column("kind", sa.String(16), nullable=False),
    sa.Column("data", sa.JSON, nullable=False),
)

# Cumulative energy counters of the engine, once per simulated minute and at the end
# of a session. forge/energy.py turns their differences into demand and totals.
meter_readings = sa.Table(
    "meter_readings",
    metadata,
    sa.Column(
        "session_id", sa.ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True
    ),
    sa.Column("t", sa.Float, primary_key=True),
    sa.Column("counters", sa.JSON, nullable=False),
    sqlite_with_rowid=False,
)


class SessionNotFoundError(LookupError):
    """No session with this id."""


@dataclass(frozen=True, slots=True)
class Series:
    """Points of one signal. Raw data has equal minimum, mean and maximum."""

    signal: str
    unit: str
    width: int
    t: list[int]
    minimum: list[float | None]
    mean: list[float | None]
    maximum: list[float | None]


def _with_zone(session: dict[str, Any]) -> dict[str, Any]:
    # SQLite drops the time zone; everything is written in UTC.
    session["created_at"] = session["created_at"].replace(tzinfo=UTC)
    return session


def _clean(value: float) -> float | None:
    return float(value) if math.isfinite(value) else None


class TelemetryStore:
    """One writer and any number of readers on one SQLite file."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._engine = sa.create_engine(f"sqlite:///{path}")
        sa.event.listen(self._engine, "connect", _configure_sqlite)

        with self._engine.begin() as connection:
            found: int = connection.exec_driver_sql("PRAGMA user_version").scalar_one()
            if found not in (0, SCHEMA_VERSION):
                raise RuntimeError(
                    f"{path} uses schema {found}, this version needs {SCHEMA_VERSION}"
                )
            metadata.create_all(connection)
            connection.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")

    def close(self) -> None:
        self._engine.dispose()

    # ------------------------------------------------------------ writing

    def create_session(
        self, name: str, *, seed: int, warm: bool, parameters: dict[str, float]
    ) -> int:
        with self._engine.begin() as connection:
            result = connection.execute(
                sessions.insert().values(
                    name=name,
                    created_at=datetime.now(UTC),
                    seed=seed,
                    warm=warm,
                    parameters=parameters,
                    signals=_engine.signals(),
                    engine_version=_engine.version,
                )
            )
            key = result.inserted_primary_key
            assert key is not None
            return int(key[0])

    def append(self, session_id: int, samples: Samples) -> None:
        """Store readings on whole seconds and refresh the buckets they touch.

        Writing the same samples again changes nothing, so a retry is safe.
        """
        if not len(samples.time):
            return
        times = [round(float(t)) for t in samples.time]
        rows = [
            {"session_id": session_id, "signal": index, "t": t, "value": _clean(value)}
            for t, row in zip(times, samples.measured, strict=True)
            for index, value in enumerate(row)
        ]
        first, last = min(times), max(times)
        # Naming every signal lets SQLite use the whole key (session, signal, t).
        # Without it each write would scan the session.
        columns = range(samples.measured.shape[1])

        with self._engine.begin() as connection:
            connection.execute(
                readings.delete().where(
                    readings.c.session_id == session_id,
                    readings.c.signal.in_(columns),
                    readings.c.t.between(first, last),
                )
            )
            connection.execute(readings.insert(), rows)
            for width in ROLLUP_WIDTHS:
                self._refresh_rollup(
                    connection, session_id, columns, width, first // width * width
                )
            connection.execute(
                sessions.update()
                .where(sessions.c.id == session_id)
                .values(duration=sa.func.max(sessions.c.duration, float(last)))
            )

    def _refresh_rollup(
        self,
        connection: sa.Connection,
        session_id: int,
        columns: range,
        width: int,
        start: int,
    ) -> None:
        connection.execute(
            rollups.delete().where(
                rollups.c.session_id == session_id,
                rollups.c.signal.in_(columns),
                rollups.c.width == width,
                rollups.c.t >= start,
            )
        )
        bucket = readings.c.t - readings.c.t % width
        connection.execute(
            rollups.insert().from_select(
                [
                    "session_id",
                    "signal",
                    "width",
                    "t",
                    "count",
                    "minimum",
                    "mean",
                    "maximum",
                ],
                sa.select(
                    readings.c.session_id,
                    readings.c.signal,
                    sa.literal(width),
                    bucket,
                    sa.func.count(readings.c.value),
                    sa.func.min(readings.c.value),
                    sa.func.avg(readings.c.value),
                    sa.func.max(readings.c.value),
                )
                .where(
                    readings.c.session_id == session_id,
                    readings.c.signal.in_(columns),
                    readings.c.t >= start,
                )
                .group_by(readings.c.session_id, readings.c.signal, bucket),
            )
        )

    def add_events(
        self, session_id: int, rows: Iterable[tuple[float, str, Any]]
    ) -> None:
        values = [
            {"session_id": session_id, "t": t, "kind": kind, "data": data}
            for t, kind, data in rows
        ]
        if values:
            with self._engine.begin() as connection:
                connection.execute(events.insert(), values)

    def add_meter_readings(
        self, session_id: int, rows: Iterable[tuple[float, dict[str, float]]]
    ) -> None:
        """Store readings. A second reading for the same instant replaces the first."""
        values = [
            {"session_id": session_id, "t": t, "counters": counters}
            for t, counters in rows
        ]
        if values:
            with self._engine.begin() as connection:
                connection.execute(
                    meter_readings.insert().prefix_with("OR REPLACE"), values
                )

    def delete_session(self, session_id: int) -> None:
        with self._engine.begin() as connection:
            result = connection.execute(
                sessions.delete().where(sessions.c.id == session_id)
            )
        if not result.rowcount:
            raise SessionNotFoundError(session_id)

    def apply_retention(
        self, *, keep_raw: int = 5, keep_sessions: int = 100
    ) -> tuple[int, int]:
        """Drop raw readings of older sessions, then whole sessions beyond the limit.

        Rollups and events outlive the raw readings. Returns how many sessions were
        thinned and how many were deleted.
        """
        newest_first = sa.select(sessions.c.id).order_by(sessions.c.id.desc())
        with self._engine.begin() as connection:
            ids: list[int] = list(connection.scalars(newest_first))
            expired = ids[keep_sessions:]
            connection.execute(sessions.delete().where(sessions.c.id.in_(expired)))
            thinned: list[int] = list(
                connection.scalars(
                    sa.select(sessions.c.id).where(
                        sessions.c.id.in_(ids[keep_raw:]), sessions.c.raw_kept
                    )
                )
            )
            connection.execute(
                readings.delete().where(readings.c.session_id.in_(thinned))
            )
            connection.execute(
                sessions.update()
                .where(sessions.c.id.in_(thinned))
                .values(raw_kept=False)
            )
        return len(thinned), len(expired)

    # ------------------------------------------------------------ reading

    def list_sessions(self, limit: int = 50) -> list[dict[str, Any]]:
        columns = [c for c in sessions.c if c.name != "signals"]
        with self._engine.connect() as connection:
            rows = connection.execute(
                sa.select(*columns).order_by(sessions.c.id.desc()).limit(limit)
            )
            return [_with_zone(dict(row._mapping)) for row in rows]

    def get_session(self, session_id: int) -> dict[str, Any]:
        with self._engine.connect() as connection:
            row = connection.execute(
                sa.select(sessions).where(sessions.c.id == session_id)
            ).one_or_none()
        if row is None:
            raise SessionNotFoundError(session_id)
        return _with_zone(dict(row._mapping))

    def query(
        self,
        session_id: int,
        signal_ids: Sequence[str],
        start: int,
        end: int,
        *,
        max_points: int = 1500,
    ) -> list[Series]:
        """Read signals at the finest resolution that fits into max_points."""
        session = self.get_session(session_id)
        columns = {row["id"]: index for index, row in enumerate(session["signals"])}
        units = {row["id"]: row["unit"] for row in session["signals"]}
        unknown = [name for name in signal_ids if name not in columns]
        if unknown:
            raise ValueError(f"unknown signals: {', '.join(unknown)}")

        span = end - start
        width = next(
            (w for w in (1, *ROLLUP_WIDTHS) if span / w <= max_points),
            ROLLUP_WIDTHS[-1],
        )
        if width == 1 and not session["raw_kept"]:
            width = ROLLUP_WIDTHS[0]

        wanted = [columns[name] for name in signal_ids]
        if width == 1:
            statement = (
                sa.select(
                    readings.c.signal,
                    readings.c.t,
                    readings.c.value,
                    readings.c.value,
                    readings.c.value,
                )
                .where(
                    readings.c.session_id == session_id,
                    readings.c.signal.in_(wanted),
                    readings.c.t.between(start, end),
                )
                .order_by(readings.c.signal, readings.c.t)
            )
        else:
            statement = (
                sa.select(
                    rollups.c.signal,
                    rollups.c.t,
                    rollups.c.minimum,
                    rollups.c.mean,
                    rollups.c.maximum,
                )
                .where(
                    rollups.c.session_id == session_id,
                    rollups.c.width == width,
                    rollups.c.signal.in_(wanted),
                    rollups.c.t.between(start - start % width, end),
                )
                .order_by(rollups.c.signal, rollups.c.t)
            )

        series = {
            columns[name]: Series(name, units[name], width, [], [], [], [])
            for name in signal_ids
        }
        with self._engine.connect() as connection:
            for signal, t, low, mean, high in connection.execute(statement):
                target = series[signal]
                target.t.append(t)
                target.minimum.append(low)
                target.mean.append(mean)
                target.maximum.append(high)
        return [series[index] for index in wanted]

    def list_meter_readings(
        self, session_id: int
    ) -> list[tuple[float, dict[str, float]]]:
        self.get_session(session_id)
        with self._engine.connect() as connection:
            rows = connection.execute(
                sa.select(meter_readings.c.t, meter_readings.c.counters)
                .where(meter_readings.c.session_id == session_id)
                .order_by(meter_readings.c.t)
            )
            return [(float(t), dict(counters)) for t, counters in rows]

    def list_events(self, session_id: int, *, after: int = 0) -> list[dict[str, Any]]:
        self.get_session(session_id)
        with self._engine.connect() as connection:
            rows = connection.execute(
                sa.select(events.c.id, events.c.t, events.c.kind, events.c.data)
                .where(events.c.session_id == session_id, events.c.id > after)
                .order_by(events.c.id)
            )
            return [dict(row._mapping) for row in rows]

    # ------------------------------------------------------------ export

    def export_csv(
        self, session_id: int, signal_ids: Sequence[str] = ()
    ) -> Iterator[str]:
        """Wide CSV, one row per second. A missing reading is an empty cell."""
        header, rows = self._export_rows(session_id, signal_ids)
        buffer = io.StringIO()
        writer = csv.writer(buffer, lineterminator="\n")
        writer.writerow(["t_s", *(f"{name} [{unit}]" for name, unit in header)])
        for t, values in rows:
            writer.writerow(
                [t, *("" if value is None else repr(value) for value in values)]
            )
            if buffer.tell() > 65536:
                yield buffer.getvalue()
                buffer.seek(0)
                buffer.truncate()
        yield buffer.getvalue()

    def export_json(
        self, session_id: int, signal_ids: Sequence[str] = ()
    ) -> Iterator[str]:
        """The same rows as JSON, with the session needed to reproduce them."""
        session = self.get_session(session_id)
        header, rows = self._export_rows(session_id, signal_ids)
        described = {
            "session": {
                key: session[key]
                for key in (
                    "id",
                    "name",
                    "seed",
                    "warm",
                    "parameters",
                    "engine_version",
                    "duration",
                )
            },
            "signals": [{"id": name, "unit": unit} for name, unit in header],
        }
        yield json.dumps(described)[:-1] + ', "rows": ['
        separator = "\n"
        for t, values in rows:
            yield separator + json.dumps([t, *values])
            separator = ",\n"
        yield "\n]}\n"

    def check_export(self, session_id: int, signal_ids: Sequence[str]) -> None:
        """Raise now what would otherwise break a download halfway."""
        self._export_rows(session_id, signal_ids)

    def _export_rows(
        self, session_id: int, signal_ids: Sequence[str]
    ) -> tuple[list[tuple[str, str]], Iterator[tuple[int, list[float | None]]]]:
        session = self.get_session(session_id)
        table = {
            row["id"]: (index, row["unit"])
            for index, row in enumerate(session["signals"])
        }
        names = list(signal_ids) or list(table)
        unknown = [name for name in names if name not in table]
        if unknown:
            raise ValueError(f"unknown signals: {', '.join(unknown)}")
        if not session["raw_kept"]:
            raise ValueError("raw readings of this session have expired")
        columns = {table[name][0]: position for position, name in enumerate(names)}

        def rows() -> Iterator[tuple[int, list[float | None]]]:
            statement = (
                sa.select(readings.c.t, readings.c.signal, readings.c.value)
                .where(
                    readings.c.session_id == session_id, readings.c.signal.in_(columns)
                )
                .order_by(readings.c.t, readings.c.signal)
            )
            current: int | None = None
            values: list[float | None] = []
            with self._engine.connect() as connection:
                for t, signal, value in connection.execution_options(
                    yield_per=5000
                ).execute(statement):
                    if t != current:
                        if current is not None:
                            yield current, values
                        current, values = t, [None] * len(names)
                    values[columns[signal]] = value
                if current is not None:
                    yield current, values

        return [(name, table[name][1]) for name in names], rows()


def _configure_sqlite(connection: Any, _record: Any) -> None:
    cursor = connection.cursor()
    cursor.execute("PRAGMA foreign_keys = ON")
    cursor.execute("PRAGMA journal_mode = WAL")
    cursor.execute("PRAGMA synchronous = NORMAL")
    cursor.close()
