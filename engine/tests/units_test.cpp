// Dimensional consistency by change of units. If a formula is consistent, scaling
// the base units of mass, length and time scales its result by the matching power
// and nothing else. A missing factor or a hidden dimensional constant fails here.
#include "forge/models/heat_exchanger.hpp"
#include "forge/plant.hpp"

#include <gtest/gtest.h>

#include <cmath>

using namespace forge;

namespace {

// One new unit of mass, length and time, in old units.
constexpr double mass = 3.7;
constexpr double length = 0.21;
constexpr double time_unit = 5.3;

double unit(double m, double l, double t) {
    return std::pow(mass, m) * std::pow(length, l) * std::pow(time_unit, t);
}

const double power = unit(1, 2, -3);
const double torque = unit(1, 2, -2);
const double rate = unit(0, 0, -1);
const double pressure = unit(1, -1, -2);
const double flow = unit(0, 3, -1);
const double curve = unit(0, -5, 2);

void expect_scaled(double scaled, double original, double factor) {
    EXPECT_NEAR(scaled, original * factor, 1e-9 * std::abs(original * factor));
}

MotorParameters scaled(MotorParameters m) {
    m.rated_power *= power;
    m.stator_loss *= power;
    m.iron_loss *= power;
    m.rated_speed *= rate;
    m.synchronous_speed *= rate;
    return m;
}

PumpParameters scaled(PumpParameters p) {
    p.rated_speed *= rate;
    p.shutoff_head *= length;
    p.head_curve *= curve;
    p.shutoff_power *= power;
    p.power_slope *= power / flow;
    p.npsh_required_0 *= length;
    p.npsh_required_q *= unit(0, -8, 3);
    p.density *= unit(1, -3, 0);
    p.gravity *= unit(0, 1, -2);
    return p;
}

HydraulicParameters scaled(HydraulicParameters h) {
    h.accumulator_volume *= unit(0, 3, 0);
    h.precharge_pressure *= pressure;
    return h;
}

const PlantParameters defaults = default_parameters();

}  // namespace

TEST(UnitsTest, Motor) {
    const MotorParameters m = defaults.machine[hydraulic_motor].motor;
    const auto a = motor_electrical(m, 180.0, 175.0, 80.0, true);
    const auto b = motor_electrical(scaled(m), 180.0 * rate, 175.0 * rate, 80.0, true);
    expect_scaled(b.torque, a.torque, torque);
    expect_scaled(b.electrical_power, a.electrical_power, power);
    expect_scaled(b.winding_loss, a.winding_loss, power);
    expect_scaled(b.current, a.current, 1.0);
}

TEST(UnitsTest, Pump) {
    const PumpParameters p = defaults.pump;
    const PumpParameters s = scaled(p);
    const double w = 350.0, q = 1.8e-3;
    expect_scaled(pump_head(s, w * rate, q * flow), pump_head(p, w, q), length);
    expect_scaled(pump_shaft_torque(s, w * rate, q * flow), pump_shaft_torque(p, w, q), torque);
    expect_scaled(pump_efficiency(s, w * rate, q * flow), pump_efficiency(p, w, q), 1.0);
    expect_scaled(npsh_required(s, w * rate, q * flow), npsh_required(p, w, q), length);
}

TEST(UnitsTest, HydraulicAccumulator) {
    const HydraulicParameters h = defaults.hydraulic;
    const double volume = 6.0e-3;
    const double scaled_volume = volume * unit(0, 3, 0);
    expect_scaled(
        accumulator_pressure(scaled(h), scaled_volume), accumulator_pressure(h, volume), pressure
    );
    expect_scaled(
        accumulator_energy(scaled(h), scaled_volume), accumulator_energy(h, volume), torque
    );
}

TEST(UnitsTest, HeatExchanger) {
    expect_scaled(
        exchanger_heat(300.0 * power, 1140.0 * power, 3300.0 * power, 45.0, 30.0),
        exchanger_heat(300.0, 1140.0, 3300.0, 45.0, 30.0), power
    );
}

TEST(UnitsTest, VibrationAndBearing) {
    const double unbalance = 4.7e-4, m = 180.0, wn = 75.4, w = 184.8;
    expect_scaled(
        unbalance_amplitude(unbalance * unit(1, 1, 0), m * mass, wn * rate, 0.08, w * rate),
        unbalance_amplitude(unbalance, m, wn, 0.08, w), length
    );
    BearingParameters b = defaults.machine[pump_motor].bearing;
    const double original = outer_race_frequency(b, w);
    b.ball_diameter *= length;
    b.pitch_diameter *= length;
    expect_scaled(outer_race_frequency(b, w * rate), original, rate);
}
