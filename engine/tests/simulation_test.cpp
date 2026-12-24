#include "forge/simulation.hpp"

#include <gtest/gtest.h>

#include <cmath>
#include <limits>
#include <stdexcept>

using namespace forge;

namespace {

bool same_reading(const Sample& a, const Sample& b) {
    if (a.time != b.time || a.actual != b.actual) return false;
    for (std::size_t i = 0; i < a.measured.size(); ++i) {
        const bool both_missing = std::isnan(a.measured[i]) && std::isnan(b.measured[i]);
        if (!both_missing && a.measured[i] != b.measured[i]) return false;
    }
    return true;
}

}  // namespace

TEST(SimulationTest, SameSeedSameRun) {
    Simulation a(default_parameters(), {});
    Simulation b(default_parameters(), {});
    a.run(600.0);
    for (int i = 0; i < 600; ++i) b.run(1.0);  // in pieces
    EXPECT_EQ(a.state(), b.state());

    const auto x = a.take_samples();
    const auto y = b.take_samples();
    ASSERT_EQ(x.size(), y.size());
    for (std::size_t i = 0; i < x.size(); ++i) ASSERT_TRUE(same_reading(x[i], y[i])) << i;
}

TEST(SimulationTest, SeedChangesTheDisturbances) {
    RunOptions other;
    other.seed = 2;
    Simulation a(default_parameters(), {});
    Simulation b(default_parameters(), other);
    a.run(600.0);
    b.run(600.0);
    EXPECT_NE(a.state().y, b.state().y);
}

TEST(SimulationTest, RestoredSnapshotContinuesTheSameRun) {
    Simulation original(default_parameters(), {});
    original.inject({FaultKind::hydraulic_leak, 0, 0.6, 400.0, 100.0});
    original.run(450.0);
    const std::string saved = original.snapshot();
    original.take_samples();
    original.run(900.0);

    Simulation copy(default_parameters(), {});
    copy.restore(saved);
    copy.run(900.0);

    EXPECT_EQ(copy.state(), original.state());
    const auto x = original.take_samples();
    const auto y = copy.take_samples();
    ASSERT_EQ(x.size(), y.size());
    for (std::size_t i = 0; i < x.size(); ++i) ASSERT_TRUE(same_reading(x[i], y[i])) << i;
}

TEST(SimulationTest, RejectsForeignSnapshots) {
    Simulation simulation(default_parameters(), {});
    EXPECT_THROW(simulation.restore("short"), std::invalid_argument);
    std::string damaged = simulation.snapshot();
    damaged[0] = static_cast<char>(damaged[0] ^ 0x55);
    EXPECT_THROW(simulation.restore(damaged), std::invalid_argument);

    RunOptions other;
    other.step = 0.004;
    other.sample_period = 0.1;
    EXPECT_THROW(Simulation(default_parameters(), other).restore(simulation.snapshot()), std::invalid_argument);

    // The same bytes in a plant with a lighter belt would break the energy balance.
    PlantParameters lighter = default_parameters();
    lighter.conveyor.belt_mass = 180.0;
    EXPECT_THROW(Simulation(lighter, {}).restore(simulation.snapshot()), std::invalid_argument);
}

TEST(SimulationTest, FailedRestoreLeavesTheRunAlone) {
    Simulation source(default_parameters(), {});
    source.inject({FaultKind::sensor_drift, 3, 1.0, 0.0, 0.0});
    std::string damaged = source.snapshot();
    // Overwrite the fault's target, found by its kind and target next to each other.
    const std::uint32_t needle[2] = {static_cast<std::uint32_t>(FaultKind::sensor_drift), 3};
    const std::string pattern(reinterpret_cast<const char*>(needle), sizeof(needle));
    const std::size_t at_byte = damaged.find(pattern);
    ASSERT_NE(at_byte, std::string::npos);
    damaged[at_byte + 5] = 0x7f;

    Simulation target(default_parameters(), {});
    target.run(10.0);
    const PlantState before = target.state();
    EXPECT_THROW(target.restore(damaged), std::invalid_argument);
    EXPECT_EQ(target.state(), before);
}

TEST(SimulationTest, SamplesArriveOnTheSamplePeriod) {
    Simulation simulation(default_parameters(), {});
    simulation.run(5.0);
    const auto samples = simulation.take_samples();
    ASSERT_EQ(samples.size(), 51u);
    for (std::size_t i = 0; i < samples.size(); ++i) {
        EXPECT_NEAR(samples[i].time, 0.1 * static_cast<double>(i), 1e-12);
        EXPECT_EQ(samples[i].measured.size(), signal_table().size());
    }
    EXPECT_TRUE(simulation.take_samples().empty());
}

TEST(SimulationTest, RejectsBadInput) {
    PlantParameters p = default_parameters();
    p.loop.resistance = std::numeric_limits<double>::quiet_NaN();
    EXPECT_THROW(Simulation(p, {}), std::invalid_argument);

    p = default_parameters();
    p.pump.shutoff_head = 80.0;  // the same shaft power would give more than 100 %
    EXPECT_THROW(Simulation(p, {}), std::invalid_argument);

    p = default_parameters();
    p.hydraulic.cut_out_pressure = 1.75e7;
    p.hydraulic.cut_in_pressure = 1.74e7;
    EXPECT_THROW(Simulation(p, {}), std::invalid_argument);

    RunOptions options;
    options.step = 0.03;
    EXPECT_THROW(Simulation(default_parameters(), options), std::invalid_argument);
    options.step = 0.0035;  // does not divide the sample period
    EXPECT_THROW(Simulation(default_parameters(), options), std::invalid_argument);

    Simulation simulation(default_parameters(), {});
    EXPECT_THROW(simulation.run(-1.0), std::invalid_argument);
    EXPECT_THROW(simulation.run(std::nan("")), std::invalid_argument);
    EXPECT_THROW(simulation.inject({FaultKind::bearing_wear, 9, 0.5, 0.0, 1.0}), std::invalid_argument);
    EXPECT_THROW(simulation.inject({FaultKind::hydraulic_leak, 0, 1.5, 0.0, 1.0}), std::invalid_argument);
    Controls controls;
    controls.pump_speed = -0.1;
    EXPECT_THROW(simulation.set_controls(controls), std::invalid_argument);
}
