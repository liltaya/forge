# FORGE

FORGE simulates an aluminium forging cell and shows it as a live 3D model. A conveyor
feeds hot billets to two robots and a hydraulic press, and a coolant loop keeps the die,
the hydraulic oil and the largest motor from overheating. You can run the cell, inject
faults, and follow how they spread from machine to machine.

**[Run it in your browser](https://liltaya.github.io/forge/)**, nothing to install.

![Overview of the cell after the coolant pump has tripped: billets queue on the belt, the press is held because the die is too hot, and three machines carry warning or alarm marks](docs/images/overview.png)

The picture shows one fault. The cooling air of the 1.5 kW pump motor is blocked, and
after 43 minutes the motor trips. The coolant stops, the die heats up, the press
interlock holds, and the belt fills. None of that chain is scripted: it follows from the
coupled equations. [Experiment 001](docs/experiments/001-blocked-pump-motor.md) has the
numbers.

FORGE is an educational simulation. There is no physical plant behind it, and it must not
be connected to equipment.

## Quickstart

Requires Python 3.12, Node 22, CMake 3.22 and a C++20 compiler, on macOS or Linux.

```bash
git clone https://github.com/liltaya/forge.git
cd forge
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
(cd web && npm ci && npm run build)
forge serve
```

Open <http://127.0.0.1:8000>. Scenarios also run from the command line:

```bash
forge run examples/scenarios/pump-motor-overheats.json
```

## Screens

| Screen | Shows |
|---|---|
| Overview | the cell in 3D with temperature, power, flow and sensor views, key readings, alarms and a timeline |
| Inspector | one machine with its parts, readings, set points, vibration spectrum and motor data |
| Telemetry | up to four signals on synchronised charts, comparison with an earlier session, CSV and JSON export |
| Energy | consumption, peak demand and load factor, cost with an editable tariff, shares by machine, energy balance |
| Scenario lab | the same run with and without a fault, and the order in which readings diverged |

![Scenario lab: a diagram of the machines the fault reached and after how long, a table comparing the healthy run with the faulty one, and six charts](docs/images/lab.png)

## Architecture

```mermaid
flowchart LR
    Engine["Engine, C++20<br/>physics, sensors, faults, alarms"] -- pybind11 --> Service["Service, Python<br/>pacing, storage, analysis"]
    Service --> DB[("SQLite")]
    Service -- "WebSocket, REST" --> Web["Interface, TypeScript<br/>React, three.js"]
```

- **Engine.** 25 continuous states integrated with fixed-step RK4 at 2 ms: three induction
  motors with thermal networks, a centrifugal pump with cavitation, heat exchangers, a
  hydraulic accumulator with temperature-dependent leakage, bearing life and vibration.
  Conveyor, press and robot logic runs between steps. Every heat and power flow is
  metered, so the energy balance of a run can be checked.
- **Faults.** Nine kinds. Each changes a physical parameter and never an output.
- **Service.** FastAPI streams the newest state and stores one reading per signal and
  simulated second, with rollups. Slow clients lose frames, not data.
- **Interface.** All machines are built in code, without model files. Every moving part
  reads the engine state.
- **Browser demo.** The same engine compiled to WebAssembly, in a Web Worker, without the
  service. It leaves out the energy report and the scenario lab.

| Document | Content |
|---|---|
| [Engineering models](docs/engineering-models.md) | equations, parameters, assumptions and limits of every model |
| [Architecture](docs/architecture.md) | requirements, boundaries, data flow, storage |
| [Decisions](docs/decisions.md) | alternatives that were considered and what each choice costs |
| [Validation](docs/validation.md) | reference cases, balances, mutation checks, defects found, open work |
| [Design system](docs/design-system.md) | colour, type and layout rules of the interface |
| [Roadmap](docs/roadmap.md) | next steps and known issues |

## Results

| Measure | Result |
|---|---|
| Energy balance error over one simulated hour | 4e-9 of the energy that went in |
| Reference cases from closed forms, standards and hand calculations | 21, all within tolerance |
| Coolant pump against the manufacturer's curves | head within 0.83 m, power within 48 W, suction head within 0.18 m |
| Tests | 99 engine, 136 service, 22 interface, 15 browser |
| Deliberate errors found by the tests | 81 of 82; [14 got through](docs/validation.md#mutation-checks) before the missing tests were written |
| Engine speed | about 1600 times real time on one 2.3 GHz core |

## Limitations

- Only the coolant pump is tied to manufacturer data. Everything else uses typical
  values, and nothing has been compared with a measurement.
- The die runs colder than real aluminium forging dies, which are heated.
- Bearing and cavitation vibration levels are signal models, not predictions.
- Heat exchangers react instantly, and the split of the coolant between its branches is
  fixed.
- There is no authentication, so the server only listens on loopback.

## Development

```bash
pip install -e ".[dev]"
ruff check . && ruff format --check . && mypy forge tests
pytest

cmake -S . -B build/dev && cmake --build build/dev
ctest --test-dir build/dev --output-on-failure

cd web
npm test
npx playwright install chromium && npm run e2e
```

The browser demo needs [Emscripten](https://emscripten.org) 4.0.9:

```bash
emcmake cmake -S . -B build/wasm -DCMAKE_BUILD_TYPE=Release
cmake --build build/wasm
(cd web && npm run build:demo && npm run e2e:demo)
```

`npm run dev` in `web` serves the interface with hot reload next to a running
`forge serve`.

### Authorship

I set the requirements and made the scope decisions in
[D12](docs/decisions.md#d12-scope-after-the-first-stage). The code, tests and documents so
far were written by an AI coding assistant to that brief and committed under my name, and
the reviews in the validation report were automated. Pull requests state who wrote each
change.

## License

[MIT](LICENSE)
