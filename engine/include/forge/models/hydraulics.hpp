#pragma once

#include <algorithm>
#include <cmath>

namespace forge {

// Fixed-displacement pump charging a gas accumulator through an unloading valve.
// Pressures are absolute, in Pa.
struct HydraulicParameters {
    double displacement;           // m^3/rad
    double volumetric_efficiency;
    double mechanical_efficiency;
    double idle_pressure;          // Pa across the pump when unloaded

    double accumulator_volume;     // m^3 of gas at precharge
    double precharge_pressure;     // Pa
    double polytropic_exponent;

    double cut_in_pressure;        // Pa, pump loads below this
    double cut_out_pressure;       // Pa, pump unloads above this
    double minimum_press_pressure; // Pa needed to start a stroke

    double leakage;                // m^3/(s Pa) at the reference oil temperature
    double leakage_temperature_coefficient;  // 1/K, from falling viscosity
    double reference_oil_temperature;        // C

    double oil_capacity;           // J/K
    double oil_rate;               // W/K through the oil cooler
    double oil_to_air;             // W/K
    double maximum_oil_temperature;  // C, the press holds above this
};

inline double accumulator_pressure(const HydraulicParameters& p, double oil_volume) {
    const double gas = p.accumulator_volume - oil_volume;
    return p.precharge_pressure
        * std::pow(p.accumulator_volume / gas, p.polytropic_exponent);
}

// Work stored in the gas, the integral of p dV from an empty accumulator.
inline double accumulator_energy(const HydraulicParameters& p, double oil_volume) {
    const double gas = p.accumulator_volume - oil_volume;
    return (accumulator_pressure(p, oil_volume) * gas
            - p.precharge_pressure * p.accumulator_volume)
        / (p.polytropic_exponent - 1.0);
}

inline double oil_volume_at(const HydraulicParameters& p, double pressure) {
    return p.accumulator_volume
        * (1.0 - std::pow(p.precharge_pressure / pressure, 1.0 / p.polytropic_exponent));
}

// Laminar leakage. It fades out as the accumulator empties, because the bladder
// then closes the port.
inline double leakage_flow(
    const HydraulicParameters& p, double pressure, double oil_temperature,
    double oil_volume, double leakage_factor
) {
    constexpr double closing_volume = 1e-4;  // m^3
    const double viscosity = std::exp(
        p.leakage_temperature_coefficient * (oil_temperature - p.reference_oil_temperature)
    );
    const double open = std::clamp(oil_volume / closing_volume, 0.0, 1.0);
    return p.leakage * leakage_factor * viscosity * pressure * open;
}

}  // namespace forge
