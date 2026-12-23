#include "forge/integrator.hpp"
#include "forge/random.hpp"

#include <gtest/gtest.h>

#include <cmath>
#include <vector>

using namespace forge;

namespace {

// Damped oscillator, x'' + 2 d x' + x = 0 from x = 1, x' = 0.
constexpr double damping = 0.1;

double exact(double t) {
    const double w = std::sqrt(1.0 - damping * damping);
    return std::exp(-damping * t) * (std::cos(w * t) + damping / w * std::sin(w * t));
}

double error_at_ten_seconds(Method method, int steps) {
    const double dt = 10.0 / steps;
    Vector<2> y{1.0, 0.0};
    for (int i = 0; i < steps; ++i) {
        y = integrate_step(method, y, dt, [](const Vector<2>& s) {
            return Vector<2>{s[1], -s[0] - 2.0 * damping * s[1]};
        });
    }
    return std::abs(y[0] - exact(10.0));
}

double observed_order(Method method, int steps) {
    return std::log2(error_at_ten_seconds(method, steps) / error_at_ten_seconds(method, 2 * steps));
}

}  // namespace

TEST(IntegratorTest, ErrorFallsAtTheTheoreticalOrder) {
    EXPECT_NEAR(observed_order(Method::euler, 4000), 1.0, 0.05);
    EXPECT_NEAR(observed_order(Method::heun, 1000), 2.0, 0.05);
    EXPECT_NEAR(observed_order(Method::rk4, 200), 4.0, 0.05);
}

TEST(IntegratorTest, Rk4StabilityLimit) {
    // dy/dt = -y is stable for steps up to 2.785.
    const auto decay = [](const Vector<1>& y) { return Vector<1>{-y[0]}; };
    Vector<1> inside{1.0};
    Vector<1> outside{1.0};
    for (int i = 0; i < 200; ++i) {
        inside = integrate_step(Method::rk4, inside, 2.75, decay);
        outside = integrate_step(Method::rk4, outside, 2.82, decay);
    }
    EXPECT_LT(std::abs(inside[0]), 1.0);
    EXPECT_GT(std::abs(outside[0]), 1.0);
}

TEST(RandomTest, NormalHasUnitMoments) {
    constexpr int n = 200000;
    double sum = 0.0, squares = 0.0, cubes = 0.0, lagged = 0.0, last = 0.0;
    for (std::uint64_t i = 0; i < n; ++i) {
        const double x = normal(7, 3, i);
        sum += x;
        squares += x * x;
        cubes += x * x * x;
        lagged += x * last;
        last = x;
    }
    // Four standard errors.
    EXPECT_NEAR(sum / n, 0.0, 4.0 / std::sqrt(n));
    EXPECT_NEAR(squares / n, 1.0, 4.0 * std::sqrt(2.0 / n));
    EXPECT_NEAR(cubes / n, 0.0, 4.0 * std::sqrt(15.0 / n));
    EXPECT_NEAR(lagged / n, 0.0, 4.0 / std::sqrt(n));
}

TEST(RandomTest, StreamsAndSeedsAreIndependent) {
    constexpr int n = 50000;
    double streams = 0.0, seeds = 0.0;
    for (std::uint64_t i = 0; i < n; ++i) {
        streams += normal(7, 3, i) * normal(7, 4, i);
        seeds += normal(7, 3, i) * normal(8, 3, i);
    }
    EXPECT_NEAR(streams / n, 0.0, 4.0 / std::sqrt(n));
    EXPECT_NEAR(seeds / n, 0.0, 4.0 / std::sqrt(n));
}

TEST(RandomTest, SmoothNoiseHasNoJumps) {
    double last = smooth_noise(1, 1, 0.0, 300.0);
    for (double t = 0.1; t < 3000.0; t += 0.1) {
        const double value = smooth_noise(1, 1, t, 300.0);
        ASSERT_LT(std::abs(value - last), 0.01);
        last = value;
    }
}
