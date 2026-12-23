# Validation plan

Verification asks whether the equations are solved correctly. Validation asks
whether they describe a real machine. FORGE can do the first thoroughly and the
second only by comparison with closed-form results, standards and typical
datasheet values. No measured plant data is available, and no document may claim
otherwise.

| Level | Question | Method |
|---|---|---|
| Integrator | Is the order what theory says? | halve the step, fit the slope of the error |
| Component | Does each model reproduce its textbook result? | closed-form operating points, limits and laws |
| Units | Are the formulas dimensionally consistent? | rescale mass, length and time; outputs must scale by the matching power (motor, pump, accumulator, exchanger, vibration) |
| Coupled plant | Is anything created or lost? | energy and part balances every step |
| Stability | Does the step size matter? | halve and double the step, compare end states |
| Behaviour | Do faults act through physics? | primary and downstream signals move, in the expected direction |
| Determinism | Is a run repeatable? | same seed, snapshot and restore, compare bits |
| Service | Is anything lost between engine and screen? | stored values equal engine values, reconnect fills the gap |
| Interface | Does the screen show the state? | browser tests read values from the page and from the API |

A balance cannot find a wrong number that is used on both sides. That is why each
coupling also needs a hand-calculated or independently derived value, and why
deliberate errors are put into the engine to see whether a test notices.

Rules: tolerances are chosen from the method's error, not adjusted until a test
passes. A failed expectation is recorded in `PROGRESS.md` even after it is fixed.
Benchmarks state the machine they ran on.
