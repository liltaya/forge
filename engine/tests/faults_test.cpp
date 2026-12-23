#include "forge/simulation.hpp"

#include <gtest/gtest.h>

#include <cmath>
#include <ostream>
#include <string>
#include <vector>

using namespace forge;

namespace {

std::size_t signal_index(std::string_view id) {
    const auto table = signal_table();
    for (std::size_t i = 0; i < table.size(); ++i) {
        if (table[i].id == id) return i;
    }
    throw std::runtime_error("no such signal: " + std::string(id));
}

struct Effect {
    const char* signal;
    double change;   // smallest expected change, sign included, display units
};

struct Case {
    const char* name;
    Fault fault;
    double duration;              // s after the fault starts
    std::vector<Effect> effects;  // primary first, then downstream
};

// GoogleTest prints this instead of the bytes of the struct.
void PrintTo(const Case& c, std::ostream* out) { *out << c.name; }

constexpr double start = 1800.0;

std::vector<double> averages(Simulation& simulation, double seconds) {
    simulation.take_samples();
    simulation.run(seconds);
    const auto samples = simulation.take_samples();
    std::vector<double> sum(signal_table().size(), 0.0);
    for (const Sample& s : samples) {
        for (std::size_t i = 0; i < sum.size(); ++i) sum[i] += s.actual[i];
    }
    for (double& x : sum) x /= static_cast<double>(samples.size());
    return sum;
}

class FaultTest : public testing::TestWithParam<Case> {};

}  // namespace

TEST_P(FaultTest, MovesItsSignalsAgainstAHealthyTwin) {
    const Case& c = GetParam();
    Simulation healthy(default_parameters(), {});
    Simulation faulty(default_parameters(), {});
    faulty.inject(c.fault);

    healthy.run(start);
    faulty.run(start);
    ASSERT_EQ(healthy.state().y, faulty.state().y) << "the fault acted before it started";

    healthy.run(c.duration);
    faulty.run(c.duration);
    const auto a = averages(healthy, 300.0);
    const auto b = averages(faulty, 300.0);
    for (const Effect& effect : c.effects) {
        const std::size_t i = signal_index(effect.signal);
        const double change = b[i] - a[i];
        if (effect.change > 0.0) {
            EXPECT_GT(change, effect.change) << effect.signal;
        } else {
            EXPECT_LT(change, effect.change) << effect.signal;
        }
    }
}

INSTANTIATE_TEST_SUITE_P(
    AllFaults, FaultTest,
    testing::Values(
        Case{"MotorCoolingBlocked",
             {FaultKind::motor_cooling_blocked, pump_motor, 1.0, start, 60.0}, 2000.0,
             {{"P-401.winding_temp", 40.0}, {"P-401.power", 0.005}}},
        Case{"BearingWear",
             {FaultKind::bearing_wear, pump_motor, 0.8, start, 600.0}, 1800.0,
             {{"P-401.vibration", 3.0}, {"P-401.power", 0.05}}},
        Case{"RotorUnbalance",
             {FaultKind::rotor_unbalance, hydraulic_motor, 1.0, start, 60.0}, 300.0,
             {{"HPU-301.vibration", 5.0}}},
        Case{"CoolerFanFailure",
             {FaultKind::cooler_fan_failure, 0, 1.0, start, 5.0}, 5400.0,
             {{"CT-401.fan_speed", -30.0}, {"T-401.temp", 15.0}, {"HPU-301.oil_temp", 12.0},
              {"PR-301.die_temp", 10.0}, {"HPU-301.power", 0.1}}},
        Case{"SuctionBlockage",
             {FaultKind::suction_blockage, 0, 1.0, start, 60.0}, 900.0,
             {{"P-401.suction_pressure", -30.0}, {"P-401.flow", -10.0}, {"P-401.vibration", 0.5}}},
        Case{"ConveyorObstruction",
             {FaultKind::conveyor_obstruction, 0, 1.0, start, 10.0}, 1800.0,
             {{"CV-101.belt_speed", -0.2}, {"CELL.throughput", -300.0},
              {"HPU-301.power", -3.0}}},
        Case{"HydraulicLeak",
             {FaultKind::hydraulic_leak, 0, 1.0, start, 60.0}, 3600.0,
             {{"HPU-301.power", 3.0}, {"HPU-301.oil_temp", 8.0}, {"T-401.temp", 0.5}}}
    ),
    [](const testing::TestParamInfo<Case>& info) { return std::string(info.param.name); }
);

TEST(SensorFaultTest, DriftChangesTheReadingAndNothingElse) {
    Simulation healthy(default_parameters(), {});
    Simulation drifting(default_parameters(), {});
    const auto target = static_cast<std::uint32_t>(signal_index("T-401.temp"));
    drifting.inject({FaultKind::sensor_drift, target, 1.0, 10.0, 100.0});
    healthy.run(300.0);
    drifting.run(300.0);

    EXPECT_EQ(healthy.state().y, drifting.state().y);
    const Sample a = healthy.take_samples().back();
    const Sample b = drifting.take_samples().back();
    EXPECT_NEAR(b.measured[target] - a.measured[target], 15.0, 0.11);
    EXPECT_EQ(b.actual[target], a.actual[target]);
}

TEST(SensorFaultTest, LostCommunicationIsMissingNotZero) {
    Simulation simulation(default_parameters(), {});
    simulation.inject({FaultKind::communication_loss, 5, 1.0, 10.0, 0.0});  // P-401
    simulation.run(20.0);
    const Sample last = simulation.take_samples().back();
    EXPECT_TRUE(std::isnan(last.measured[signal_index("P-401.flow")]));
    EXPECT_FALSE(std::isnan(last.actual[signal_index("P-401.flow")]));
    EXPECT_FALSE(std::isnan(last.measured[signal_index("T-401.temp")]));

    simulation.clear_fault(FaultKind::communication_loss, 5);
    simulation.run(1.0);
    EXPECT_FALSE(std::isnan(simulation.take_samples().back().measured[signal_index("P-401.flow")]));
}

TEST(SensorFaultTest, ReadingsOfAStoppedMachineAreNotNegative) {
    Simulation simulation(default_parameters(), {});
    Controls controls;
    controls.pump_speed = 0.0;
    simulation.set_controls(controls);
    simulation.run(60.0);
    const std::size_t vibration = signal_index("P-401.vibration");
    for (const Sample& s : simulation.take_samples()) ASSERT_GE(s.measured[vibration], 0.0);
}

TEST(FaultRecoveryTest, TrippedMotorStaysOffUntilReset) {
    Simulation simulation(default_parameters(), {});
    simulation.run(60.0);
    simulation.inject({FaultKind::conveyor_obstruction, 0, 1.0, 60.0, 0.0});
    simulation.run(1800.0);
    ASSERT_TRUE(simulation.state().tripped[conveyor_motor]);

    simulation.clear_fault(FaultKind::conveyor_obstruction, 0);
    simulation.run(3600.0);
    EXPECT_NEAR(simulation.state().y[at(conveyor_motor, speed)], 0.0, 1e-3);

    simulation.reset_trips();
    simulation.run(60.0);
    EXPECT_GT(simulation.state().y[at(conveyor_motor, speed)], 180.0);
}

TEST(FaultRecoveryTest, NewBearingClearsTheDamage) {
    Simulation simulation(default_parameters(), {});
    simulation.inject({FaultKind::bearing_wear, conveyor_motor, 0.5, 0.0, 10.0});
    simulation.run(20.0);
    EXPECT_NEAR(simulation.state().y[at(conveyor_motor, damage)], 0.5, 1e-3);
    simulation.replace_bearing(conveyor_motor);
    EXPECT_EQ(simulation.state().y[at(conveyor_motor, damage)], 0.0);
}
