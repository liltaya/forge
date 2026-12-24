# Roadmap

## Built

| Area | State |
|---|---|
| Engine: motors, coolant loop, hydraulics, conveyor, press, robots, bearings, nine faults | done |
| Coolant pump fitted to a manufacturer's catalogue | done |
| Service: live session, telemetry storage, rollups, export, twin runs | done |
| Interface: overview, inspector, telemetry, energy, scenario lab | done |
| Browser demo with the engine as WebAssembly | done |

## Next

| Step | Accepted when |
|---|---|
| Heated die at 250 to 300 °C with a reworked interlock | steady die temperature matches a hand calculation |
| Dataset from many seeds and faults, z-score and EWMA detectors | split by run, leakage test in place |
| Envelope spectrum on screen, Isolation Forest against the baselines | defect frequency found where theory puts it; the model stays only if it beats the baselines on unseen runs |
| Bearing degradation trend and remaining life | coverage of the uncertainty interval measured |
| Replay from stored telemetry and engine snapshots | a branch from a snapshot continues bit for bit |
| Printable report | reproduces from its own scenario file |
| v0.1.0 | clean-clone install from the tag |

## Known issues

- The scenario lab saves scenario files but cannot load them, and takes one fault. Files
  with several faults run through `forge run`.
- The browser demo is copied to its site by hand after `npm run build:demo`.
- Parameters other than the ambient temperature can only be set through the API.
- After a belt restart the throughput can read up to twice the press limit for a few
  minutes, because billets leave the belt in a burst.
- Motors have no electronic overload trip.
- Below 5 % of nominal flow the cooler outlet temperature is not meaningful.
- A warm start always runs for two hours. The default cell is then within 1.2 K of its
  settled temperatures, but one with much more coolant or a badly cooled belt motor is
  not, and its first readings still drift.
- Dependencies have lower bounds only, so a new release can break a build that worked.
