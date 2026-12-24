# Architecture

One process, one user, one machine. A C++ engine computes the plant, a Python
service paces it, stores readings and streams frames, and a browser draws them.

## Requirements

| # | Requirement | Checked by |
|---|---|---|
| R1 | Every number on screen comes from the engine or is computed from it | a test that forbids random numbers in `web` |
| R2 | Same parameters, seed and actions give the same run, bit for bit | snapshot and determinism tests |
| R3 | Energy in equals energy out plus energy stored | an energy meter per flow, compared with the stored energy in the tests |
| R4 | Each model states its units, assumptions, limits and a reference case | [engineering-models.md](engineering-models.md), [validation.md](validation.md) |
| R5 | A fault changes a physical parameter, never an output | the fault table in `plant.cpp` |
| R6 | Runs with Python, Node and a C++ compiler, nothing else | CI on Ubuntu and macOS |
| R7 | A slow browser cannot slow or grow the server | bounded client queues, tested |

Out of scope: connections to real devices, multiple users, computational fluid
dynamics, finite elements and controller tuning.

## Components

```mermaid
flowchart LR
    subgraph Browser["Browser (web)"]
        Store["live store<br/>newest frame, readings, events"]
        Scene["3D cell<br/>React Three Fiber"]
        Panels["panels and charts"]
        Store --> Scene
        Store --> Panels
    end

    subgraph Service["Python service"]
        API["forge/api<br/>FastAPI, loopback only"]
        Live["forge.live<br/>pacing, fan-out"]
        Exp["forge.experiment<br/>twin runs"]
        Run["forge.run<br/>one simulation, one clock"]
        DB["forge.store"]
        API --> Live
        API --> Exp
        API --> DB
        Live --> Run
        Live --> DB
        Exp --> Run
    end

    Engine["C++ engine<br/>models, plant, sensors, alarms"]
    File[("SQLite")]

    Run -- "pybind11" --> Engine
    DB --> File
    API -- "WebSocket, newest frame" --> Store
    Panels -- "REST: actions, history" --> API
```

### Without the service

`npm run build:demo` replaces the service by the engine itself, compiled to WebAssembly.
The result is a static site.

```mermaid
flowchart LR
    Panels["panels, charts, 3D cell"] <-- "@backend" --> Client["backend/browser.ts"]
    Client <-- messages --> Worker["Web Worker<br/>pacing, readings, events"]
    Worker -- embind --> Engine["C++ engine as WebAssembly"]
```

Screens only know the interface in `web/src/backend/types.ts`. The demo starts from a
stored warm state, keeps its readings in memory, and leaves out the energy report and the
scenario lab, which need the service.

## Boundaries

| Part | Knows about | Does not know about |
|---|---|---|
| `engine/` | physics, sensors, faults, alarms, time steps | Python, JavaScript, wall time, storage |
| `bindings/` | the engine's tables and state as objects | what they are used for |
| `forge/run.py` | the engine, a run's own clock | databases, clients |
| `forge/live.py` | pacing, persistence, subscribers | HTTP |
| `forge/store.py` | tables and queries | the physics; it only copies the engine version and signal table into each session |
| `forge/energy.py` | arithmetic on meter readings | the engine, the database, prices |
| `forge/api/` | HTTP, validation, access | physics |
| `web/` | frames and series | how they were computed |

## The step

`Plant::step` advances the cell by 2 ms:

1. Drives ramp, trips latch, the unloading valve switches.
2. Inputs are frozen: ambient, billet load, press demand, robot power, fault effects.
3. One RK4 step moves the 25 continuous states.
4. The billet in the die loses the heat the die received and keeps the forming work.
5. Billets move, then the press sequence, then the robots.

`Plant::derivative` is the only function that evaluates the physics. The same call
fills the values the sensors read, so readings and equations share one source. The
[exception](engineering-models.md#induction-motors) is motor power while a drive ramps.

## A frame

Every 50 ms of wall time the live loop asks the engine for `speed x elapsed` seconds,
keeps the readings that fall on whole simulated seconds, passes them to the alarm monitor and
publishes one frame of about 2.5 kB. Each client has a queue of four frames; when it is
full the oldest goes. Once per second pending readings and events are written in one
transaction.

History never comes from the stream. A client that reconnects, or notices from
`event_count` that it missed events, reads them from the database.

If the database refuses writes, the readings wait in memory and are retried. After
20,000 rows the run pauses, because continuing would lose data, and the frame carries the
reason to the interface.

## Storage

```mermaid
erDiagram
    sessions ||--o{ readings : "1 per signal and second"
    sessions ||--o{ rollups : "10 s, 60 s and 300 s"
    sessions ||--o{ events : "alarms and actions"
    sessions ||--o{ meter_readings : "energy counters, 1 per minute"
```

A missing row means nothing was recorded. A row with an empty value means the sensor
was polled and did not answer. Queries pick the finest resolution that fits the
requested number of points and return minimum, mean and maximum, so a spike stays
visible at every zoom level.

The key of the readings is (session, signal, time), so one signal over a time range is
one contiguous read. A write names every signal, so it uses the whole key as well.

Energy has its own path. The engine integrates the electrical power of each consumer
as a state of the model. The live loop stops at every whole simulated minute, copies
those counters into `meter_readings`, and once more when a session closes.
`forge/energy.py` turns differences of readings into totals, demand per interval and
the energy balance, so every number is an exact mean over its interval, as with a
utility meter. Peak demand only counts intervals that were completed. For the live
session the report also uses the readings that are not written yet.

A session ends after 24 simulated hours, about 70 MB. Raw readings are kept for the
five newest sessions, rollups and events for a hundred. Both limits are applied in the
transaction that creates a session.

## Determinism

Engine time is a step counter times the step, never a sum. Noise is a hash of seed,
stream and index. `PlantState` is trivially copyable, so a snapshot is a copy of the
bytes and a restored run continues bit for bit. Its header holds the step and a hash of
the parameters, and a snapshot from another plant is refused. GCC and Clang builds agree bit for
bit on the machine used here because multiply-adds are not contracted and both use
the same math library. Another math library may differ in the last digit, so
equality across platforms is not claimed.

## The 3D view

Geometry is built from primitives in code and merged per material, so the cell needs
no model files. Objects that move read the newest frame in the render loop and write
to the scene graph directly; React only re-renders for selection and mode changes.
Positions are interpolated between the last two frames.

Shafts and the fan are drawn slower than they turn, and billets 1.5 times larger than
they are. Everything else has the scale and speed of the simulation.
