# Validation

The checks below show that the equations are solved correctly and that the code does what
[engineering-models.md](engineering-models.md) says. The coolant pump also follows the
published curves of a real pump. No measurement of a real machine was available, so
nothing here shows that the plant as a whole behaves like one.

Unless noted otherwise, results are from December 2026 on two cores of a 2.3 GHz Xeon with
Linux, GCC 13 and Python 3.13.

## Suites

| Suite | Command | Result |
|---|---|---|
| Engine, GCC 13 | `ctest --test-dir build/dev` | 76 of 76 |
| Engine, Clang 18 | the same with `-DCMAKE_CXX_COMPILER=clang++` | 76 of 76 |
| Engine under ASan and UBSan | `-DENABLE_SANITIZERS=ON` | 76 of 76, no reports |
| Service | `pytest` | 110 of 110 |
| Interface logic | `npm test` in `apps/web` | 16 of 16 |
| Browser, with axe on five screens | `npm run e2e` in `apps/web` | 12 of 12 |

CI runs all of them on Ubuntu, and the engine and service suites on macOS as well.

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

## Mutation checks

To see whether the tests notice a wrong model, errors were put into the code one at a time
and the suites were run against each.

| Code | Errors | Found |
|---|---|---|
| Engine | 10 | 10, one of them only after a test was added |
| Service | 9 | 8; the ninth weakened a write buffer without changing a result |
| Energy report, first set | 5 | 5, one after a test was added |
| Energy report, second set by a separate reviewer | 8 | 8, five after tests were added |

31 of 32 in all, seven of them only because the check showed that a test was missing.

## Defects found in review

Reviews of the finished code found defects that every test had missed. Each has a test
now unless noted.

| Finding | Consequence | Fix |
|---|---|---|
| Pump head could be raised without shaft power | efficiency of 135 % with a perfect energy balance | curves fixed, peak efficiency checked |
| Forming work was booked while the ram moved through air | 782 W missing from the oil, 3 K too cold | pressing phase only |
| Damage formula used up a bearing at 40 % of L10 | wrong rated life | scaled, checked by integration |
| Copper coefficient for 20 °C used at 75 °C | resistance 4 % off at both ends | corrected |
| Suction pressure could go below vacuum | impossible flow, hidden by the sensor's zero limit | flow chokes |
| Step limit was derived for the healthy plant only | oscillation with extreme parameters | tighter limit, fuzzed |
| Scenario time off the step grid never finished | server busy forever | half-step tolerance |
| Alarm delay restarted between warning and alarm | a value could stay high without an alarm | rewritten |
| Shutdown could store an action twice and lose seconds | wrong history | stops between ticks |
| Every write scanned the whole session | 0.5 s per write after two days | uses the key, checked by query plan |
| Load factor mixed the whole session with complete intervals | 145 % for a session whose busiest interval was unfinished | complete intervals only |
| A step ending just before a whole minute skipped the meter reading | two minutes shared one averaged demand | decided from where the run stopped |
| Stopping after a failed start raised a second error | database left open | guarded |
| A stored reading without a counter would fail the report | old sessions unreadable after a change of counters | such readings are ignored |
| A failed request left the previous session's numbers on screen | wrong numbers next to an error | cleared; not tested in a browser |

## Performance

| Measure | Result | Command |
|---|---|---|
| Engine | 1.25 microseconds per step, about 1600 times real time | `build/dev/engine/forge_bench` |
| Experiment, two runs of two hours with warm-up | 15 s | `time forge run examples/scenarios/pump-motor-overheats.json` |
| 3D overview | 206 draw calls, 192,000 triangles per frame with shadows | `node scripts/draws.mjs` |
| JavaScript before the 3D view | 114 kB compressed, then 454 kB for three.js | `npm run build` |
| Heap after 20 changes between screens | 23 MB, the same as at the start | browser check |

Frame rate has not been measured on a real GPU.

## Open validation work

These points need an engineer's own judgement or measurement and cannot be settled by the
suites above.

| Area | Why it needs a person |
|---|---|
| Thermal resistances and capacities of motors, die and oil | every trip and delay time follows from them, and none comes from a data sheet |
| Cavitation onset, head loss and noise level | chosen to give a plausible effect, not fitted to anything |
| Bearing damage law | the acceleration with damage, the friction of a worn bearing and the added unbalance load are assumptions |
| Pump power and suction head points | read off a printed graph by eye; a second, independent reading would show the error |
| Alarm, trip and interlock limits | plausible values from typical machines, not from a risk assessment |
| Look and frame rate on a real GPU | only software rendering has been tested |
