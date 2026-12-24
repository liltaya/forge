# Validation

These checks show that the equations are solved correctly and that the code does what
[engineering-models.md](engineering-models.md) says. No measurement of a real machine
was available. One machine, the coolant pump, follows the published catalogue curves
of a real pump. Everything else uses typical values, so nothing here shows that the
plant as a whole behaves like a real one.

The AI assistant ran every check on this page. I have not repeated any of them yet.
When I do, it goes into the table in [AI_ASSISTANCE.md](../AI_ASSISTANCE.md).

All numbers are from 23 December 2026, after the pump was fitted to its catalogue
curve, on a cloud machine with two cores of a 2.3 GHz
Xeon, Linux, GCC 13 and Python 3.13.

## Suites

| Suite | Command | Result |
|---|---|---|
| Engine, GCC 13 | `ctest --test-dir build/dev` | 76 of 76 |
| Engine, Clang 18 | the same with `-DCMAKE_CXX_COMPILER=clang++` | 76 of 76 |
| Engine under ASan and UBSan | `-DENABLE_SANITIZERS=ON` | 76 of 76, no reports |
| Service | `pytest` | 116 of 116 |
| Interface logic | `npm test` in `apps/web` | 16 of 16 |
| Browser, with axe on five screens | `npm run e2e` in `apps/web` | 12 of 12 |

Not run yet: macOS, a real GPU, and the CI workflow itself, which needs the repository
on GitHub.

## Reference cases

| Model | Compared with | Agreement |
|---|---|---|
| Integrators | exact damped oscillator | orders 1.0, 2.0 and 4.0 within 0.05 |
| RK4 stability | theoretical limit of 2.785 time constants | stable at 2.75, unstable at 2.82 |
| Motor torque | rated and breakdown points | exact |
| Copper resistance | handbook line between 75 and 155 °C | 1e-4 |
| Motor temperatures, six hours | closed-form two-node steady state | 0.05 K |
| Coolant flow | intersection of pump and system curve | 1e-6 |
| Pump at other speeds | affinity laws | exact |
| Pump head | catalogue table of a Pedrollo CP 160B, 9 points | 0.83 m, table rounded to 0.5 m |
| Pump shaft power | the same catalogue, 5 points read off the curve | 48 W in 1.6 kW |
| Pump required suction head | the same catalogue, 8 points read off the curve | 0.18 m |
| Pump best efficiency | catalogue, 57 % | 56 % at 172 L/min |
| Vapour pressure | steam-table values at 20, 25, 60 and 100 °C | within 1 % |
| Suction head | hand calculation | 0.01 m |
| Heat exchangers | log-mean temperature method, worked example | 1e-9, 1 W in 39.5 kW |
| Dry cooler inside the plant | log-mean temperature method | 1e-6 |
| Accumulator energy | numerical integral of pressure | 1e-7 |
| Bearing life | ISO 281 L10, integrated from new to worn | 1e-9 |
| Outer-race frequency | published value for a 6205 bearing, 3.5848 | 5e-4 |
| Unbalance response | time integration below, at and above resonance | 0.1 % |
| Throughput | feeder rate, and 8.3 s cycle at the bottleneck | 0.03 s |
| Spectrum | RMS of a sine, total power of noise | 1e-9, 2 % |

## Balances

- **Energy.** Over one hour the residual stays near 4e-9 of the energy that went in, and
  below 1e-6 with four faults and two trips. With random parameters inside the allowed
  ranges at the longest allowed step it stays below 1e-4.
- **Billets.** Fed = finished + in the cell at every second for half an hour of
  overload, and no two billets come closer than the set spacing.

## Energy report

The energy screen does not integrate power readings. The engine carries one energy
counter per consumer as a state of the model, the same counters that the energy
balance above uses, and the service copies them on every whole simulated minute.

| Check | Result |
|---|---|
| Report total against the difference of the engine counters, 47.5 min | equal to 12 digits |
| The same total from the cell power signal at 10 samples per second | 7.724 against 7.728 kWh, 0.05 % apart |
| Mean of the stored one-per-second power against the meter, 2 min | 9.51 against 9.75 kW, 2.5 % apart |
| Sum of the demand intervals against the total, at 1, 5 and 15 min | equal to 12 digits |

The third row is the reason for the counters. The hydraulic unit switches between 4
and 17 kW, and 120 samples of that miss the mean by more than a tariff would forgive.

## Step size and method

`python experiments/step_size.py`, 20 simulated minutes from cold, compared with RK4 at
0.25 ms:

| Method | Step, ms | Tank error, K | Die error, K | Oil error, K | Energy residual | Speed |
|---|---|---|---|---|---|---|
| Euler | 1 | 0.0002 | 0.0198 | 0.0014 | 2e-05 | 2157x |
| Euler | 2 | 0.0004 | 0.0138 | 0.0011 | 4e-05 | 3776x |
| Euler | 4 | 0.0002 | 0.0084 | 0.0001 | 8e-05 | 7359x |
| Heun | 1 | 0.0002 | 0.0196 | 0.0017 | 8e-09 | 1263x |
| Heun | 2 | 0.0005 | 0.0143 | 0.0017 | 7e-08 | 2601x |
| Heun | 4 | 0.0003 | 0.0094 | 0.0010 | 8e-07 | 5024x |
| RK4 | 1 | 0.0002 | 0.0196 | 0.0017 | 2e-10 | 710x |
| **RK4** | **2** | 0.0005 | 0.0143 | 0.0017 | 4e-09 | 1436x |
| RK4 | 5 | 0.0033 | 0.1746 | 0.0008 | 2e-07 | 3035x |

The speed column varies by about 15 % from run to run on this shared machine. The
other columns repeat exactly.

The temperature errors do not depend on the method. They come from events such as a
press stroke, which begin up to one step late. A higher order buys a tighter energy
balance and a longer stable step, not better temperatures.

## Do the tests notice a wrong model?

32 errors were put into the code on purpose, one at a time, and the suites were run
against each.

| Where | Errors | Found |
|---|---|---|
| Engine: pump torque, suction head, cooler heat, fan law, bearing load, forming work, copper coefficient, rotor loss, stored gas energy, shaft fan | 10 | 9, then 10 after a test for the shaft fan was added |
| Service: idle pause, event counter, alarm stream, client check, content policy, experiment lock, spectrum unit, experiment curves, write buffer | 9 | 8 |
| Energy, chosen by the session that wrote the code: unwritten readings left out, no reading on whole minutes, no closing reading on reset, unfinished interval counted as peak, one consumer dropped | 5 | 4, then 5 after a test for the whole minutes was added |
| Energy, chosen by the reviewing session: no closing reading on stop, readings dropped after a failed write, live readings in every session's report, opening reading also in the old session, half-step tolerance removed, closing reading on reset, load factor inverted, heat flows swapped | 8 | 3, then 8 after five tests were added |

The one that is not found, keeping rows that were already written, does no harm to the
data because writing twice is allowed. It would show as growing memory.

## Found by review

Two more AI sessions, which had not seen the code being written, reviewed the first
version after it had passed all its tests. No person has reviewed it yet. What they
found is worth more than the pass count:

| Finding | Consequence | Now |
|---|---|---|
| Pump head could be raised without shaft power | efficiency of 135 %, energy balance still perfect | curves fixed, peak efficiency checked |
| Forming work was booked while the ram moved through air | 782 W vanished from the oil, 3 K too cold | pressing phase only, tested |
| Damage formula used up a bearing at 40 % of L10 | the rated life shown was wrong | scaled, tested by integration |
| Copper coefficient for 20 °C used at 75 °C | resistance 4 % off at both ends | corrected |
| Suction pressure could go below vacuum | impossible flow, hidden by the sensor's zero limit | flow chokes |
| Step limit was derived for the healthy plant only | oscillation with extreme parameters | tighter limit, fuzzed |
| Scenario time off the step grid never finished | server busy forever | tested |
| Alarm delay restarted between warning and alarm | a value could stay high without an alarm | rewritten, tested |
| Shutdown could store an action twice and lose seconds | wrong history | tested |
| Every write scanned the whole session | 0.5 s per write after two days | uses the key, tested by query plan |

A third AI session reviewed the pump and energy changes before they were proposed for
merging:

| Finding | Consequence | Now |
|---|---|---|
| Load factor divided the average of the whole session by a peak of complete intervals | 145 % for a session whose busiest interval was unfinished | mean of the complete intervals over the peak, tested |
| A step that ended half an engine step before a whole minute skipped the meter reading | two neighbouring minutes shared one averaged demand | decided from where the run stopped, tested |
| Stopping after a failed start raised a second error | the database was not closed | tested |
| A stored reading without a counter would make the report fail | older sessions would break as soon as the counters change | such readings are ignored, tested |
| A failed request would leave the previous session's numbers on screen | wrong numbers next to an error | the report is cleared; found by reading, not tested in a browser |

## Performance

| Measure | Result | Command |
|---|---|---|
| Engine | 1.25 microseconds per step, about 1600 times real time | `build/dev/engine/forge_bench` |
| Experiment, two runs of two hours with warm-up | 15 s | `time forge run examples/scenarios/pump-motor-overheats.json` |
| 3D overview | 206 draw calls, 192,000 triangles per frame with shadows | `node scripts/draws.mjs` |
| JavaScript before the 3D view | 114 kB compressed, then 454 kB for three.js | `npm run build` |
| Heap after 20 changes between screens | 23 MB, the same as at the start | browser check |

Frame rate is not reported, because the only renderer available was a software one.
