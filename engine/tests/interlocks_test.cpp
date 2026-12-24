// Protection, interlocks and hand-overs. Most cases set up one state and take one step,
// so the threshold itself is tested and not only its effect hours later.
#include "forge/simulation.hpp"

#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>

#include "support.hpp"

using namespace forge;
using testing_support::quiet_parameters;

namespace {

constexpr double dt = 0.002;

class InterlockTest : public testing::Test {
protected:
    const PlantParameters p = quiet_parameters();
    const Plant plant{p};
    PlantState state = plant.initial_state(1);

    void step() { plant.step(state, dt, Method::rk4, 1); }

    // A billet lies in the open press and both robots are away.
    void load_press() {
        state.billets[0] = {
            .number = 1, .place = BilletPlace::press, .position = 0.0,
            .temperature = 430.0, .forged = false,
        };
        state.next_feed = 1e9;
    }
};

}  // namespace

// ---------------------------------------------------------------- motor protection

TEST_F(InterlockTest, EachMotorTripsAtItsWindingLimit) {
    for (std::size_t m = 0; m < machine_count; ++m) {
        const auto machine = static_cast<MachineId>(m);
        state = plant.initial_state(1);
        state.y[at(machine, winding)] = 154.9;
        step();
        EXPECT_FALSE(state.tripped[m]) << m;
        state.y[at(machine, winding)] = 155.0;
        step();
        EXPECT_TRUE(state.tripped[m]) << m;
        EXPECT_EQ(state.drive_speed[m], 0.0) << m;
        // Cooling down does not reset the protection.
        state.y[at(machine, winding)] = 40.0;
        step();
        EXPECT_TRUE(state.tripped[m]) << m;
    }
}

TEST(ProtectionTest, OverloadedMotorStopsBeforeTheWindingPassesItsLimit) {
    Simulation simulation(quiet_parameters(), {});
    simulation.inject({FaultKind::conveyor_obstruction, 0, 1.0, 60.0, 0.0});
    double hottest = 0.0;
    for (int i = 0; i < 18000 && !simulation.state().tripped[conveyor_motor]; ++i) {
        simulation.run(0.1);
        hottest = std::max(hottest, simulation.state().y[at(conveyor_motor, winding)]);
    }
    ASSERT_TRUE(simulation.state().tripped[conveyor_motor]);
    EXPECT_NEAR(hottest, 155.0, 0.1);
}

// ---------------------------------------------------------------- press

TEST_F(InterlockTest, PressNeedsAHundredAndFortyBar) {
    load_press();
    state.y[oil_volume] = oil_volume_at(p.hydraulic, 1.39e7);
    step();
    EXPECT_EQ(state.press, PressPhase::open_empty);
    state.y[oil_volume] = oil_volume_at(p.hydraulic, 1.41e7);
    step();
    EXPECT_EQ(state.press, PressPhase::closing);
}

TEST_F(InterlockTest, HotDieHoldsThePressUntilItHasCooledByEightKelvin) {
    load_press();
    for (const auto& [temperature, held] : {
             std::pair{229.9, false}, {230.1, true}, {222.5, true}, {221.9, false}}) {
        state.press = PressPhase::open_empty;
        state.y[die_temperature] = temperature;
        step();
        EXPECT_EQ(state.press_hold, held) << temperature;
        EXPECT_EQ(state.press, held ? PressPhase::open_empty : PressPhase::closing) << temperature;
    }
}

TEST_F(InterlockTest, HotOilHoldsThePressUntilItHasCooledByFourKelvin) {
    load_press();
    for (const auto& [temperature, held] : {
             std::pair{79.9, false}, {80.1, true}, {76.5, true}, {75.9, false}}) {
        state.press = PressPhase::open_empty;
        state.y[oil_temperature] = temperature;
        step();
        EXPECT_EQ(state.press_hold, held) << temperature;
        EXPECT_EQ(state.press, held ? PressPhase::open_empty : PressPhase::closing) << temperature;
    }
}

TEST_F(InterlockTest, PressWaitsForTheLoadingRobotToLeave) {
    load_press();
    for (const RobotPhase phase :
         {RobotPhase::inserting, RobotPhase::releasing, RobotPhase::clearing}) {
        state.robots[0] = {phase, 0.0};
        step();
        EXPECT_EQ(state.press, PressPhase::open_empty) << static_cast<int>(phase);
    }
    state.robots[0] = {RobotPhase::returning, 0.0};
    step();
    EXPECT_EQ(state.press, PressPhase::closing);
}

TEST_F(InterlockTest, UnloadingRobotWaitsForRoomOnTheBelt) {
    state.next_feed = 1e9;
    state.robots[1] = {RobotPhase::holding, 0.0};
    state.billets[0] = {
        .number = 1, .place = BilletPlace::outfeed,
        .position = p.conveyor.place_position + p.conveyor.spacing - 0.01,
        .temperature = 400.0, .forged = true,
    };
    step();
    EXPECT_EQ(state.robots[1].phase, RobotPhase::holding);
    state.billets[0].position += 0.02;
    step();
    EXPECT_EQ(state.robots[1].phase, RobotPhase::inserting);
}

TEST(HandoverTest, RobotsStayClearOfThePressAndOfEachOther) {
    Controls busy;
    busy.feed_interval = 6.0;  // faster than the press, so every hand-over is contested
    Simulation simulation(quiet_parameters(), {});
    simulation.set_controls(busy);
    const Point die = robot_motion(0, RobotPhase::inserting).to;
    int strokes = 0;
    PressPhase last = PressPhase::open_empty;
    for (int i = 0; i < 60000; ++i) {
        simulation.run(dt);
        const PlantState& s = simulation.state();
        if (s.press == PressPhase::closing && last != PressPhase::closing) ++strokes;
        last = s.press;
        const auto distance = [&](std::size_t robot) {
            const Point tool = simulation.plant().gripper(s, robot);
            return std::hypot(tool.x - die.x, tool.y - die.y, tool.z - die.z);
        };
        const double nearest = std::min(distance(0), distance(1));
        const double other = std::max(distance(0), distance(1));
        ASSERT_GT(other, 1.0) << "both robots in the die at " << simulation.time() << " s";
        if (s.press == PressPhase::open_empty || s.press == PressPhase::open_done) continue;
        ASSERT_GT(nearest, 1.0) << "robot under the ram at " << simulation.time() << " s";
    }
    EXPECT_GT(strokes, 10);
}

// ---------------------------------------------------------------- hydraulic unloading

TEST_F(InterlockTest, HydraulicPumpLoadsAndUnloadsAtTheSetPressures) {
    for (const auto& [bar, loaded] : {
             std::pair{180.0, false}, {159.9, true}, {180.0, true}, {200.1, false}}) {
        state.y[oil_volume] = oil_volume_at(p.hydraulic, bar * 1e5);
        step();
        EXPECT_EQ(state.pump_loaded, loaded) << bar;
    }
}
