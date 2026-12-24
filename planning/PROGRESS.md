# Progress

Read this first when picking the project up again.

**State on 23 December 2026:** milestones 01 to 21 are built and the repository is
public at <https://github.com/liltaya/forge>. Checkpoint A is decided (D12 in
`DECISIONS.md`). Stage 2 arrives as pull requests, one milestone each.

## Open with me

- The heated die (D12, C2). I make this change myself.
- Review and merge each pull request. Nothing is merged for me.
- The checks in `learning/OWNERSHIP.md`.

## What was built

| Milestones | Result | Check |
|---|---|---|
| 01 | portfolio analysis, specification, plan | this directory |
| 02 to 11 | C++ engine: models, line logic, nine faults, sensors, snapshots | 76 tests, energy balance 4e-9 |
| 12 to 15 | bindings, storage, live session, API, twin runs | 97 tests |
| 16 to 21 | interface with four screens | 12 logic tests, 10 browser tests, screenshots inspected |
| 34 | coolant pump fitted to the catalogue curves of a Pedrollo CP 160B | 4 engine tests against 23 catalogue points |
| 22 | energy screen: totals, demand, cost, shares, balance | report equals the engine counters to 12 digits; 19 new service tests, 4 logic tests, 2 browser tests |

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
- The first browser test of the energy screen failed because the report only saw
  meter readings that were already in the database, up to a second late. The report
  now also takes the readings that wait in memory, and a test asks for it at once.
- A third AI review of the pump and energy changes found five more defects before
  anything was merged, among them a load factor of 145 %. The list is in
  `docs/validation.md`.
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
