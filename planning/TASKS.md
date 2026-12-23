# Tasks

## Before stage 2

- [x] Decide C1 to C6 (D12)
- [ ] Heated die at 250 to 300 °C and a reworked interlock (mine, D12 C2)
- [ ] Clean-clone build on macOS, note unclear steps in the README
- [ ] Frame rate on a real GPU, into `docs/validation.md`
- [ ] First run of the CI workflow

## Stage 2, in order

- [ ] M34 Coolant pump fitted to a catalogue curve
- [ ] M22 Energy analytics: totals, peak demand, cost with an editable tariff
- [ ] M23 Dataset from many seeds and faults, split by run; z-score and EWMA detectors
- [ ] M24 Envelope spectrum on screen; Isolation Forest against the baselines
- [ ] M25 Degradation trend, remaining life with an interval, maintenance screen
- [ ] M26 Replay from stored telemetry, engine snapshots every five minutes
- [ ] M27 Report as a printable page that contains its own scenario file
- [ ] M28 Architecture and settings screens

## Small things noticed

- [ ] Volute surface is faceted up close
- [ ] The Isometric button resets the zoom each time
- [ ] The scenario lab cannot load a scenario file, only save one
- [ ] Parameters other than ambient temperature are only reachable through the API
- [ ] Two faults in one experiment need a scenario file
