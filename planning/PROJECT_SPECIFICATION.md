# Project specification

FORGE simulates a small aluminium forging cell and shows it as a live 3D digital
twin. The physics runs in a C++20 engine, a Python service streams and stores the
telemetry, and a React application lets you operate the cell, break it and see
why the breakage spreads.

"Digital twin" is used loosely: there is no physical counterpart. FORGE is a
simulation for learning and must never be connected to real equipment.

## The plant

Warm billets arrive on a belt. Robot R-201 loads each one into a hydraulic press,
the press forges it, robot R-202 puts it back on the belt. A coolant loop removes
heat from the die, the hydraulic oil and the largest motor.

| Tag | Equipment | Modelled in the engine |
|---|---|---|
| CV-101 | Belt conveyor, 0.75 kW motor M-101 | motor, gearbox, belt friction, parts on the belt |
| R-201, R-202 | Robot arms | cycle, joint motion, electrical power |
| PR-301 | Hydraulic press | stroke sequence, oil demand, die temperature |
| HPU-301 | Hydraulic power unit, 15 kW motor M-301 | motor, pump, accumulator, leakage, oil temperature |
| P-401 | Coolant pump, 1.5 kW motor M-401 | motor, pump curve, loop flow, NPSH and cavitation |
| CT-401 | Dry cooler with a variable-speed fan | heat rejection, fan power |
| T-401 | Coolant tank | bulk temperature |

Cabinets, trays, barriers, columns and secondary pipework are scenery. They have
no model behind them and the interface never attaches values to them.

### Why this plant

It is small enough to explain on a whiteboard, and every machine depends on
another one: no coolant flow means hot oil, hot oil leaks more, leakage makes the
hydraulic motor work harder, and a hot die stops the press, which backs parts up
on the belt. A fault anywhere has somewhere to go.

## Users and what they do

1. **Operator view.** Watch the cell, change speed and set points, see alarms.
2. **Engineer view.** Inspect a machine, compare signals, inject a fault, compare
   the run with an identical healthy run.
3. **Reviewer view.** Someone reading the repository for ten minutes who wants to
   know what is real, how it was checked and what it cannot do.

## Requirements that shape the design

| # | Requirement | How it is checked |
|---|---|---|
| R1 | Every number on screen comes from the engine or is computed from it | no random numbers in `apps/web`, checked by a test |
| R2 | Same parameters, seed and actions give the same run, bit for bit | snapshot and replay tests |
| R3 | Energy in equals energy out plus energy stored | audited every step, residual shown in the interface |
| R4 | Each model has units, assumptions, limits and at least one reference case | `docs/engineering-models.md`, `docs/validation.md` |
| R5 | A fault changes physical parameters, never outputs directly | code review rule, fault table in the engine |
| R6 | Runs on a laptop with Python, Node and a C++ compiler, nothing else | clean-clone test |
| R7 | A slow browser cannot slow or grow the server | bounded client queues, tested |
| R8 | Predictions are labelled as predictions, readings as simulated readings | interface rule in the design system |

## Out of scope

Real device connectivity (OPC UA, Modbus, PLCs), multiple users and accounts,
computational fluid dynamics, finite elements, and control-system tuning.
