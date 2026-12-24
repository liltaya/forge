#include "forge/alarms.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <stdexcept>

#include "forge/sensors.hpp"

namespace forge {
namespace {

constexpr double raise_delay = 3.0;   // s a limit must be exceeded
constexpr double clear_delay = 5.0;   // s back inside the limit
constexpr double hysteresis = 0.02;   // fraction of the limit
constexpr double start_up = 180.0;    // s

double limit_of(const SignalInfo& signal, AlarmLevel level, int side) {
    if (level == AlarmLevel::warning) return side > 0 ? signal.high_warning : signal.low_warning;
    if (level == AlarmLevel::alarm) return side > 0 ? signal.high_alarm : signal.low_alarm;
    return std::numeric_limits<double>::quiet_NaN();
}

}  // namespace

AlarmMonitor::AlarmMonitor(bool warm)
    : watch_(signal_table().size()), quiet_until_(warm ? 0.0 : start_up) {}

std::vector<AlarmEvent> AlarmMonitor::update(double time, std::span<const double> values) {
    if (values.size() != watch_.size()) throw std::invalid_argument("one value per signal");
    std::vector<AlarmEvent> events;
    for (std::size_t i = 0; i < values.size(); ++i) {
        Watch& watch = watch_[i];
        const auto [level, side] = classify(i, values[i], time);
        const int direction = (level > watch.level) - (level < watch.level);

        // The delay runs from the moment the value got worse (or better) and continues
        // while it moves between two worse levels. The level that is raised is the
        // mildest one that held for the whole delay.
        if (direction != watch.direction) {
            watch.direction = direction;
            watch.since = time;
            watch.pending = level;
        } else if (direction != 0) {
            watch.pending = direction > 0 ? std::min(watch.pending, level)
                                          : std::max(watch.pending, level);
        }

        const double delay = direction > 0 ? raise_delay : clear_delay;
        if (direction == 0 || time - watch.since < delay) continue;
        events.push_back({
            time, i, watch.pending, watch.level, values[i],
            limit_of(signal_table()[i], watch.pending, side),
        });
        watch.level = watch.pending;
        watch.side = side;
        watch.direction = 0;
    }
    return events;
}

AlarmMonitor::Class AlarmMonitor::classify(std::size_t signal, double value, double time) const {
    if (!std::isfinite(value)) return {AlarmLevel::missing, 0};
    const SignalInfo& info = signal_table()[signal];
    const Watch& watch = watch_[signal];
    for (const AlarmLevel level : {AlarmLevel::alarm, AlarmLevel::warning}) {
        for (const int side : {1, -1}) {
            const double limit = limit_of(info, level, side);
            if (std::isnan(limit) || (side < 0 && time < quiet_until_)) continue;
            // An active alarm clears only once the value is clearly inside.
            const bool held = watch.side == side && watch.level >= level;
            const double margin = held ? hysteresis * std::abs(limit) : 0.0;
            if (side * (value - limit) > -margin) return {level, side};
        }
    }
    return {AlarmLevel::normal, 0};
}

}  // namespace forge
