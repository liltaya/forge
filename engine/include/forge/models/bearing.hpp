#pragma once

#include <algorithm>
#include <cmath>
#include <numbers>

namespace forge {

struct BearingParameters {
    double dynamic_capacity;   // N, from the bearing catalogue
    double load;               // N, equivalent radial load
    double balls;
    double ball_diameter;      // m
    double pitch_diameter;     // m
};

// ISO 281 basic rating life in revolutions, ball bearings.
inline double rating_life(double dynamic_capacity, double load) {
    const double ratio = dynamic_capacity / load;
    return 1e6 * ratio * ratio * ratio;
}

// Grease life rule of thumb: halves for every 15 K above 70 C.
inline double temperature_wear_factor(double temperature) {
    return temperature > 70.0 ? std::exp2((temperature - 70.0) / 15.0) : 1.0;
}

// Damage per second, linear accumulation (Palmgren-Miner). Damage of 1 means the
// rating life is used up. The last factor lets existing damage speed up new damage.
inline double damage_rate(
    const BearingParameters& p, double speed, double temperature,
    double extra_load, double damage
) {
    const double revolutions = std::abs(speed) / (2.0 * std::numbers::pi);
    return revolutions / rating_life(p.dynamic_capacity, p.load + extra_load)
        * temperature_wear_factor(temperature)
        * (1.0 + 4.0 * damage);
}

// Friction multiplier for a worn bearing.
inline double bearing_friction_factor(double damage) {
    return 1.0 + 8.0 * damage * damage;
}

// Ball pass frequency of the outer race in Hz, zero contact angle.
inline double outer_race_frequency(const BearingParameters& p, double speed) {
    return p.balls / 2.0 * speed / (2.0 * std::numbers::pi)
        * (1.0 - p.ball_diameter / p.pitch_diameter);
}

}  // namespace forge
