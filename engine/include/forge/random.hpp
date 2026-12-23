#pragma once

#include <cmath>
#include <cstdint>
#include <numbers>

namespace forge {

// Counter-based noise: the value depends only on (seed, stream, index), never on
// how many numbers were drawn before. Two runs that differ in one fault therefore
// see the same disturbances and the same sensor noise, and a snapshot does not
// have to store any generator state.

constexpr std::uint64_t mix64(std::uint64_t x) {
    x += 0x9e3779b97f4a7c15ULL;
    x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
    x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
    return x ^ (x >> 31);
}

constexpr std::uint64_t hash_counter(
    std::uint64_t seed, std::uint64_t stream, std::uint64_t index
) {
    return mix64(mix64(mix64(seed) ^ stream) ^ index);
}

// Uniform in (0, 1), never exactly 0 so it is safe inside a logarithm.
inline double uniform(std::uint64_t seed, std::uint64_t stream, std::uint64_t index) {
    const std::uint64_t bits = hash_counter(seed, stream, index) >> 11;
    return (static_cast<double>(bits) + 0.5) * 0x1.0p-53;
}

// Standard normal by the Box-Muller transform.
inline double normal(std::uint64_t seed, std::uint64_t stream, std::uint64_t index) {
    const double u1 = uniform(seed, stream, 2 * index);
    const double u2 = uniform(seed, stream, 2 * index + 1);
    return std::sqrt(-2.0 * std::log(u1)) * std::cos(2.0 * std::numbers::pi * u2);
}

// Normal values at knots `spacing` apart, joined by a smooth cubic.
inline double smooth_noise(std::uint64_t seed, std::uint64_t stream, double t, double spacing) {
    const double position = t / spacing;
    const double knot = std::floor(position);
    const double f = position - knot;
    const auto index = static_cast<std::uint64_t>(knot);
    const double a = normal(seed, stream, index);
    const double b = normal(seed, stream, index + 1);
    return a + (b - a) * f * f * (3.0 - 2.0 * f);
}

}  // namespace forge
