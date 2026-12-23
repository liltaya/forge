"""Fit the pump model to the catalogue curves of a Pedrollo CP 160B

Source: Pedrollo, General Catalogue 60 Hz, "CP 160-210, characteristic curves and
performance data", 60 Hz, n = 3450 1/min, pages 73 and 74. The catalogue gives the
tolerance of its curves as EN ISO 9906 Grade 3B.

Heads are the printed table, rounded there to 0.5 m. Absorbed power and NPSH are only
printed as curves, so those values were read off the graph by eye. The reading error
is about 0.03 kW and 0.15 m.

Run with: python experiments/pump_fit.py
"""

from __future__ import annotations

import numpy as np
from numpy.typing import NDArray

Column = NDArray[np.float64]

DENSITY = 998.0
GRAVITY = 9.81

# flow in L/min, head in m (table)
HEAD = [
    (0, 37.0), (50, 36.0), (75, 35.5), (100, 34.5), (125, 33.5),
    (150, 31.5), (175, 29.0), (200, 26.5), (220, 23.0),
]  # fmt: skip
# flow in L/min, shaft power in kW (graph)
POWER = [(50, 0.98), (100, 1.19), (150, 1.42), (200, 1.57), (220, 1.59)]
# flow in L/min, required NPSH in m (graph, one curve for all CP 160 sizes)
NPSH = [
    (50, 1.5), (100, 1.85), (125, 2.1), (150, 2.7), (175, 3.45),
    (200, 4.65), (220, 5.85), (240, 7.45),
]  # fmt: skip
# The catalogue marks 57 % as the best efficiency of the CP 160 sizes.
BEST_EFFICIENCY = 0.57


def columns(points: list[tuple[float, float]]) -> tuple[Column, Column]:
    flow, value = np.array(points, dtype=float).T
    return flow / 60000.0, value


def fit(flow: Column, value: Column, powers: tuple[int, ...]) -> tuple[Column, float]:
    """Least-squares coefficients of sum(c_i * flow**powers_i) and the largest error"""
    matrix = np.stack([flow**power for power in powers], axis=1)
    coefficients = np.linalg.lstsq(matrix, value, rcond=None)[0]
    return coefficients, float(np.abs(matrix @ coefficients - value).max())


def main() -> None:
    flow, head = columns(HEAD)
    (h0, h2), error = fit(flow, head, (0, 2))
    print(
        f"shutoff_head {h0:.2f} m, head_curve {-h2:.4g} s^2/m^5, largest error {error:.2f} m"
    )
    print(f"  with a linear term as well: {fit(flow, head, (0, 1, 2))[1]:.2f} m")

    flow, power = columns(POWER)
    (p0, p1), error = fit(flow, power * 1000.0, (0, 1))
    print(
        f"shutoff_power {p0:.0f} W, power_slope {p1:.4g} W s/m^3, largest error {error:.0f} W"
    )
    print(
        f"  with a quadratic term as well: {fit(flow, power * 1000.0, (0, 1, 2))[1]:.0f} W"
    )

    flow, npsh = columns(NPSH)
    (n0, n3), error = fit(flow, npsh, (0, 3))
    print(
        f"npsh_required_0 {n0:.2f} m, npsh_required_q {n3:.4g} s^3/m^8, "
        f"largest error {error:.2f} m"
    )
    print(f"  with the square of the flow instead: {fit(flow, npsh, (0, 2))[1]:.2f} m")

    flow = np.linspace(1e-5, 220.0 / 60000.0, 400)
    efficiency = DENSITY * GRAVITY * flow * (h0 + h2 * flow**2) / (p0 + p1 * flow)
    best = int(efficiency.argmax())
    print(
        f"best efficiency {efficiency[best]:.3f} at {flow[best] * 60000.0:.0f} L/min, "
        f"catalogue {BEST_EFFICIENCY:.2f}"
    )


if __name__ == "__main__":
    main()
