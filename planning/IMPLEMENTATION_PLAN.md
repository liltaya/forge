# Implementation plan

35 milestones in three stages. Numbers 34 and 35 were added at checkpoint A and keep
their numbers, so that older notes still point at the right milestone. Each one ends with something that works and a
recorded check. A stage ends at a checkpoint where I decide what comes next.

Definition of done for every milestone: acceptance check passes, tests written
for behaviour that could break, documents updated, limits recorded in
`PROGRESS.md`.

## Stage 1: a plant you can trust and operate

| M | Deliverable | Acceptance |
|---|---|---|
| 01 | Portfolio analysis, specification, plan | this directory |
| 02 | Engine skeleton, integrators | observed order 1, 2 and 4 on a problem with a known solution |
| 03 | Induction motor and winding/frame thermal network | matches the Kloss curve and the two-node steady state |
| 04 | Pump and coolant loop | matches the analytic operating point and the affinity laws |
| 05 | Heat exchangers | matches the counter-flow effectiveness-NTU limits |
| 06 | Hydraulic unit with accumulator | gas law and oil volume balance hold |
| 07 | Conveyor, robots and line logic | throughput equals the bottleneck rate |
| 08 | Bearing life and vibration | matches ISO 281 L10 and the closed-form unbalance response |
| 09 | Coupled plant with an energy audit | residual below 1e-6 of energy in over one hour |
| 10 | Nine faults | each one moves its primary signal and at least one downstream signal |
| 11 | Sensors, snapshots, determinism | restored run is bitwise equal to the original |
| 12 | Python bindings | engine results identical through Python |
| 13 | Telemetry storage, rollups, retention, export | rollups equal a direct aggregate |
| 14 | Live session, REST, WebSocket | reconnect loses no stored data, a stalled client is bounded, shutdown stores everything once |
| 15 | Twin runs and fault propagation | the healthy twin is identical until the fault starts |
| 16 | Web shell and design system | contrast checked, keyboard usable |
| 17 | 3D cell | every moving part reads engine state |
| 18 | Factory overview | screenshots inspected |
| 19 | Equipment inspector with exploded views | screenshots inspected |
| 20 | Telemetry explorer | synchronised zoom, thresholds, export |
| 21 | Scenario laboratory | baseline against fault, propagation order |

The heated die (D12, C2) is not a milestone here. It is my own first change.

**Checkpoint A.** Decided on 23 Dec 2026, see D12 in `DECISIONS.md`.

## Stage 2: analysis

| M | Deliverable | Acceptance |
|---|---|---|
| 34 | Coolant pump fitted to a published catalogue curve | model within a stated tolerance of every catalogue point used |
| 22 | Energy analytics | totals equal the engine's energy counters |
| 23 | Synthetic dataset and baseline detectors (z-score, EWMA) | split by run, leakage test |
| 24 | Vibration spectrum and Isolation Forest comparison | defect frequency found where theory puts it; Isolation Forest kept only if it beats the baselines on unseen runs |
| 25 | Degradation, remaining life, maintenance screen | coverage of the uncertainty interval measured |
| 26 | Replay, with engine snapshots stored for it | scrubbing matches stored telemetry, a branch from a snapshot continues bit for bit |
| 27 | Engineering reports | report reproduces from its own metadata |
| 28 | Architecture and settings screens | diagram generated from live status |

**Checkpoint B.**

## Stage 3: release

| M | Deliverable | Acceptance |
|---|---|---|
| 29 | End-to-end, visual regression, accessibility, performance | recorded numbers, no invented budgets |
| 30 | Docker Compose, CI on two platforms | clean-clone install in CI |
| 31 | Threat model and security review | findings fixed or listed |
| 35 | Engine compiled to WebAssembly, live demo on the portfolio site | same state as the native engine after one simulated hour |
| 32 | Identity, landing page | no staged screenshots |
| 33 | Case study, audits, v0.1.0 | installation from the tag |

**Checkpoint C.**
