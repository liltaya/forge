#pragma once

#include <algorithm>
#include <cmath>

namespace forge {

// Centrifugal pump described by its curves at rated speed. The affinity laws
// carry them to other speeds. Heads in metres of coolant, flow in m^3/s.
struct PumpParameters {
    double rated_speed;       // rad/s
    double shutoff_head;      // m
    double head_curve;        // s^2/m^5, H = shutoff - head_curve * Q^2
    double shutoff_power;     // W
    double power_slope;       // W s/m^3, P = shutoff_power + power_slope * Q
    double npsh_required_0;   // m at zero flow
    double npsh_required_q;   // s^3/m^8, the catalogue curve rises with Q^3
    double cavitation_head_loss;  // largest fraction of head lost to cavitation

    double density;           // kg/m^3
    double gravity;           // m/s^2
};

struct LoopParameters {
    double resistance;        // s^2/m^5, everything except suction
    double suction_resistance;  // s^2/m^5
    double fluid_inertia;     // kg/m^4, density * length / area
    double suction_height;    // m, liquid level above the pump
    double atmospheric_pressure;  // Pa
};

inline double pump_head(const PumpParameters& p, double speed, double flow) {
    const double n = speed / p.rated_speed;
    return p.shutoff_head * n * n - p.head_curve * flow * std::abs(flow);
}

inline double pump_shaft_torque(const PumpParameters& p, double speed, double flow) {
    const double n = speed / p.rated_speed;
    return (p.shutoff_power * n * n + p.power_slope * n * flow) / p.rated_speed;
}

inline double pump_efficiency(const PumpParameters& p, double speed, double flow) {
    const double shaft = pump_shaft_torque(p, speed, flow) * speed;
    if (shaft <= 0.0) return 0.0;
    return p.density * p.gravity * flow * pump_head(p, speed, flow) / shaft;
}

// Highest efficiency on the curve at rated speed.
inline double peak_efficiency(const PumpParameters& p) {
    const double runout = std::sqrt(p.shutoff_head / p.head_curve);
    double best = 0.0;
    for (int i = 1; i < 200; ++i) {
        best = std::max(best, pump_efficiency(p, p.rated_speed, runout * i / 200.0));
    }
    return best;
}

// Antoine equation for water, 1 to 100 C. Returns Pa.
inline double water_vapour_pressure(double temperature) {
    constexpr double pascal_per_mmhg = 133.322;
    return pascal_per_mmhg
        * std::pow(10.0, 8.07131 - 1730.63 / (233.426 + temperature));
}

// Head between the free surface of the tank and boiling at the pump inlet.
inline double suction_reserve(
    const PumpParameters& p, const LoopParameters& loop, double temperature
) {
    return (loop.atmospheric_pressure - water_vapour_pressure(temperature))
            / (p.density * p.gravity)
        + loop.suction_height;
}

// Head lost in the suction pipe. When a blockage closes faster than the water behind it
// can stop, the column would be pulled below its vapour pressure. It separates instead,
// so the loss ends where the reserve does.
inline double suction_loss(double suction_resistance, double flow, double reserve) {
    return std::min(suction_resistance * flow * std::abs(flow), std::max(reserve, 0.0));
}

inline double npsh_available(
    const PumpParameters& p, const LoopParameters& loop,
    double suction_resistance, double flow, double temperature
) {
    const double reserve = suction_reserve(p, loop, temperature);
    return reserve - suction_loss(suction_resistance, flow, reserve);
}

inline double npsh_required(const PumpParameters& p, double speed, double flow) {
    // Required head scales like head: NPSH(Q, n) = n^2 NPSH(Q / n, 1). The floor on
    // n only matters while the pump is almost standing.
    const double n = speed / p.rated_speed;
    const double q = std::abs(flow);
    return p.npsh_required_0 * n * n + p.npsh_required_q * q * q * q / std::max(n, 0.05);
}

// 0 without cavitation, 1 when fully developed. Starts 0.5 m before the margin is
// gone, because the first bubbles appear before the head drops.
inline double cavitation_intensity(double npsh_margin) {
    constexpr double onset = 0.5;
    constexpr double developed = -1.5;
    const double x = std::clamp((onset - npsh_margin) / (onset - developed), 0.0, 1.0);
    return x * x * (3.0 - 2.0 * x);
}

// Share of the head that survives. Cavitation takes up to `cavitation_head_loss`.
// Below one metre of available NPSH the flow chokes, because the suction pressure
// cannot fall under the vapour pressure.
inline double surviving_head(const PumpParameters& p, double available, double required) {
    const double x = std::clamp(available, 0.0, 1.0);
    const double choke = x * x * (3.0 - 2.0 * x);
    return choke * (1.0 - p.cavitation_head_loss * cavitation_intensity(available - required));
}

}  // namespace forge
