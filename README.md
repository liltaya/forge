# FORGE

FORGE simulates a small aluminium forging cell and shows it as a live 3D model. A
conveyor feeds warm billets to two robots and a hydraulic press, and a coolant loop
keeps the die, the hydraulic oil and the largest motor from overheating. You can run
the cell, break it, and watch the damage travel from machine to machine.

![Overview of the cell after the coolant pump has tripped: billets queue on the belt, the press is held because the die is too hot, and three machines carry warning or alarm marks](docs/images/overview.png)

The picture above is one fault: something blocks the cooling air of the 1.5 kW pump
motor. It takes about 40 minutes to trip. Then the coolant stops, the die heats up, the press
interlock holds, and the belt fills. Nothing in the code describes that chain. It
comes out of the coupled equations.

It is a simulation for learning. There is no real plant behind it, the parameters are
typical values and not measurements, and it must never be connected to equipment.

## Run it

Requires Python 3.12 or newer, Node 22, CMake 3.22 and a C++20 compiler.

```bash
git clone https://github.com/liltaya/forge.git
cd forge
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
(cd apps/web && npm ci && npm run build)
forge serve
```

Open <http://127.0.0.1:8000>. The first start takes a few seconds, because the cell is
warmed up by two simulated hours of production.

Scenarios also run without the interface:

```bash
forge run examples/scenarios/pump-motor-overheats.json
```

## What it does

| Screen | Shows |
|---|---|
| Overview | the cell in 3D with temperature, power, flow and sensor views; readings, faults and a timeline of events |
| Inspector | one machine, taken apart if it has parts worth seeing; readings, set points, vibration spectrum, motor data |
| Telemetry | up to four signals on synchronised charts, limits, events, comparison with an earlier session, CSV and JSON export |
| Energy | energy, peak demand and load factor of a session, cost with your own tariff, shares by machine, and the energy balance of the cell |
| Scenario lab | an experiment run twice from the same seed, with and without the fault, and the order in which readings changed |

![Energy screen: energy, peak demand, load factor and cost of a session, a bar chart of mean power per five minutes that drops after the pump trip, shares by machine and the energy balance](docs/images/energy.png)

![Scenario lab: a diagram of the machines the fault reached and after how long, a table comparing the healthy run with the faulty one, and six charts](docs/images/lab.png)

## How it works

- **Engine, C++20.** Three induction motors with thermal models, a centrifugal pump
  with cavitation, counter-flow heat exchangers, a hydraulic accumulator with
  temperature-dependent leakage, bearing life, unbalance response, and the logic of
  the line. 25 continuous states, fixed-step RK4 at 2 ms.
- **Nine faults.** Each changes a physical parameter, never an output.
- **Service, Python.** FastAPI streams the newest state over a WebSocket and stores
  one reading per signal and simulated second in SQLite, with rollups. Energy is not
  integrated from those readings: the engine counts it, and the service stores the
  counters once per simulated minute.
- **Interface, TypeScript.** React and three.js. All machines are built in code; there
  are no model files.

The equations, parameters and limits of every model are in
[docs/engineering-models.md](docs/engineering-models.md), the structure in
[docs/architecture.md](docs/architecture.md), and the reasons for the main choices in
[planning/DECISIONS.md](planning/DECISIONS.md).

## Verified results

| Check | Result |
|---|---|
| Energy balance over one simulated hour | error of 4e-9 of the energy that went in |
| Models against closed-form solutions, hand calculations and standards | 17 reference cases, all within their tolerance |
| Coolant pump against the catalogue curves of a real pump | head within 0.83 m, power within 48 W, suction head within 0.18 m |
| Engine tests with GCC and Clang, and under ASan and UBSan | 76 of 76 |
| Service tests, browser tests including axe on every screen | 116 of 116, 12 of 12 |
| Energy report against the engine's energy counters | equal to 12 digits |
| Engine speed | about 1600 times real time on one 2.3 GHz core |
| Deliberate errors put into the code to test the tests | 31 of 32 found, seven of them only after a test was added |

Separate AI reviews found thirteen confirmed defects that all tests had missed, among
them a pump with an efficiency of 135 % and a load factor of 145 %. They are fixed and listed.
No person has reviewed the code yet.

Details, commands and the defects are in
[docs/validation.md](docs/validation.md).

## Limitations

- Nothing is validated against a measurement. Only the coolant pump follows the
  catalogue curves of a real pump, a Pedrollo CP 160B. Every other parameter is a
  typical value.
- Bearing and cavitation vibration levels are signal models, not predictions.
- The die runs colder than real aluminium forging dies, which are heated.
- Heat exchangers react instantly, branch flows are fixed shares, the die is one
  temperature.
- One user on one machine. There is no authentication, so the server only listens on
  loopback.
- Anomaly detection, remaining-life estimates, replay and reports are planned and not
  built. See [planning/IMPLEMENTATION_PLAN.md](planning/IMPLEMENTATION_PLAN.md).

## Development

```bash
pip install -e ".[dev]"
ruff check . && ruff format --check . && mypy forge apps tests
pytest

cmake -S . -B build/dev && cmake --build build/dev
ctest --test-dir build/dev --output-on-failure

cd apps/web
npm test
npx playwright install chromium && npm run e2e
```

`npm run dev` in `apps/web` serves the interface with hot reload next to a running
`forge serve`.

## How it was made

The first version was written by an AI coding assistant from my brief.
[AI_ASSISTANCE.md](AI_ASSISTANCE.md) says what the assistant did and what I did.

## License

MIT. See [LICENSE](LICENSE).
