# Progress

Read this first when picking the project up again.

**State on 23 December 2026:** milestones 01 to 21 are built. Stage 1 waits at
checkpoint A. Nothing is on GitHub yet.

## Checkpoint A: decisions for Taya

Each has a recommendation, but the choice and the reason for it should be yours. Write
both into `DECISIONS.md`.

| # | Question | Options | Recommendation |
|---|---|---|---|
| C1 | When does the repository go public? | now, as work in progress; or at v0.1.0 | Now, with small pull requests from here on. The first commits are large because stage 1 was built in one day, and AI_ASSISTANCE.md says so. |
| C2 | Is the forging process realistic enough? | keep the cold die and say so; heat the die to 250 to 300 °C and rework the interlock; call it a warm trimming press | Rework the die. It is a good first change to make yourself: one parameter group, one interlock, clear tests. |
| C3 | PostgreSQL? | build and test it in M30; or drop it and stay with SQLite | Drop it, unless a job you want asks for it. Flask-service already shows PostgreSQL. |
| C4 | How should people try it without installing? | engine compiled to WebAssembly on the portfolio site; or a recorded demo | WebAssembly. The engine has no dependencies, and a live demo is worth more than a video. It adds about one milestone. |
| C5 | How far should machine learning go? | baselines only; or baselines against Isolation Forest | Both, but only keep Isolation Forest if it beats the baseline on runs it has not seen. The hydraulic leak is the test case: it costs 54 % more energy and raises no alarm. |
| C6 | Tie one machine to a real data sheet? | yes, the pump or M-401; or keep typical values | Yes, the pump. It turns "typical" into "compared with a catalogue curve", which is the strongest validation available without hardware. |

## What was built

| Milestones | Result | Check |
|---|---|---|
| 01 | portfolio analysis, specification, plan | this directory |
| 02 to 11 | C++ engine: models, line logic, nine faults, sensors, snapshots | 73 tests, energy balance 4e-9 |
| 12 to 15 | bindings, storage, live session, API, twin runs | 97 tests |
| 16 to 21 | interface with four screens | 12 logic tests, 10 browser tests, screenshots inspected |

Results and commands are in `docs/validation.md`.

## What went wrong on the way

These happened to the assistant while it built stage 1.

- A test compared against garbage: it kept a reference into a temporary returned by
  `flows()`. Copying the value fixed it.
- npm could not resolve the dependencies and ran for five minutes. The cause was
  three.js 0.188 against a package that needs less than 0.188. It is pinned to 0.187,
  the version the portfolio site uses.
- `row.t` in SQLAlchemy is not the column `t` but the whole row. mypy found it.
- Half the turned parts were invisible from outside, because the direction of a lathe
  profile decides which side of a surface is drawn.
- The label helper of drei raised DOM errors when a screen closed (D10).
- Two separate AI reviews found ten defects that the tests had missed. The list is in
  `docs/validation.md`.

## Known limitations

- Only seen on Linux with a software renderer. Frame rate, macOS and the CI workflow
  are untested.
- Cold runs hide slow departures, because the warm-up counts as scatter. The lab always
  starts warm.
- Departures closer than a minute have no meaningful order.
- After a belt restart the throughput can read up to twice the press limit for a few
  minutes, because billets leave the belt in a burst.
- No electronic overload trip on the motors.
- Below 5 % of nominal flow the cooler outlet temperature means little.
