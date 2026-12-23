#pragma once

#include <cmath>

namespace forge {

struct Point {
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;

    bool operator==(const Point&) const = default;
};

inline double distance(const Point& a, const Point& b) {
    return std::hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

struct RobotParameters {
    double moving_mass;    // kg, arm and gripper reduced to the tool point
    double idle_power;     // W, controller and brakes
    double drive_efficiency;
};

// Minimum-jerk motion between two points: velocity and acceleration are zero at
// both ends. s runs from 0 to 1.
inline double quintic(double s) { return s * s * s * (10.0 + s * (-15.0 + 6.0 * s)); }
inline double quintic_velocity(double s) { return 30.0 * s * s * (1.0 - s) * (1.0 - s); }
inline double quintic_acceleration(double s) {
    return 60.0 * s * (1.0 - s) * (1.0 - 2.0 * s);
}

inline Point along(const Point& from, const Point& to, double s) {
    const double q = quintic(s);
    return {
        from.x + (to.x - from.x) * q,
        from.y + (to.y - from.y) * q,
        from.z + (to.z - from.z) * q,
    };
}

// Electrical power of an arm treated as a point mass on that path. Drives do not
// regenerate, so braking costs nothing and returns nothing.
inline double robot_power(
    const RobotParameters& p, const Point& from, const Point& to, double duration, double s
) {
    if (duration <= 0.0) return p.idle_power;
    constexpr double gravity = 9.81;
    const double length = distance(from, to);
    const double velocity = length * quintic_velocity(s) / duration;
    const double acceleration = length * quintic_acceleration(s) / (duration * duration);
    const double climb = length > 0.0 ? (to.y - from.y) / length * velocity : 0.0;
    const double mechanical = p.moving_mass * (acceleration * velocity + gravity * climb);
    return p.idle_power + (mechanical > 0.0 ? mechanical / p.drive_efficiency : 0.0);
}

}  // namespace forge
