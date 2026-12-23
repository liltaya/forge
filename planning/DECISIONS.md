# Decision log

Status is `accepted` when built and tested, `proposed` when waiting for me.

## D01 The engine is a C++ library called in-process through pybind11

Accepted, 23 Dec 2026.

- **Considered:** ctypes over a C ABI, a separate engine process, WebAssembly in
  the browser, NumPy or Numba in Python.
- **Why pybind11:** the engine is stateful and object-shaped, NumPy arrays cross
  the boundary without hand-written marshalling, and the GIL can be released
  while stepping. ctypes would need a flat C API that duplicates every struct. A
  separate process adds a protocol before there is a second consumer.
- **Cost:** a compiler is needed to install, and a crash in the engine takes the
  service down. The engine therefore throws on bad input and is run under ASan and
  UBSan.
- **Revisit if:** a static demo for the portfolio site is wanted. The engine has no
  dependencies, so an Emscripten build is realistic (see D10).

## D02 One fixed-step RK4 for every continuous state

Accepted, 23 Dec 2026.

- **Considered:** explicit Euler, Heun, RK4, adaptive RK45, implicit methods, a
  different step per subsystem.
- **Why:** the fastest mode is the motor's slip response, about 7 ms at the default
  parameters. Everything thermal is thousands of times slower, so the system is
  stiff in principle, but a 1 ms step still runs far faster than real time, so
  there is nothing to gain from an implicit solver. A fixed step keeps
  runs reproducible and makes replay trivial, which adaptive stepping does not.
- **Measured:** `docs/validation.md`, integrator section.

## D03 Discrete logic runs between integration steps

Accepted, 23 Dec 2026. Part movement, robot phases, the press sequence, the pump
unloader and trips are updated once per step with the continuous state frozen.
Events are therefore late by at most one step. Locating events exactly was
rejected as more code than the error justifies.

## D04 SQLite first, PostgreSQL later, no TimescaleDB, Redis or MQTT

Accepted, 23 Dec 2026.

- **Volume:** 41 signals once per simulated second is about 150,000 rows per
  simulated hour. SQLite in WAL mode handles that and needs no setup.
- **TimescaleDB** would provide rollups and retention. Two rollup tables and one
  delete statement cover this scale.
- **Redis** is for fan-out between processes. There is one process.
- **MQTT** is for devices. There are none, and adding a broker would only move data
  from one part of a process to another.
- SQLAlchemy keeps PostgreSQL possible. It becomes a tested path in M30 or it does
  not get claimed.

## D05 Telemetry frames are JSON, newest wins

Accepted, 23 Dec 2026. A frame is about 3 kB at up to 20 per second, which does not
justify a binary format I would then have to debug. Each client has a queue of
four frames. When it is full the oldest is dropped and counted. History is never
taken from the stream; it is read from the database, so drops cost smoothness and
not data.

## D06 Own random generator and normal distribution

Accepted, 23 Dec 2026. `std::normal_distribution` is allowed to differ between
standard libraries, which would break R2 between macOS and Linux. PCG32 with a
Box-Muller transform is thirty lines. Bitwise equality is only claimed for the
same binary: `std::sin` and `std::pow` also differ between platforms.

## D07 Fault propagation is measured, not drawn

Accepted, 23 Dec 2026. A scripted cause-and-effect animation would show what I
expect. Instead the same scenario runs twice from the same seed, once without the
fault, and each signal is marked when it leaves the healthy run by more than three
sensor standard deviations. The order of those times is the propagation.

## D08 React Three Fiber instead of plain three.js

Accepted, 23 Dec 2026. The portfolio site uses plain three.js, which suits a scene
that runs by itself. Here the scene shares selection, overlays and equipment data
with panels around it, and one component tree avoids keeping two copies in sync.
Per-frame motion still bypasses React and writes to objects directly.

## D09 uPlot for time series

Accepted, 23 Dec 2026. D3 would mean writing the axes, cursor and zoom. Larger
chart libraries redraw slowly with tens of thousands of points. uPlot is small,
draws to canvas and has cursor sync built in. Small multiples and bars are plain
SVG, as in BuildScope.

## D10 Open: decisions for checkpoint A

Proposed. Listed with options in `PROGRESS.md`.
