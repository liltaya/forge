#pragma once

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

// Existing damage D speeds up new damage by 1 + a D.
inline constexpr double damage_acceleration = 4.0;

// Damage per second. Integrated from 0 to 1 the acceleration would use up the bearing
// after ln(1 + a) / a of the rating life, so the rate is scaled by the same number to
// end exactly at L10.
inline double damage_rate(
    const BearingParameters& p, double speed, double temperature,
    double extra_load, double damage
) {
    const double scale = std::log(1.0 + damage_acceleration) / damage_acceleration;
    const double revolutions = std::abs(speed) / (2.0 * std::numbers::pi);
    return scale * revolutions / rating_life(p.dynamic_capacity, p.load + extra_load)
        * temperature_wear_factor(temperature)
        * (1.0 + damage_acceleration * damage);
}

// Share of the rating life behind a bearing with this damage, the inverse of the
// integral above. Half the life is used up at a damage of 0.31.
inline double life_used(double damage) {
    return std::log(1.0 + damage_acceleration * damage) / std::log(1.0 + damage_acceleration);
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
