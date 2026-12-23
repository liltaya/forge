"""How the integration method and step size change the result and the cost

Prints the tables quoted in docs/validation.md. The timings depend on the machine.
"""

from __future__ import annotations

import time

from forge._engine import Simulation
from forge.registry import SIGNAL_INDEX

SECONDS = 1200.0
QUIET = {"feed.jitter": 0.0, "ambient.swing": 0.0}
WATCHED = ("T-401.temp", "PR-301.die_temp", "HPU-301.oil_temp")


def run(method: str, step: float) -> tuple[list[float], float, float]:
    simulation = Simulation(QUIET, step=step, method=method)
    start = time.perf_counter()
    simulation.run(SECONDS)
    wall = time.perf_counter() - start
    _, _, actual = simulation.take_samples()
    return (
        [float(actual[-1, SIGNAL_INDEX[name]]) for name in WATCHED],
        simulation.energy_residual,
        SECONDS / wall,
    )


def main() -> None:
    reference, _, _ = run("rk4", 0.00025)
    print(
        "| Method | Step, ms | Tank error, K | Die error, K | Oil error, K | Energy residual | Speed |"
    )
    print("|---|---|---|---|---|---|---|")
    for method, steps in (
        ("euler", (0.001, 0.002, 0.004)),
        ("heun", (0.001, 0.002, 0.004)),
        ("rk4", (0.001, 0.002, 0.005, 0.01)),
    ):
        for step in steps:
            values, residual, speed = run(method, step)
            errors = " | ".join(
                f"{abs(value - truth):.4f}"
                for value, truth in zip(values, reference, strict=True)
            )
            print(
                f"| {method} | {1000 * step:g} | {errors} | {abs(residual):.0e} | {speed:.0f}x |"
            )


if __name__ == "__main__":
    main()
