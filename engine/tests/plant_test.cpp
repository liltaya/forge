#include "forge/random.hpp"
#include "forge/simulation.hpp"

#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>
#include <map>
#include <string>

#include "support.hpp"

using namespace forge;
using testing_support::quiet_parameters;
using testing_support::signal_index;

namespace {

int billets_in_cell(const PlantState& state) {
    return static_cast<int>(std::count_if(
        state.billets.begin(), state.billets.end(),
        [](const Billet& b) { return b.place != BilletPlace::none; }
    ));
}

// Mean of a signal over the next `seconds`.
double mean(Simulation& simulation, std::string_view id, double seconds) {
    const std::size_t index = signal_index(id);
    simulation.take_samples();
    simulation.run(seconds);
    const auto samples = simulation.take_samples();
    double sum = 0.0;
    for (const Sample& s : samples) sum += s.actual[index];
    return sum / static_cast<double>(samples.size());
}

}  // namespace

// ---------------------------------------------------------------- conservation

TEST(PlantTest, EnergyIsConserved) {
    Simulation simulation(default_parameters(), {});
    for (int minute = 0; minute < 60; ++minute) {
        simulation.run(60.0);
        ASSERT_LT(std::abs(simulation.energy_residual()), 1e-6) << "minute " << minute;
    }
}

TEST(PlantTest, EnergyIsConservedThroughFaultsAndTrips) {
    Simulation simulation(default_parameters(), {});
    simulation.run(300.0);
    simulation.inject({FaultKind::cooler_fan_failure, 0, 1.0, 300.0, 10.0});
    simulation.inject({FaultKind::suction_blockage, 0, 1.0, 400.0, 30.0});
    simulation.inject({FaultKind::conveyor_obstruction, 0, 1.0, 500.0, 5.0});
    simulation.inject({FaultKind::hydraulic_leak, 0, 1.0, 600.0, 60.0});
    simulation.run(3600.0);
    EXPECT_TRUE(simulation.state().tripped[conveyor_motor]);
    EXPECT_LT(std::abs(simulation.energy_residual()), 1e-6);
}

TEST(PlantTest, BilletsAreNeitherLostNorDuplicated) {
    PlantParameters p = default_parameters();
    p.feed_jitter = 3.0;
    Simulation simulation(p, {});
    Controls controls;
    controls.feed_interval = 6.0;  // faster than the press, so queues form
    simulation.set_controls(controls);

    for (int i = 0; i < 1800; ++i) {
        simulation.run(1.0);
        const PlantState& s = simulation.state();
        ASSERT_EQ(s.billets_fed, s.billets_done + static_cast<unsigned>(billets_in_cell(s)));

        std::map<double, int> belt;
        for (const Billet& b : s.billets) {
            if (b.place == BilletPlace::infeed || b.place == BilletPlace::outfeed) {
                ++belt[b.position];
            }
        }
        double last = -1.0;
        for (const auto& [position, count] : belt) {
            ASSERT_EQ(count, 1);
            if (last >= 0.0) {
                ASSERT_GE(position - last, p.conveyor.spacing - 1e-9);
            }
            last = position;
        }
    }
    EXPECT_GT(simulation.state().feeds_blocked, 0u);
}

TEST(PlantTest, ExtremeParametersStayStable) {
    // Random allowed parameters at the longest allowed step. Two trips in twelve
    // minutes and a restart exercise the fast modes near standstill.
    for (std::uint64_t trial = 0; trial < 12; ++trial) {
        PlantParameters p = default_parameters();
        std::uint64_t k = 0;
        visit_parameters(p, [&](const char* name, const char*, double& value, double low, double high) {
            const double u = uniform(99, trial, k++);
            // A few at their limits, the rest anywhere between.
            const double x = u < 0.15 ? 0.0 : u > 0.85 ? 1.0 : (u - 0.15) / 0.7;
            if (std::string(name) != "ageing") value = low + x * (high - low);
        });
        p.cooling.fan_high = std::max(p.cooling.fan_high, p.cooling.fan_low + 1.0);
        p.hydraulic.cut_out_pressure =
            std::max(p.hydraulic.cut_out_pressure, p.hydraulic.cut_in_pressure + 5.0e5);

        RunOptions options;
        options.step = 0.005;
        Simulation simulation(p, options);
        simulation.run(240.0);
        Controls off;
        off.hydraulic_enabled = false;
        off.conveyor_speed = 0.0;
        off.pump_speed = 0.0;
        simulation.set_controls(off);
        simulation.run(120.0);
        simulation.set_controls({});
        simulation.run(240.0);

        for (const double value : simulation.state().y) ASSERT_TRUE(std::isfinite(value));
        ASSERT_LT(std::abs(simulation.energy_residual()), 1e-4) << "trial " << trial;
        const double floor = -0.5;  // kPa, below any vapour pressure
        const std::size_t suction = signal_index("P-401.suction_pressure");
        for (const Sample& s : simulation.take_samples()) {
            ASSERT_GT(s.actual[suction], floor) << "trial " << trial << " at " << s.time;
        }
    }
}

// ---------------------------------------------------------------- reference cases

TEST(PlantTest, CoolantFlowSettlesAtTheAnalyticOperatingPoint) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(60.0);
    const PlantParameters& p = simulation.plant().parameters();
    const PlantState& s = simulation.state();

    const double n = s.y[at(pump_motor, speed)] / p.pump.rated_speed;
    const double expected = n * std::sqrt(
        p.pump.shutoff_head
        / (p.pump.head_curve + p.loop.resistance + p.loop.suction_resistance)
    );
    EXPECT_NEAR(s.y[coolant_flow], expected, 1e-6 * expected);
}

TEST(PlantTest, ConveyorMotorReachesTheAnalyticSteadyTemperature) {
    // The conveyor load is constant once the belt is populated, so the two-node
    // network has a closed-form steady state.
    PlantParameters p = quiet_parameters();
    Simulation simulation(p, {});
    Controls controls;
    controls.feed_interval = 600.0;  // almost empty belt
    simulation.set_controls(controls);
    simulation.run(6.0 * 3600.0);

    const MotorParameters& m = p.machine[conveyor_motor].motor;
    const PlantState& s = simulation.state();
    const double w = s.y[at(conveyor_motor, speed)];
    const MotorElectrical e = simulation.flows().electrical[conveyor_motor];

    const double frame_heat = e.winding_loss + e.iron_loss + friction_torque(m, w, 1.0) * w;
    const double frame_expected = p.ambient_temperature + frame_heat / frame_conductance(m, w);
    const double winding_expected = frame_expected + e.winding_loss / m.winding_to_frame;
    EXPECT_NEAR(s.y[at(conveyor_motor, frame)], frame_expected, 0.05);
    EXPECT_NEAR(s.y[at(conveyor_motor, winding)], winding_expected, 0.05);
}

TEST(PlantTest, ThroughputEqualsTheBottleneck) {
    // Demand below capacity: the feeder sets the rate.
    Simulation slow(quiet_parameters(), {});
    Controls controls;
    controls.feed_interval = 20.0;
    slow.set_controls(controls);
    slow.run(1800.0);
    EXPECT_NEAR(throughput_per_hour(slow.state(), slow.time()), 180.0, 0.5);

    // Demand above capacity: the press station sets it. Release 0.4, clear 0.8,
    // press 4.2, unload 2.0 and insert 0.9 s add up to 8.3 s.
    Simulation fast(quiet_parameters(), {});
    controls.feed_interval = 4.0;
    fast.set_controls(controls);
    fast.run(1800.0);
    EXPECT_NEAR(fast.state().cycle_time, 8.3, 0.03);
    EXPECT_NEAR(throughput_per_hour(fast.state(), fast.time()), 3600.0 / 8.3, 3.0);
}

TEST(PlantTest, HydraulicMotorCarriesThePumpLoad) {
    // Loaded pump: shaft power = p Q / (volumetric x mechanical efficiency).
    Simulation simulation(quiet_parameters(), {});
    simulation.run(300.0);
    while (!simulation.state().pump_loaded) simulation.run(0.1);
    simulation.run(0.2);
    ASSERT_TRUE(simulation.state().pump_loaded);
    const HydraulicParameters& h = simulation.plant().parameters().hydraulic;
    const Flows f = simulation.flows();
    const double w = simulation.state().y[at(hydraulic_motor, speed)];
    const double delivered = h.volumetric_efficiency * h.displacement * w;
    const double expected =
        f.oil_pressure * delivered / (h.volumetric_efficiency * h.mechanical_efficiency);
    EXPECT_NEAR(f.load_torque[hydraulic_motor] * w, expected, 1e-6 * expected);
    // 185 rad/s x 3.5e-6 m^3 x 160 to 200 bar / 0.92 is 11 to 14 kW.
    EXPECT_GT(expected, 11.0e3);
    EXPECT_LT(expected, 14.5e3);
}

TEST(PlantTest, CoolerHeatAgreesWithTheLogMeanMethod) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(5400.0);
    const Flows f = simulation.flows();
    const double flow = simulation.state().y[coolant_flow];
    const double water = 998.0 * flow * 4180.0;
    const double air = 3018.0 * f.fan_speed;
    const double conductance = 1.0
        / (1.0 / (4000.0 * std::pow(f.fan_speed, 0.6))
           + 1.0 / (7000.0 * std::pow(flow / 2.0e-3, 0.8)));

    const double cold_end = f.cooler_outlet - f.ambient;
    const double hot_end =
        f.cooler_outlet + f.cooler_heat / water - (f.ambient + f.cooler_heat / air);
    const double mean = (cold_end - hot_end) / std::log(cold_end / hot_end);
    EXPECT_NEAR(f.cooler_heat, conductance * mean, 1e-6 * f.cooler_heat);
}

TEST(PlantTest, FanPowerFollowsTheCubeLaw) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(5400.0);
    const Flows f = simulation.flows();
    ASSERT_GT(f.fan_speed, 0.3);
    ASSERT_LT(f.fan_speed, 0.95);
    EXPECT_NEAR(f.fan_power, 750.0 * std::pow(f.fan_speed, 3.0), 1e-9);
}

TEST(PlantTest, FanFollowsTheTankTemperature) {
    const Plant plant(quiet_parameters());
    PlantState state = plant.initial_state(1);
    // 24 to 34 C, but never below a fifth of full speed.
    for (const auto& [temperature, expected] :
         {std::pair{15.0, 0.2}, {25.0, 0.2}, {29.0, 0.5}, {33.0, 0.9}, {50.0, 1.0}}) {
        state.y[tank_temperature] = temperature;
        EXPECT_NEAR(plant.flows(state, 0.0, 1).fan_speed, expected, 1e-12) << temperature;
    }
}

TEST(PlantTest, AStoppedCellCoolsTowardsTheHall) {
    const Plant plant(quiet_parameters());
    PlantState state = plant.initial_state(1);
    state.controls = {0.0, 0.0, 600.0, false};
    state.next_feed = 1e9;
    state.y[oil_volume] = 0.0;  // an empty accumulator neither leaks nor heats the oil
    state.y[tank_temperature] = 40.0;
    state.y[oil_temperature] = 60.0;
    state.y[die_temperature] = 200.0;
    for (int i = 0; i < 720000; ++i) plant.step(state, 0.005, Method::rk4, 1);

    // One hour, with the time constant C / G of each body, towards 22 C.
    const auto after_an_hour = [](double start, double loss, double capacity) {
        return 22.0 + (start - 22.0) * std::exp(-3600.0 * loss / capacity);
    };
    EXPECT_NEAR(state.y[tank_temperature], after_an_hour(40.0, 12.0, 250.0 * 4180.0), 0.01);
    EXPECT_NEAR(state.y[oil_temperature], after_an_hour(60.0, 10.0, 230.0e3), 0.01);
    EXPECT_NEAR(state.y[die_temperature], after_an_hour(200.0, 4.0, 55.0e3), 0.01);
}

TEST(PlantTest, AForgedBilletKeepsTheFormingWork) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(300.0);
    while (simulation.state().press != PressPhase::closing) simulation.run(0.002);
    while (simulation.state().press != PressPhase::pressing) simulation.run(0.002);
    const auto in_press = [&] {
        for (const Billet& b : simulation.state().billets) {
            if (b.place == BilletPlace::press) return b.temperature;
        }
        throw std::runtime_error("the press is empty");
    };
    const double before = in_press();
    const Continuous start = simulation.state().y;
    while (simulation.state().press != PressPhase::dwell) simulation.run(0.002);
    const double work = simulation.state().y[forming_work] - start[forming_work];
    const double to_die = simulation.state().y[billet_heat] - start[billet_heat];
    // 55 % of 1.6 L at 160 to 200 bar is 14 to 18 kJ, or 9 to 11 K in 1.6 kg.
    EXPECT_GT(work / 1600.0, 8.0);
    EXPECT_LT(work / 1600.0, 11.5);
    EXPECT_NEAR(in_press() - before, (work - to_die) / 1600.0, 1e-6);
}

TEST(PlantTest, ForgingWorkHappensOnlyInThePressingPhase) {
    PlantParameters p = quiet_parameters();
    Simulation simulation(p, {});
    simulation.run(300.0);
    double last = simulation.state().y[forming_work];
    double pressing = 0.0;
    for (int i = 0; i < 30000; ++i) {
        const PressPhase before = simulation.state().press;
        simulation.run(0.002);
        const double work = simulation.state().y[forming_work] - last;
        last = simulation.state().y[forming_work];
        if (before == PressPhase::pressing) pressing += work;
        else ASSERT_EQ(work, 0.0);
    }
    // Six strokes a minute of 1.6 L at 160 to 200 bar, 55 % of it forming work.
    EXPECT_GT(pressing, 6 * 0.55 * 1.6e-3 * 1.5e7);
    EXPECT_LT(pressing, 6 * 0.55 * 1.6e-3 * 2.0e7);
}

TEST(PlantTest, ShorterFeedIntervalActsAtOnce) {
    Simulation simulation(quiet_parameters(), {});
    Controls controls;
    controls.feed_interval = 600.0;
    simulation.set_controls(controls);
    simulation.run(30.0);
    const std::uint64_t fed = simulation.state().billets_fed;
    controls.feed_interval = 10.0;
    simulation.set_controls(controls);
    simulation.run(11.0);
    EXPECT_EQ(simulation.state().billets_fed, fed + 1);
}

TEST(PlantTest, CycleTimeGrowsWhileThePressWaits) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(300.0);
    Controls stopped;
    stopped.conveyor_speed = 0.0;
    simulation.set_controls(stopped);
    simulation.run(600.0);
    const Sample last = simulation.take_samples().back();
    EXPECT_GT(last.actual[signal_index("PR-301.cycle_time")], 500.0);
}

TEST(PlantTest, HydraulicPressureStaysInTheUnloadingBand) {
    Simulation simulation(default_parameters(), {});
    simulation.run(600.0);
    const std::size_t index = signal_index("HPU-301.pressure");
    double low = 1e9, high = 0.0;
    simulation.take_samples();
    simulation.run(600.0);
    for (const Sample& s : simulation.take_samples()) {
        low = std::min(low, s.actual[index]);
        high = std::max(high, s.actual[index]);
    }
    EXPECT_LE(high, 201.0);
    EXPECT_GE(low, 140.0);
    EXPECT_GT(high - low, 30.0);
}

TEST(PlantTest, HealthyCellRunsWithoutWarnings) {
    Simulation simulation(default_parameters(), {});
    simulation.run(3.0 * 3600.0);
    simulation.take_samples();
    simulation.run(600.0);
    const auto table = signal_table();
    for (const Sample& s : simulation.take_samples()) {
        for (std::size_t i = 0; i < table.size(); ++i) {
            ASSERT_FALSE(s.measured[i] > table[i].high_warning) << table[i].id;
            ASSERT_FALSE(s.measured[i] < table[i].low_warning) << table[i].id;
        }
    }
}

TEST(PlantTest, BeltForceIsFrictionUnderTheBeltAndItsBillets) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(300.0);
    const PlantState& s = simulation.state();
    const auto on_belt = std::count_if(s.billets.begin(), s.billets.end(), [](const Billet& b) {
        return b.place == BilletPlace::infeed || b.place == BilletPlace::outfeed;
    });
    ASSERT_GT(on_belt, 1);
    // 220 kg of belt and 1.6 kg per billet at a friction of 0.35, plus 150 N in the bearings.
    const double expected = 0.35 * 9.81 * (220.0 + 1.6 * static_cast<double>(on_belt)) + 150.0;
    EXPECT_NEAR(simulation.flows().belt_force, expected, 1e-6);
}

TEST(PlantTest, BilletsCoolExponentiallyOnTheBelt) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(6.1);  // the first billet arrives after 6 s
    ASSERT_EQ(simulation.state().billets_fed, 1u);
    const double start = simulation.state().billets[0].temperature;
    simulation.run(10.0);
    const Billet& billet = simulation.state().billets[0];
    ASSERT_EQ(billet.place, BilletPlace::infeed);
    // 0.9 W/K from 1.6 kg of steel give a time constant of 1778 s towards 22 C.
    EXPECT_NEAR(billet.temperature, 22.0 + (start - 22.0) * std::exp(-10.0 / (1600.0 / 0.9)), 1e-6);
    EXPECT_LT(billet.temperature, start - 2.0);
}

TEST(PlantTest, BlockedCoolingActsOnTheWaterJacketToo) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(3600.0);
    const double healthy = simulation.flows().jacket_heat;
    simulation.inject({FaultKind::motor_cooling_blocked, hydraulic_motor, 1.0, 3600.0, 0.0});
    // Same temperatures, a tenth of the conductance. The water hardly warms up in the
    // jacket, so the heat falls almost in proportion.
    EXPECT_NEAR(simulation.flows().jacket_heat / healthy, 0.1, 0.002);
}

TEST(PlantTest, SuddenBlockageCannotPullThePressureBelowVapour) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(600.0);
    simulation.inject({FaultKind::suction_blockage, 0, 1.0, 600.0, 0.0});
    const double vapour = water_vapour_pressure(simulation.state().y[tank_temperature]);
    double lowest = 1e9;
    for (int i = 0; i < 2500; ++i) {
        simulation.run(0.002);
        lowest = std::min(lowest, simulation.flows().suction_pressure);
    }
    // The water column separates for a moment, so the limit is reached but not passed.
    EXPECT_NEAR(lowest, vapour, 20.0);
    EXPECT_LT(std::abs(simulation.energy_residual()), 1e-6);
}

TEST(PlantTest, MotorLossIsWhatTheShaftDoesNotReceive) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(1800.0);
    const Flows f = simulation.flows();
    // The coolant pump runs at constant load, so nothing goes into the rotor's speed.
    const double shaft =
        f.load_torque[pump_motor] * simulation.state().y[at(pump_motor, speed)];
    const double expected = f.electrical[pump_motor].electrical_power - shaft;
    EXPECT_NEAR(f.motor_loss[pump_motor], expected, 1e-3 * expected);
}

TEST(PlantTest, RefusedBilletsAreCountedOnce) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(300.0);
    ASSERT_EQ(simulation.state().feeds_blocked, 0u);
    Controls stopped;
    stopped.conveyor_speed = 0.0;
    simulation.set_controls(stopped);
    simulation.run(10.0);  // the belt runs down
    const std::uint64_t before = simulation.state().feeds_blocked;
    simulation.run(600.0);
    EXPECT_EQ(simulation.state().feeds_blocked - before, 60u);  // one every ten seconds
}

TEST(PlantTest, OnlyStandingBilletsAreWaiting) {
    const Plant plant(quiet_parameters());
    const ConveyorParameters& belt = plant.parameters().conveyor;
    PlantState state = plant.initial_state(1);
    EXPECT_EQ(billets_waiting(state, belt), 0u);
    const auto put = [&](std::size_t slot, std::uint64_t number, double position) {
        state.billets[slot] = {
            .number = number, .place = BilletPlace::infeed, .position = position,
            .temperature = 430.0, .forged = false,
        };
    };
    put(3, 1, belt.pick_position);
    put(0, 2, belt.pick_position - belt.spacing);
    put(5, 3, 1.0);  // still moving
    EXPECT_EQ(billets_waiting(state, belt), 2u);
    put(3, 1, belt.pick_position - 0.1);  // nobody has reached the stop
    EXPECT_EQ(billets_waiting(state, belt), 0u);
}

TEST(PlantTest, UnbalanceShortensBearingLifeAsTheRatingLifeSays) {
    PlantParameters p = quiet_parameters();
    p.ageing = 1000.0;  // keeps the numbers away from rounding, the damage stays small
    Simulation simulation(p, {});
    simulation.inject({FaultKind::rotor_unbalance, hydraulic_motor, 1.0, 0.0, 0.0});
    simulation.run(60.0);
    const PlantState before = simulation.state();
    simulation.run(60.0);
    const PlantState& after = simulation.state();
    ASSERT_LT(after.y[at(hydraulic_motor, frame)], 70.0);  // no temperature factor

    // 25 times 4.7e-4 kg m at the shaft speed adds to the 3740 N radial load.
    const double w = after.y[at(hydraulic_motor, speed)];
    const double load = 3740.0 + 25.0 * 4.7e-4 * w * w;
    const double life = 1e6 * std::pow(55.0e3 / load, 3.0);  // ISO 281, revolutions
    const double revolutions = 60.0 * w / 6.283185307;
    const double expected = 1000.0 * std::log(5.0) / 4.0 * revolutions / life;
    const double damage_added =
        after.y[at(hydraulic_motor, damage)] - before.y[at(hydraulic_motor, damage)];
    EXPECT_NEAR(damage_added, expected, 0.02 * expected);
}

// ---------------------------------------------------------------- numerics

TEST(PlantTest, ResultDoesNotDependOnTheStep) {
    const auto run = [](double step, Method method) {
        RunOptions options;
        options.step = step;
        options.method = method;
        Simulation simulation(quiet_parameters(), options);
        simulation.run(1200.0);
        return simulation;
    };
    const Simulation reference = run(0.0005, Method::rk4);
    for (const double step : {0.002, 0.005}) {
        const Simulation other = run(step, Method::rk4);
        EXPECT_EQ(other.state().billets_done, reference.state().billets_done);
        EXPECT_NEAR(other.state().y[tank_temperature], reference.state().y[tank_temperature], 0.02);
        EXPECT_NEAR(other.state().y[die_temperature], reference.state().y[die_temperature], 0.5);
        const double energy = reference.state().y[at(hydraulic_motor, motor_energy)];
        EXPECT_NEAR(other.state().y[at(hydraulic_motor, motor_energy)], energy, 0.005 * energy);
    }
}

TEST(PlantTest, ColdStartPassesThroughMountResonance) {
    // Run-up crosses the 12 Hz mount mode, so vibration peaks and then settles.
    Simulation simulation(quiet_parameters(), {});
    simulation.run(10.0);
    const std::size_t index = signal_index("HPU-301.vibration");
    double peak = 0.0;
    const auto samples = simulation.take_samples();
    for (const Sample& s : samples) peak = std::max(peak, s.actual[index]);
    EXPECT_GT(peak, 1.05 * samples.back().actual[index]);
}

TEST(PlantTest, StoppedPumpStarvesTheCoolingLoop) {
    Simulation simulation(quiet_parameters(), {});
    simulation.run(1800.0);
    const double before = mean(simulation, "PR-301.die_temp", 60.0);
    Controls controls;
    controls.pump_speed = 0.0;
    simulation.set_controls(controls);
    simulation.run(300.0);
    EXPECT_LT(simulation.state().y[coolant_flow], 1e-5);
    EXPECT_GT(mean(simulation, "PR-301.die_temp", 60.0), before + 15.0);
}
