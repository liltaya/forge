#pragma once

#include <cstddef>
#include <stdexcept>
#include <string>
#include <string_view>

#include "forge/sensors.hpp"

namespace forge::testing_support {

inline std::size_t signal_index(std::string_view id) {
    const auto table = signal_table();
    for (std::size_t i = 0; i < table.size(); ++i) {
        if (table[i].id == id) return i;
    }
    throw std::runtime_error("no such signal: " + std::string(id));
}

// Default plant without random disturbances.
inline PlantParameters quiet_parameters() {
    PlantParameters p = default_parameters();
    p.ambient_swing = 0.0;
    p.feed_jitter = 0.0;
    return p;
}

}  // namespace forge::testing_support
