# Decision log

Decisions that shaped the code, with the alternatives and the cost. All were made on
23 December 2026 and are in effect. A decision that changes gets a new entry.

| # | Decision |
|---|---|
| [D01](#d01-engine-as-a-c-library-in-the-service-process) | Engine as a C++ library in the service process |
| [D02](#d02-one-fixed-step-rk4-for-every-continuous-state) | One fixed-step RK4 for every continuous state |
| [D03](#d03-discrete-logic-between-integration-steps) | Discrete logic between integration steps |
| [D04](#d04-sqlite-only) | SQLite only |
| [D05](#d05-json-frames-newest-wins) | JSON frames, newest wins |
| [D06](#d06-own-random-generator-and-normal-distribution) | Own random generator and normal distribution |
| [D07](#d07-fault-propagation-is-measured) | Fault propagation is measured |
| [D08](#d08-react-three-fiber) | React Three Fiber |
| [D09](#d09-uplot-for-time-series) | uPlot for time series |
| [D10](#d10-scene-labels-in-one-html-overlay) | Scene labels in one HTML overlay |
| [D11](#d11-only-independent-parameters-can-be-changed) | Only independent parameters can be changed |
| [D12](#d12-scope-after-the-first-stage) | Scope after the first stage |
| [D13](#d13-coolant-pump-fitted-to-a-catalogue) | Coolant pump fitted to a catalogue |
| [D14](#d14-energy-from-the-engines-counters) | Energy from the engine's counters |
| [D15](#d15-the-demo-runs-the-engine-in-the-browser) | The demo runs the engine in the browser |

## D01 Engine as a C++ library in the service process

- **Considered:** ctypes over a C ABI, a separate engine process, NumPy or Numba.
- **Chosen:** pybind11. The engine is stateful and object-shaped, NumPy arrays cross the
  boundary without hand-written marshalling, and the GIL is released while stepping.
  ctypes would need a flat C API that repeats every struct. A separate process adds a
  protocol without a second consumer.
- **Cost:** installing needs a compiler, and a crash in the engine takes the service
  down. The engine therefore validates its input and runs under ASan and UBSan in CI.

## D02 One fixed-step RK4 for every continuous state

- **Considered:** explicit Euler, Heun, adaptive RK45, implicit methods, a different step
  per subsystem.
- **Chosen:** RK4 at 2 ms. The fastest mode is a motor settling to its slip, 4.8 ms. The
  thermal modes are thousands of times slower, so the system is stiff in principle, but
  the engine still runs about 1500 times faster than real time. A fixed step keeps runs
  reproducible.
- **Measured:** Euler, Heun and RK4 give the same temperatures. RK4 keeps the energy
  balance four orders of magnitude tighter than Euler, which makes the audit sensitive to
  mistakes. See [validation.md](validation.md#step-size-and-method).

## D03 Discrete logic between integration steps

Part movement, robot phases, the press sequence, the unloading valve and motor trips are
updated once per step with the continuous state frozen. Events are late by at most one
step. Locating them exactly was rejected: more code than the error justifies.

## D04 SQLite only

- 32 signals once per simulated second are about 115,000 rows per simulated hour. SQLite
  in WAL mode handles that without setup.
- **TimescaleDB** would add rollups and retention. One table and one delete statement
  cover this scale.
- **Redis** is for fan-out between processes. There is one process.
- **MQTT** is for devices. There are none.
- **PostgreSQL** was considered as a second backend and dropped. The project has one
  user on one machine.

## D05 JSON frames, newest wins

A frame is about 2.5 kB at up to 20 per second, too little to justify a binary format.
Each client has a queue of four frames. When it is full the oldest is dropped and
counted. History is read from the database, never from the stream, so a slow client
loses smoothness and no data.

## D06 Own random generator and normal distribution

`std::normal_distribution` may differ between standard libraries, which would break
reproducibility between platforms. Noise is a hash of seed, stream and index followed by
a Box-Muller transform. It has no state, so a fault cannot shift the noise of other
signals, which D07 depends on. Bitwise equality is claimed only for one binary, because
`std::sin` and `std::pow` differ between math libraries.

## D07 Fault propagation is measured

The same scenario runs twice from the same seed, once without the fault. A signal counts
as affected when it leaves the healthy run by more than three sensor standard deviations,
and the order of those times is the propagation. A scripted animation of cause and effect
was rejected because it would show an expectation instead of a result.

## D08 React Three Fiber

The scene shares selection, overlays and equipment data with the panels around it. One
component tree avoids keeping two copies in sync, which plain three.js would need.
Per-frame motion bypasses React and writes to the objects directly.

## D09 uPlot for time series

Small, draws to canvas, and has cursor sync built in. D3 would mean writing axes, cursor
and zoom. Larger chart libraries redraw slowly with tens of thousands of points.

## D10 Scene labels in one HTML overlay

The `Html` helper of drei starts one React tree per label, and leaving the screen raised a
DOM error in one of them. `scene/Anchors.tsx` draws all labels in one tree, and the render
loop moves them with a projection.

## D11 Only independent parameters can be changed

Raising the pump's shut-off head without its shaft power gave an efficiency of 135 %. The
energy audit cannot notice that, because it only checks that nothing is counted twice.
Pump curves and motor data are now fixed sets. The remaining parameters are fuzzed for
stability.

## D12 Scope after the first stage

| Question | Decision |
|---|---|
| Publication | Public from the first working stage. Changes arrive as small pull requests. |
| Die temperature | The water-cooled die is too cold for aluminium forging. It will be heated to 250 to 300 °C and the interlock reworked. |
| Second database | None (D04). |
| Trying it without installing | The engine compiled to WebAssembly, running in the browser. |
| Machine learning | z-score and EWMA baselines first. Isolation Forest stays only if it beats them on runs it has not seen. The hydraulic leak, which raises no alarm today, is the test case. |
| Real data | The coolant pump follows a manufacturer's catalogue (D13). |

## D13 Coolant pump fitted to a catalogue

- **Pump:** Pedrollo CP 160B, 1.5 kW, 60 Hz. Its catalogue prints the head as a table, and
  2 L/s lies in the middle of its curve.
- **Head and power keep two terms.** A third would lower the largest error from 0.83 m to
  0.57 m and from 48 W to 22 W. The table is rounded to 0.5 m and the power was read off a
  graph to about 30 W, so the gain is within the uncertainty of the data. The operating
  point also stays a closed formula.
- **Required suction head uses the cube of the flow.** The square was wrong by 0.6 m,
  four times the reading error.
- **Consequences:** suction blockage was raised from 15-fold to 25-fold resistance,
  because this pump needs less suction head than the typical values used before. It also
  needs 1.3 kW at the shaft instead of 1.1 kW, which moved the result of
  [experiment 001](experiments/001-blocked-pump-motor.md).
- **Not from the catalogue:** the loop resistance, the motor data, and how much head
  cavitation takes away.

## D14 Energy from the engine's counters

- **Considered:** integrating the stored power readings (1 Hz), integrating the 10 Hz
  samples before they are thinned, or copying the engine's energy counters.
- **Chosen:** counters. The engine already integrates each consumer's power for its energy
  balance. Integrating 1 Hz readings of a load that switches between 4 and 17 kW was 2.5 %
  off over two minutes.
- **Whole minutes:** the live loop stops there to read the meter, so demand intervals of
  1, 5 and 15 minutes need no interpolation.
- **Peak demand and load factor use complete intervals only.** A short average is not
  comparable with a full one.
- **The tariff lives in the browser.** It belongs to the person at the screen, not to a
  session.
- **Cost:** a session that ends without its closing reading loses up to one minute.
- **Not built:** time-of-use prices, power factor and reactive power.

## D15 The demo runs the engine in the browser

- **Considered:** a hosted Python service, a recorded session played back, or the engine
  compiled to WebAssembly.
- **Chosen:** WebAssembly. A hosted service costs money, needs accounts or limits, and
  gives every visitor the same cell. A recording cannot react. The C++ engine compiles
  unchanged and runs at several hundred times real time in the browser.
- **One description of the engine.** `bindings/describe.hpp` turns the tables and the
  state into objects for both languages, so a field cannot exist on one side only.
- **Alarms moved from Python into the engine,** because the demo would otherwise need a
  second implementation. The old and the new version gave the same events for 120,000
  random samples before the old one was removed.
- **`@backend` is chosen at build time.** Screens call one interface, implemented by the
  service client and by a Web Worker. The worker keeps slow drawing from slowing the
  simulation.
- **Cost:** a second toolchain in CI, and some session bookkeeping (pacing, rollups,
  spectrum) that exists in Python and in TypeScript. The energy report and the scenario
  lab are left out of the demo to keep that part small.
