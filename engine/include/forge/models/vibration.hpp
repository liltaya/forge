#pragma once

#include <cmath>
#include <cstdint>
#include <numbers>
#include <vector>

#include "forge/models/bearing.hpp"
#include "forge/random.hpp"

namespace forge {

struct VibrationParameters {
    double machine_mass;        // kg on the mounts
    double unbalance;           // kg m, residual
    double natural_frequency;   // rad/s of the machine on its mounts
    double damping_ratio;
    double bearing_velocity;    // m/s RMS at full bearing damage
    double cavitation_velocity; // m/s RMS at full cavitation
    double floor_velocity;      // m/s RMS from everything not modelled
    double resonance;           // Hz, housing mode excited by bearing impacts
};

struct VibrationComponents {
    double unbalance = 0.0;  // m/s RMS
    double bearing = 0.0;
    double cavitation = 0.0;
    double floor = 0.0;

    // The sources are uncorrelated, so their powers add.
    double total() const {
        return std::sqrt(
            unbalance * unbalance + bearing * bearing
            + cavitation * cavitation + floor * floor
        );
    }
};

// Displacement amplitude of a mass on a spring and damper driven by a rotating
// unbalance.
inline double unbalance_amplitude(
    double unbalance, double mass, double natural_frequency, double damping_ratio, double speed
) {
    const double r = speed / natural_frequency;
    const double a = 1.0 - r * r;
    const double b = 2.0 * damping_ratio * r;
    return unbalance / mass * r * r / std::sqrt(a * a + b * b);
}

inline VibrationComponents vibration_components(
    const VibrationParameters& p, double speed, double rated_speed,
    double unbalance_factor, double damage, double cavitation
) {
    const double relative = std::abs(speed) / rated_speed;
    VibrationComponents out;
    out.unbalance = std::abs(speed)
        * unbalance_amplitude(
            p.unbalance * unbalance_factor, p.machine_mass,
            p.natural_frequency, p.damping_ratio, std::abs(speed)
        )
        / std::numbers::sqrt2;
    out.bearing = p.bearing_velocity * damage * std::sqrt(damage) * relative;
    out.cavitation = p.cavitation_velocity * cavitation * relative;
    out.floor = p.floor_velocity * relative;
    return out;
}

// Housing velocity over time with the RMS values above: a sine at shaft speed,
// decaying bursts at the outer-race frequency, and broadband noise.
std::vector<double> vibration_waveform(
    const VibrationParameters& p, const BearingParameters& bearing,
    const VibrationComponents& level, double speed,
    double sample_rate, std::size_t samples, std::uint64_t seed
);

}  // namespace forge
