# Decision log

Status is `accepted` when built and tested, `proposed` when waiting for me.

The AI assistant chose and wrote D01 to D11 during stage 1, and D13 and D14 after it. I have not confirmed them
yet. When I have checked one, I add my name and the date to it, or replace it.

## D01 The engine is a C++ library called in-process through pybind11

Accepted, 23 Dec 2026.

- **Considered:** ctypes over a C ABI, a separate engine process, WebAssembly in
  the browser, NumPy or Numba in Python.
- **Why pybind11:** the engine is stateful and object-shaped, NumPy arrays cross
  the boundary without hand-written marshalling, and the GIL can be released
  while stepping. ctypes would need a flat C API that duplicates every struct. A
  separate process adds a protocol before there is a second consumer.
- **Cost:** a compiler is needed to install, and a crash in the engine takes the
  service down. The engine therefore throws on bad input and is run under ASan and
  UBSan.
- **Revisit if:** a static demo for the portfolio site is wanted. The engine has no
  dependencies, so an Emscripten build is realistic. Decided in D12, C4.

## D02 One fixed-step RK4 for every continuous state

Accepted, 23 Dec 2026.

- **Considered:** explicit Euler, Heun, RK4, adaptive RK45, implicit methods, a
  different step per subsystem.
- **Why:** the fastest mode is a motor settling to its slip, with a time constant of
  4.8 ms. Everything thermal is thousands of times slower, so the system is stiff in
  principle, but a 2 ms step still runs 1500 times faster than real time, so there is
  nothing to gain from an implicit solver. A fixed step keeps runs reproducible,
  which adaptive stepping does not.
- **Measured:** the temperatures are the same with Euler, Heun and RK4. What is left
  is the timing of events. RK4 is kept for its stability margin and because it keeps
  the energy balance four orders of magnitude tighter than Euler, which makes the
  audit sensitive to mistakes (`docs/validation.md`).

## D03 Discrete logic runs between integration steps

Accepted, 23 Dec 2026. Part movement, robot phases, the press sequence, the pump
unloader and trips are updated once per step with the continuous state frozen.
Events are therefore late by at most one step. Locating events exactly was
rejected as more code than the error justifies.

## D04 SQLite only, no PostgreSQL, TimescaleDB, Redis or MQTT

Accepted, 23 Dec 2026.

- **Volume:** 32 signals once per simulated second is about 115,000 rows per
  simulated hour. SQLite in WAL mode handles that and needs no setup.
- **TimescaleDB** would provide rollups and retention. One rollup table and one
  delete statement cover this scale.
- **Redis** is for fan-out between processes. There is one process.
- **MQTT** is for devices. There are none, and adding a broker would only move data
  from one part of a process to another.
- **PostgreSQL** was left open until checkpoint A and then dropped (D12, C3). It is
  not tested, so it is not claimed. SQLAlchemy Core stays because the queries are
  written with it, not as a promise of a second database.

## D05 Telemetry frames are JSON, newest wins

Accepted, 23 Dec 2026. A frame is about 2.5 kB at up to 20 per second, which does not
justify a binary format I would then have to debug. Each client has a queue of
four frames. When it is full the oldest is dropped and counted. History is never
taken from the stream; it is read from the database, so drops cost smoothness and
not data.

## D06 Own random generator and normal distribution

Accepted, 23 Dec 2026. `std::normal_distribution` is allowed to differ between
standard libraries, which would break R2 between macOS and Linux. A hash of seed,
stream and index with a Box-Muller transform is thirty lines. It also has no state, so
a fault cannot shift the noise of other signals, which D07 depends on. Bitwise equality is only claimed for the
same binary: `std::sin` and `std::pow` also differ between platforms.

## D07 Fault propagation is measured, not drawn

Accepted, 23 Dec 2026. A scripted cause-and-effect animation would show what I
expect. Instead the same scenario runs twice from the same seed, once without the
fault, and each signal is marked when it leaves the healthy run by more than three
sensor standard deviations. The order of those times is the propagation.

## D08 React Three Fiber instead of plain three.js

Accepted, 23 Dec 2026. The portfolio site uses plain three.js, which suits a scene
that runs by itself. Here the scene shares selection, overlays and equipment data
with panels around it, and one component tree avoids keeping two copies in sync.
Per-frame motion still bypasses React and writes to objects directly.

## D09 uPlot for time series

Accepted, 23 Dec 2026. D3 would mean writing the axes, cursor and zoom. Larger
chart libraries redraw slowly with tens of thousands of points. uPlot is small,
draws to canvas and has cursor sync built in. Small multiples and bars are plain
SVG, as in BuildScope.

## D10 Labels over the 3D view are ordinary HTML

Accepted, 23 Dec 2026. The first version used the `Html` helper of drei, which starts
one React tree per label. Leaving the screen raised a DOM error in one of them. Now one
tree draws all labels and the render loop moves them with a projection
(`scene/Anchors.tsx`, 50 lines).

## D11 Only parameters that stand alone can be changed

Accepted, 23 Dec 2026. The pump's shut-off head could be raised without its shaft
power, which gave an efficiency of 135 %, and the energy audit did not notice, because
it only checks that nothing is counted twice. Pump curves and motor data sheets are now
fixed sets. The remaining parameters are fuzzed for stability.

## D12 Checkpoint A: what comes after stage 1

Accepted, 23 Dec 2026. These six are mine. I chose from the options the assistant
laid out in `PROGRESS.md`, and in each case I took its recommendation. Where I later
find a reason of my own, or change my mind, I add it here.

| # | Question | Decision |
|---|---|---|
| C1 | When does the repository go public? | Now, as work in progress. Changes arrive as small pull requests from here on. |
| C2 | Is the forging process realistic enough? | No. The die gets heated to 250 to 300 °C and the interlock is reworked. I make this change myself. |
| C3 | PostgreSQL? | Dropped. SQLite stays the only storage (see D04). |
| C4 | How can people try it without installing? | The engine compiled to WebAssembly, running live on the portfolio site. |
| C5 | How far does machine learning go? | z-score and EWMA baselines first. Isolation Forest stays only if it beats them on runs it has not seen. The hydraulic leak is the test case. |
| C6 | Tie one machine to a real data sheet? | Yes, the coolant pump. |

## D13 The coolant pump follows a catalogue, with the simplest curves that fit

Accepted, 23 Dec 2026. Follows from D12, C6.

- **Pump:** Pedrollo CP 160B, 1.5 kW, 60 Hz. It was chosen because its catalogue
  prints the head as a table, and because 2 L/s lies in the middle of its curve.
- **Head and power keep two terms each.** A third term lowers the largest error from
  0.83 m to 0.57 m and from 48 W to 22 W. The table is rounded to 0.5 m and the power
  was read off a graph to about 30 W, so the gain is inside the uncertainty of the
  data. The analytic operating point also stays a one-line formula.
- **Required suction head changes form,** from the square to the cube of the flow.
  Here the simpler form was wrong by 0.6 m, three times the reading error.
- **Consequence 1:** the real pump needs less suction head than the invented one, and
  a 15-fold suction blockage no longer cavitated. Full severity of that fault now
  means 25-fold. The fault is calibrated to cavitate. It is not a measured strainer.
- **Consequence 2:** the real pump needs 1.3 kW at the shaft, not 1.1 kW. Experiment
  001 was rerun and its report says what moved.
- **Not from the catalogue:** the loop resistance, the motor data, and how much head
  cavitation takes away.

## D14 Energy comes from the engine's counters, not from power samples

Accepted, 23 Dec 2026.

- **Considered:** integrating the stored power readings (one per second), integrating
  the 10 Hz samples before they are thinned, or copying the engine's energy counters.
- **Why counters:** the engine already integrates each consumer's power for its energy
  balance, with the same RK4 as everything else. A copy of those states once per
  simulated minute costs one small row. Integrating one-per-second readings of a load
  that switches between 4 and 17 kW was 2.5 % off over two minutes (measured, see
  `docs/validation.md`).
- **Readings on whole minutes:** the live loop splits its advance there. Demand
  intervals of 1, 5 and 15 minutes then need no interpolation.
- **Peak demand ignores an interval that was not finished.** A short average is not
  comparable with a full one, and a utility does not bill one either. The load factor
  is the mean of the complete intervals over that peak, so it cannot exceed one. The
  first version divided the average of the whole session by the peak, and a review
  showed 145 % for a session whose busiest interval was the unfinished one.
- **The tariff lives in the browser.** It is two numbers that belong to the person at
  the screen, not to a session. The defaults are examples and are labelled so. Cost
  is computed in `apps/web/src/energy.ts` and tested there.
- **Cost:** a session that ends abnormally, without the closing reading, loses up to
  one minute of energy from its report.
- **Not built:** time-of-use prices, power factor, and reactive power. The motor model
  has a current but no phase angle worth billing.

