#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <vector>

#include "forge/plant.hpp"

namespace forge {

struct EquipmentInfo {
    std::string_view id;
    std::string_view name;
};

// A limit of NaN means there is none on that side.
struct SignalInfo {
    std::string_view id;         // equipment tag, dot, quantity
    std::uint32_t equipment;     // index into equipment_table()
    std::string_view name;
    std::string_view unit;
    double noise;                // standard deviation, display units
    double resolution;           // smallest step of the reading
    double low_alarm, low_warning, high_warning, high_alarm;
    double drift_span;           // offset a sensor_drift fault reaches at severity 1
    bool physical;               // false for values the cell controller counts
};

std::span<const EquipmentInfo> equipment_table();
std::span<const SignalInfo> signal_table();

// Model values in display units, in table order.
std::vector<double> true_values(
    const Plant& plant, const PlantState& state, const Flows& flows, double time
);

// What the instruments report: noise, drift, rounding, and NaN when the link to
// the equipment is down. `sample` is the index of this sampling instant.
std::vector<double> read_sensors(
    std::span<const double> values, const PlantState& state,
    double time, std::uint64_t seed, std::uint64_t sample
);

}  // namespace forge
