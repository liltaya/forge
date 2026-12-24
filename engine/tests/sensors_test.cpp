#include "forge/simulation.hpp"

#include <gtest/gtest.h>

#include <cmath>
#include <vector>

#include "support.hpp"

using namespace forge;
using testing_support::quiet_parameters;
using testing_support::signal_index;

TEST(SensorTest, NoiseHasTheStatedSizeAndNoBias) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(600.0);
    simulation.take_samples();
    simulation.run(600.0);
    const auto samples = simulation.take_samples();
    const auto table = signal_table();
    const auto n = static_cast<double>(samples.size());
    for (std::size_t i = 0; i < table.size(); ++i) {
        // Close to zero the reading is cut off, which is a different distribution.
        if (table[i].noise == 0.0 || samples[0].actual[i] < 5.0 * table[i].noise) continue;
        double sum = 0.0, squares = 0.0;
        for (const Sample& s : samples) {
            const double error = s.measured[i] - s.actual[i];
            sum += error;
            squares += error * error;
        }
        // Rounding adds the variance of a uniform distribution one step wide.
        const double expected =
            std::hypot(table[i].noise, table[i].resolution / std::sqrt(12.0));
        EXPECT_NEAR(std::sqrt(squares / n), expected, 0.06 * expected) << table[i].id;
        EXPECT_NEAR(sum / n, 0.0, 5.0 * expected / std::sqrt(n)) << table[i].id;
    }
}

TEST(SensorTest, ReadingsAreMultiplesOfTheResolution) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(60.0);
    const auto table = signal_table();
    for (const Sample& s : simulation.take_samples()) {
        for (std::size_t i = 0; i < table.size(); ++i) {
            const double steps = s.measured[i] / table[i].resolution;
            ASSERT_NEAR(steps, std::round(steps), 1e-6) << table[i].id;
        }
    }
}

TEST(SensorTest, DisplayUnitsAgreeWithTheState) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(900.0);
    const std::vector<double> actual = simulation.take_samples().back().actual;
    const PlantState& s = simulation.state();
    const Flows f = simulation.flows();
    const auto shown = [&](std::string_view id) { return actual[signal_index(id)]; };

    EXPECT_NEAR(shown("P-401.flow"), s.y[coolant_flow] * 1000.0 * 60.0, 1e-9);         // L/min
    EXPECT_NEAR(shown("HPU-301.pressure"), f.oil_pressure / 1e5, 1e-9);                // bar
    EXPECT_NEAR(shown("P-401.suction_pressure"), f.suction_pressure / 1e3, 1e-9);      // kPa
    EXPECT_NEAR(shown("CT-401.fan_speed"), f.fan_speed * 100.0, 1e-9);                 // %
    EXPECT_NEAR(shown("CELL.power"), f.total_power / 1e3, 1e-9);                       // kW
    EXPECT_NEAR(shown("HPU-301.vibration"), f.vibration[hydraulic_motor].total() * 1e3, 1e-9);
    EXPECT_EQ(shown("T-401.temp"), s.y[tank_temperature]);
    EXPECT_EQ(shown("PR-301.die_temp"), s.y[die_temperature]);
    EXPECT_EQ(shown("HPU-301.oil_temp"), s.y[oil_temperature]);
    EXPECT_EQ(shown("P-401.winding_temp"), s.y[at(pump_motor, winding)]);

    // The cell power is the sum of every consumer that has a reading of its own.
    double consumers = 0.0;
    for (const char* id : {"CV-101.power", "R-201.power", "R-202.power", "HPU-301.power",
                           "P-401.power", "CT-401.power"}) {
        consumers += shown(id);
    }
    EXPECT_NEAR(shown("CELL.power"), consumers, 1e-9);

    // Gauge pressure at the outlet: height of the water in the tank, less the suction
    // loss, plus the head of the pump, at 97.9 mbar per metre of water.
    const LoopParameters& loop = simulation.plant().parameters().loop;
    const double q = s.y[coolant_flow];
    const double metres = loop.suction_height - loop.suction_resistance * q * q + f.head;
    EXPECT_NEAR(shown("P-401.discharge_pressure"), metres * 998.0 * 9.81 / 1e5, 1e-9);
}
