# Architecture

One process, one user, one machine. A C++ engine computes the plant, a Python
service paces it, stores readings and streams frames, and a browser draws them.

```mermaid
flowchart LR
    subgraph Browser["Browser (apps/web)"]
        Store["live store<br/>newest frame, readings, events"]
        Scene["3D cell<br/>React Three Fiber"]
        Panels["panels and charts"]
        Store --> Scene
        Store --> Panels
    end

    subgraph Service["Python service"]
        API["apps/api<br/>FastAPI, loopback only"]
        Live["forge.live<br/>pacing, fan-out"]
        Exp["forge.experiment<br/>twin runs"]
        Alarms["forge.alarms"]
        Run["forge.run<br/>one simulation, one clock"]
        DB["forge.store"]
        API --> Live
        API --> Exp
        API --> DB
        Live --> Run
        Live --> Alarms
        Live --> DB
        Exp --> Run
    end

    Engine["C++ engine<br/>models, plant, sensors"]
    File[("SQLite")]

    Run -- "pybind11" --> Engine
    DB --> File
    API -- "WebSocket, newest frame" --> Store
    Panels -- "REST: actions, history" --> API
```

## Boundaries

| Part | Knows about | Does not know about |
|---|---|---|
| `engine/` | physics, sensors, faults, time steps | Python, wall time, storage |
| `forge/run.py` | the engine, a run's own clock | databases, clients |
| `forge/live.py` | pacing, persistence, subscribers | HTTP |
| `forge/store.py` | tables and queries | the engine, except its version |
| `forge/energy.py` | arithmetic on meter readings | the engine, the database, prices |
| `apps/api` | HTTP, validation, access | physics |
| `apps/web` | frames and series | how they were computed |

There are no interfaces with a single implementation. Storage is SQLite and nothing
else.

## The step

`Plant::step` advances the cell by 2 ms:

1. Drives ramp, trips latch, the unloading valve switches.
2. Inputs are frozen: ambient, billet load, press demand, robot power, fault effects.
3. One RK4 step moves the 25 continuous states.
4. The billet in the die loses the heat the die received and keeps the forming work.
5. Billets move, then the press sequence, then the robots.

`Plant::derivative` is the only function that evaluates the physics. The same call
fills the values the sensors read, so a reading cannot disagree with the equations.

## A frame

Every 50 ms of wall time the live loop asks the engine for `speed x elapsed` seconds,
keeps the readings that fall on whole simulated seconds, updates the alarms and
publishes one frame of about 2.5 kB. Each client has a queue of four frames; when it is
full the oldest goes. Once per second pending readings and events are written in one
transaction.

History never comes from the stream. A client that reconnects, or notices from
`event_count` that it missed events, reads them from the database.

If the database refuses writes, the readings wait in memory and are retried. After
20,000 rows the run pauses, because continuing would lose data.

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
one contiguous read, and a write names every signal so that it uses the whole key too.

Energy has its own path. The engine integrates the electrical power of each consumer
as a state of the model. The live loop stops at every whole simulated minute, copies
those counters into `meter_readings`, and once more when a session closes.
`forge/energy.py` turns differences of readings into totals, demand per interval and
the energy balance, so every number is an exact mean over its interval, as with a
utility meter. Peak demand only counts intervals that were completed. For the live
session the report also uses the readings that are not written yet.

A session ends after 24 simulated hours, about 70 MB. Raw readings are kept for the
five newest sessions, rollups and events for a hundred.

## Determinism

Engine time is a step counter times the step, never a sum. Noise is a hash of seed,
stream and index. `PlantState` is trivially copyable, so a snapshot is a copy of the
bytes and a restored run continues bit for bit. GCC and Clang builds agree bit for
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
