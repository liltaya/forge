#pragma once

#include <algorithm>
#include <cmath>

namespace forge {

// Three-phase induction motor on a variable-frequency drive, quasi-steady
// electrically. Speeds in rad/s, temperatures in degrees Celsius, other
// quantities in SI units.
struct MotorParameters {
    double rated_power;
    double rated_speed;
    double synchronous_speed;     // at rated frequency
    double breakdown_ratio;       // breakdown torque / rated torque
    double rated_current;         // A
    double no_load_current;       // fraction of rated current
    double stator_loss;           // W at rated current and reference temperature
    double iron_loss;             // W at rated frequency
    double inertia;               // kg m^2, rotor plus reflected load
    double coulomb_torque;        // N m
    double viscous_friction;      // N m s

    double winding_capacity;      // J/K
    double frame_capacity;        // J/K
    double winding_to_frame;      // W/K
    double frame_to_air;          // W/K at rated speed
    double still_air_fraction;    // share of frame_to_air left when the fan stops
    double trip_temperature;      // C

    double rated_torque() const { return rated_power / rated_speed; }
    double rated_slip() const { return synchronous_speed - rated_speed; }

    // Slip speed at breakdown torque, from the Kloss formula at the rated point.
    double breakdown_slip() const {
        return rated_slip()
            * (breakdown_ratio + std::sqrt(breakdown_ratio * breakdown_ratio - 1.0));
    }
};

// The handbook value 0.00393 /K refers to 20 C. Referred to 75 C, where stator_loss
// is given, the same straight line has a smaller coefficient.
inline constexpr double copper_reference_temperature = 75.0;  // C
inline constexpr double copper_temperature_coefficient =
    0.00393 / (1.0 + 0.00393 * (copper_reference_temperature - 20.0));  // 1/K

struct MotorElectrical {
    double torque = 0.0;         // N m, at the air gap
    double current = 0.0;        // A
    double electrical_power = 0.0;
    double winding_loss = 0.0;   // stator and rotor copper
    double iron_loss = 0.0;
};

// Kloss torque with constant V/f: the curve moves with the synchronous speed and
// keeps its shape in terms of absolute slip speed.
inline double air_gap_torque(const MotorParameters& p, double slip) {
    const double slip_b = p.breakdown_slip();
    const double torque_b = p.breakdown_ratio * p.rated_torque();
    return 2.0 * torque_b * slip * slip_b / (slip * slip + slip_b * slip_b);
}

inline MotorElectrical motor_electrical(
    const MotorParameters& p,
    double synchronous_speed,
    double speed,
    double winding_temperature,
    bool energised
) {
    MotorElectrical out;
    if (!energised) return out;

    const double slip = synchronous_speed - speed;
    const double slip_b = p.breakdown_slip();
    const double slip_r = p.rated_slip();

    out.torque = air_gap_torque(p, slip);

    // Rotor current of the equivalent circuit, normalised to 1 at rated slip.
    const double relative = (slip * slip / (slip_r * slip_r))
        * (1.0 + slip_r * slip_r / (slip_b * slip_b))
        / (1.0 + slip * slip / (slip_b * slip_b));
    const double i0 = p.no_load_current;
    const double current_squared = i0 * i0 + (1.0 - i0 * i0) * relative;
    out.current = p.rated_current * std::sqrt(current_squared);

    const double resistance = 1.0
        + copper_temperature_coefficient * (winding_temperature - copper_reference_temperature);
    const double stator = p.stator_loss * current_squared * resistance;
    const double rotor = out.torque * slip;
    out.winding_loss = stator + rotor;

    const double frequency = std::max(synchronous_speed, 0.0) / p.synchronous_speed;
    out.iron_loss = p.iron_loss * frequency * std::sqrt(frequency);

    out.electrical_power = out.torque * synchronous_speed + stator + out.iron_loss;
    return out;
}

// Bearing and windage torque. tanh replaces the jump of Coulomb friction at zero
// speed, which an explicit integrator cannot follow.
inline double friction_torque(const MotorParameters& p, double speed, double bearing_factor) {
    constexpr double smoothing_speed = 1.0;  // rad/s
    return p.coulomb_torque * bearing_factor * std::tanh(speed / smoothing_speed)
        + p.viscous_friction * speed;
}

// Shaft-mounted fan: cooling falls towards the still-air value as the motor slows.
inline double frame_conductance(const MotorParameters& p, double speed) {
    const double relative = std::clamp(speed / p.rated_speed, 0.0, 1.5);
    return p.frame_to_air * (p.still_air_fraction + (1.0 - p.still_air_fraction) * relative);
}

}  // namespace forge
