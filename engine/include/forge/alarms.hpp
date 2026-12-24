#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

namespace forge {

enum class AlarmLevel : std::uint8_t { normal, warning, alarm, missing };

struct AlarmEvent {
    double time = 0.0;           // s
    std::size_t signal = 0;      // index into signal_table()
    AlarmLevel level = AlarmLevel::normal;
    AlarmLevel previous = AlarmLevel::normal;
    double value = 0.0;          // NaN when the reading is missing
    double limit = 0.0;          // NaN when no limit is involved
};

// Alarm levels of measured signals with delay and hysteresis. Takes samples in time
// order, one value per signal.
class AlarmMonitor {
public:
    // A cold run raises no low alarms until parts come out.
    explicit AlarmMonitor(bool warm = true);

    std::vector<AlarmEvent> update(double time, std::span<const double> values);
    AlarmLevel level(std::size_t signal) const { return watch_.at(signal).level; }

private:
    struct Watch {
        AlarmLevel level = AlarmLevel::normal;
        int side = 0;       // 1 above a high limit, -1 below a low limit
        int direction = 0;  // 1 while worse than `level`, -1 while better
        double since = 0.0;
        AlarmLevel pending = AlarmLevel::normal;
    };
    struct Class {
        AlarmLevel level;
        int side;
    };

    Class classify(std::size_t signal, double value, double time) const;

    std::vector<Watch> watch_;
    double quiet_until_;
};

}  // namespace forge
