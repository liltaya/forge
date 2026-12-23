#pragma once

#include <algorithm>
#include <cmath>

namespace forge {

// Effectiveness of a counter-flow exchanger. ratio = C_min / C_max.
inline double counterflow_effectiveness(double ntu, double ratio) {
    if (ntu <= 0.0) return 0.0;
    if (std::abs(1.0 - ratio) < 1e-9) return ntu / (1.0 + ntu);
    const double e = std::exp(-ntu * (1.0 - ratio));
    return (1.0 - e) / (1.0 - ratio * e);
}

// Heat flow in W from the hot to the cold stream. Capacity rates in W/K. A stream
// that stops carries nothing, which is the correct limit.
inline double exchanger_heat(
    double conductance, double hot_rate, double cold_rate, double hot_in, double cold_in
) {
    const double c_min = std::min(hot_rate, cold_rate);
    const double c_max = std::max(hot_rate, cold_rate);
    if (c_min <= 0.0) return 0.0;
    const double effectiveness =
        counterflow_effectiveness(conductance / c_min, c_min / c_max);
    return effectiveness * c_min * (hot_in - cold_in);
}

// Heat flow from a body at one temperature into a passing stream.
inline double body_heat(double conductance, double rate, double body, double stream_in) {
    if (rate <= 0.0) return 0.0;
    return rate * (1.0 - std::exp(-conductance / rate)) * (body - stream_in);
}

// Convective conductance grows with (relative flow)^exponent. 0.8 is the
// Dittus-Boelter exponent for turbulent flow inside tubes.
inline double flow_conductance(double nominal, double relative_flow, double exponent) {
    return nominal * std::pow(std::max(relative_flow, 0.0), exponent);
}

inline double in_series(double a, double b) {
    const double sum = a + b;
    return sum > 0.0 ? a * b / sum : 0.0;
}

}  // namespace forge
