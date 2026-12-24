#include "forge/models/heat_exchanger.hpp"
#include "forge/plant.hpp"

#include <gtest/gtest.h>

#include <cmath>
#include <numbers>

using namespace forge;

namespace {
const PlantParameters defaults = default_parameters();
}

// ---------------------------------------------------------------- motor

TEST(MotorTest, KlossCurvePassesThroughRatedAndBreakdownPoints) {
    for (const MachineParameters& machine : defaults.machine) {
        const MotorParameters& m = machine.motor;
        EXPECT_NEAR(air_gap_torque(m, m.rated_slip()), m.rated_torque(), 1e-9 * m.rated_torque());

        const double slip_b = m.breakdown_slip();
        const double peak = air_gap_torque(m, slip_b);
        EXPECT_NEAR(peak, m.breakdown_ratio * m.rated_torque(), 1e-9 * peak);
        EXPECT_LT(air_gap_torque(m, 0.99 * slip_b), peak);
        EXPECT_LT(air_gap_torque(m, 1.01 * slip_b), peak);
    }
}

TEST(MotorTest, RatedPointDrawsRatedCurrent) {
    for (const MachineParameters& machine : defaults.machine) {
        const MotorParameters& m = machine.motor;
        const auto e = motor_electrical(
            m, m.synchronous_speed, m.rated_speed, copper_reference_temperature, true
        );
        EXPECT_NEAR(e.current, m.rated_current, 1e-9 * m.rated_current);
    }
}

TEST(MotorTest, ElectricalPowerSplitsIntoShaftPowerAndLosses) {
    const MotorParameters& m = defaults.machine[pump_motor].motor;
    for (const double speed : {0.0, 150.0, 340.0, 364.4, 376.0, 390.0}) {
        const auto e = motor_electrical(m, m.synchronous_speed, speed, 90.0, true);
        EXPECT_NEAR(
            e.electrical_power, e.torque * speed + e.winding_loss + e.iron_loss,
            1e-9 * std::abs(e.electrical_power)
        );
    }
}

TEST(MotorTest, CopperResistanceMatchesTheHandbookLine) {
    // R(t) = R20 (1 + 0.00393 (t - 20)), so R(155) / R(75) = 1.5306 / 1.2162.
    const MotorParameters& m = defaults.machine[pump_motor].motor;
    const auto stator = [&](double temperature) {
        const auto e = motor_electrical(m, m.synchronous_speed, m.rated_speed, temperature, true);
        return e.winding_loss - e.torque * m.rated_slip();
    };
    EXPECT_NEAR(stator(155.0) / stator(75.0), 1.5306 / 1.2162, 1e-4);
}

TEST(MotorTest, ShaftFanSetsTheCooling) {
    const MotorParameters& m = defaults.machine[pump_motor].motor;
    EXPECT_NEAR(frame_conductance(m, m.rated_speed), m.frame_to_air, 1e-12);
    EXPECT_NEAR(frame_conductance(m, 0.0), m.still_air_fraction * m.frame_to_air, 1e-12);
    EXPECT_NEAR(frame_conductance(m, 0.5 * m.rated_speed), 0.675 * m.frame_to_air, 1e-12);
}

TEST(MotorTest, NothingFlowsWithoutSupply) {
    const auto e = motor_electrical(defaults.machine[0].motor, 188.5, 100.0, 60.0, false);
    EXPECT_EQ(e.torque, 0.0);
    EXPECT_EQ(e.current, 0.0);
    EXPECT_EQ(e.electrical_power, 0.0);
}

// ---------------------------------------------------------------- pump

TEST(PumpTest, AffinityLaws) {
    const PumpParameters& p = defaults.pump;
    const double w = p.rated_speed;
    const double q = 2.0e-3;
    for (const double n : {0.5, 0.8, 1.2}) {
        EXPECT_NEAR(pump_head(p, n * w, n * q), n * n * pump_head(p, w, q), 1e-9);
        EXPECT_NEAR(
            pump_shaft_torque(p, n * w, n * q), n * n * pump_shaft_torque(p, w, q), 1e-9
        );
        EXPECT_NEAR(pump_efficiency(p, n * w, n * q), pump_efficiency(p, w, q), 1e-9);
        EXPECT_NEAR(npsh_required(p, n * w, n * q), n * n * npsh_required(p, w, q), 1e-9);
    }
}

// Pedrollo CP 160B at 3450 1/min, General Catalogue 60 Hz, pages 73 and 74. Heads
// are the printed table, rounded there to 0.5 m. Power and NPSH were read off the
// printed curves by eye, to about 0.03 kW and 0.15 m.
constexpr double litres_per_minute = 1.0 / 60000.0;

TEST(PumpTest, HeadFollowsTheCatalogueTable) {
    const PumpParameters& p = defaults.pump;
    const double table[][2] = {
        {0, 37.0}, {50, 36.0}, {75, 35.5}, {100, 34.5}, {125, 33.5},
        {150, 31.5}, {175, 29.0}, {200, 26.5}, {220, 23.0},
    };
    for (const auto& [flow, head] : table) {
        EXPECT_NEAR(pump_head(p, p.rated_speed, flow * litres_per_minute), head, 0.85)
            << flow << " L/min";
    }
}

TEST(PumpTest, ShaftPowerFollowsTheCatalogueCurve) {
    const PumpParameters& p = defaults.pump;
    const double curve[][2] = {{50, 980}, {100, 1190}, {150, 1420}, {200, 1570}, {220, 1590}};
    for (const auto& [flow, power] : curve) {
        const double torque = pump_shaft_torque(p, p.rated_speed, flow * litres_per_minute);
        EXPECT_NEAR(torque * p.rated_speed, power, 50.0) << flow << " L/min";
    }
}

TEST(PumpTest, RequiredSuctionHeadFollowsTheCatalogueCurve) {
    const PumpParameters& p = defaults.pump;
    const double curve[][2] = {
        {50, 1.5}, {100, 1.85}, {125, 2.1}, {150, 2.7},
        {175, 3.45}, {200, 4.65}, {220, 5.85}, {240, 7.45},
    };
    for (const auto& [flow, npsh] : curve) {
        EXPECT_NEAR(npsh_required(p, p.rated_speed, flow * litres_per_minute), npsh, 0.2)
            << flow << " L/min";
    }
}

TEST(PumpTest, BestEfficiencyIsWhereTheCataloguePutsIt) {
    // The catalogue marks 57 % as the best point of the CP 160 sizes, between 170
    // and 200 L/min.
    const PumpParameters& p = defaults.pump;
    EXPECT_NEAR(peak_efficiency(p), 0.57, 0.02);
    double best = 0.0, best_flow = 0.0;
    for (double flow = 50.0; flow <= 220.0; flow += 1.0) {
        const double e = pump_efficiency(p, p.rated_speed, flow * litres_per_minute);
        if (e > best) { best = e; best_flow = flow; }
    }
    EXPECT_GT(best_flow, 160.0);
    EXPECT_LT(best_flow, 200.0);
}

TEST(PumpTest, AvailableSuctionHeadByHand) {
    // 25 C water, 1.5 m of liquid above the pump, 2 L/s through 2e6 s^2/m^5:
    // (101325 - 3169) / (998 * 9.81) + 1.5 - 8.0 = 10.026 + 1.5 - 8.0 = 3.526 m.
    EXPECT_NEAR(npsh_available(defaults.pump, defaults.loop, 2.0e6, 2.0e-3, 25.0), 3.526, 0.01);
}

TEST(PumpTest, FlowChokesBeforeThePressureReachesVacuum) {
    EXPECT_DOUBLE_EQ(surviving_head(defaults.pump, 10.0, 3.0), 1.0);
    EXPECT_NEAR(surviving_head(defaults.pump, 1.5, 4.0), 1.0 - defaults.pump.cavitation_head_loss, 1e-12);
    EXPECT_DOUBLE_EQ(surviving_head(defaults.pump, 0.0, 3.0), 0.0);
}

TEST(PumpTest, VapourPressureMatchesSteamTables) {
    // Saturation pressure of water in Pa.
    EXPECT_NEAR(water_vapour_pressure(20.0), 2339.0, 0.01 * 2339.0);
    EXPECT_NEAR(water_vapour_pressure(25.0), 3169.0, 0.01 * 3169.0);
    EXPECT_NEAR(water_vapour_pressure(60.0), 19946.0, 0.01 * 19946.0);
    EXPECT_NEAR(water_vapour_pressure(100.0), 101325.0, 0.01 * 101325.0);
}

TEST(PumpTest, CavitationGrowsAsTheMarginDisappears) {
    EXPECT_EQ(cavitation_intensity(3.0), 0.0);
    EXPECT_EQ(cavitation_intensity(-3.0), 1.0);
    double last = 0.0;
    for (double margin = 0.5; margin > -1.5; margin -= 0.05) {
        const double value = cavitation_intensity(margin);
        EXPECT_GE(value, last);
        last = value;
    }
}

// ---------------------------------------------------------------- heat exchangers

TEST(HeatExchangerTest, EffectivenessLimits) {
    EXPECT_DOUBLE_EQ(counterflow_effectiveness(0.0, 0.5), 0.0);
    EXPECT_NEAR(counterflow_effectiveness(1.3, 0.0), 1.0 - std::exp(-1.3), 1e-12);
    EXPECT_NEAR(counterflow_effectiveness(2.0, 1.0), 2.0 / 3.0, 1e-12);
    EXPECT_NEAR(counterflow_effectiveness(2.0, 1.0 - 1e-7), 2.0 / 3.0, 1e-6);
    EXPECT_NEAR(counterflow_effectiveness(60.0, 0.6), 1.0, 1e-9);
}

TEST(HeatExchangerTest, AgreesWithTheLogMeanTemperatureDifference) {
    // The two textbook methods must give the same heat flow.
    const double ua = 2500.0, hot_rate = 8360.0, cold_rate = 3018.0;
    const double hot_in = 35.0, cold_in = 22.0;
    const double heat = exchanger_heat(ua, hot_rate, cold_rate, hot_in, cold_in);

    const double hot_end = hot_in - (cold_in + heat / cold_rate);
    const double cold_end = (hot_in - heat / hot_rate) - cold_in;
    const double mean = (hot_end - cold_end) / std::log(hot_end / cold_end);
    EXPECT_NEAR(heat, ua * mean, 1e-9 * heat);
}

TEST(HeatExchangerTest, WorkedExample) {
    // UA 1000 W/K, rates 2000 and 1000 W/K, inlets 90 and 20 C. NTU = 1, Cr = 0.5:
    // e = (1 - exp(-0.5)) / (1 - 0.5 exp(-0.5)) = 0.39347 / 0.69673 = 0.56474,
    // Q = 0.56474 * 1000 * 70 = 39532 W.
    EXPECT_NEAR(exchanger_heat(1000.0, 2000.0, 1000.0, 90.0, 20.0), 39532.0, 1.0);
}

TEST(HeatExchangerTest, StoppedStreamCarriesNoHeat) {
    EXPECT_EQ(exchanger_heat(500.0, 0.0, 100.0, 80.0, 20.0), 0.0);
    EXPECT_EQ(body_heat(500.0, 0.0, 80.0, 20.0), 0.0);
}

// ---------------------------------------------------------------- hydraulics

TEST(HydraulicsTest, StoredEnergyIsTheIntegralOfPressure) {
    const HydraulicParameters& h = defaults.hydraulic;
    const double volume = 8.0e-3;
    constexpr int n = 20000;
    double work = 0.0;
    for (int i = 0; i < n; ++i) {
        work += accumulator_pressure(h, (i + 0.5) * volume / n) * volume / n;
    }
    EXPECT_NEAR(accumulator_energy(h, volume), work, 1e-7 * work);
}

TEST(HydraulicsTest, VolumeAndPressureAreInverse) {
    const HydraulicParameters& h = defaults.hydraulic;
    for (const double pressure : {1.2e7, 1.6e7, 2.0e7}) {
        EXPECT_NEAR(accumulator_pressure(h, oil_volume_at(h, pressure)), pressure, 1e-6 * pressure);
    }
}

// ---------------------------------------------------------------- bearing and vibration

TEST(BearingTest, RatingLifeFollowsTheCubeLaw) {
    EXPECT_DOUBLE_EQ(rating_life(1000.0, 1000.0), 1e6);
    EXPECT_DOUBLE_EQ(rating_life(10000.0, 1000.0), 1e9);
}

TEST(BearingTest, DamageReachesOneAfterTheRatingLife) {
    const BearingParameters& b = defaults.machine[conveyor_motor].bearing;
    const double speed = 182.2;
    const double life = rating_life(b.dynamic_capacity, b.load) * 2.0 * std::numbers::pi / speed;
    constexpr int n = 2000;
    Vector<1> worn{0.0};
    for (int i = 0; i < n; ++i) {
        worn = integrate_step(Method::rk4, worn, life / n, [&](const Vector<1>& d) {
            return Vector<1>{damage_rate(b, speed, 40.0, 0.0, d[0])};
        });
        // Damage accelerates, so it lags behind the share of the life that is used.
        ASSERT_NEAR(life_used(worn[0]), (i + 1.0) / n, 1e-9);
    }
    EXPECT_NEAR(worn[0], 1.0, 1e-9);
}

TEST(BearingTest, ExtraLoadShortensTheLifeByTheCube) {
    const BearingParameters& b = defaults.machine[pump_motor].bearing;
    const double light = damage_rate(b, 300.0, 40.0, 0.0, 0.0);
    EXPECT_NEAR(damage_rate(b, 300.0, 40.0, b.load, 0.0) / light, 8.0, 1e-9);
}

TEST(BearingTest, OuterRaceFrequencyOfA6205Bearing) {
    // 9 balls of 0.3126 in on a 1.537 in pitch circle: 3.5848 times shaft speed,
    // as published with the Case Western Reserve bearing data.
    const BearingParameters b{0.0, 0.0, 9.0, 0.3126, 1.537};
    EXPECT_NEAR(outer_race_frequency(b, 2.0 * std::numbers::pi), 3.5848, 5e-4);
}

TEST(VibrationTest, UnbalanceResponseMatchesTimeIntegration) {
    const VibrationParameters& v = defaults.machine[hydraulic_motor].vibration;
    for (const double speed : {40.0, 75.4, 184.8}) {
        const double dt = 1e-4;
        const double wn = v.natural_frequency;
        Vector<3> y{0.0, 0.0, 0.0};  // displacement, velocity, time
        double peak = 0.0;
        for (int i = 0; i < 60000; ++i) {
            y = integrate_step(Method::rk4, y, dt, [&](const Vector<3>& s) {
                const double force = v.unbalance * speed * speed * std::sin(speed * s[2]);
                return Vector<3>{
                    s[1],
                    force / v.machine_mass - 2.0 * v.damping_ratio * wn * s[1] - wn * wn * s[0],
                    1.0,
                };
            });
            if (i > 50000) peak = std::max(peak, std::abs(y[0]));
        }
        const double predicted = unbalance_amplitude(
            v.unbalance, v.machine_mass, wn, v.damping_ratio, speed
        );
        EXPECT_NEAR(peak, predicted, 1e-3 * predicted);
    }
}

TEST(VibrationTest, WaveformCarriesTheReportedLevel) {
    const MachineParameters& machine = defaults.machine[pump_motor];
    const VibrationComponents level{0.9e-3, 2.1e-3, 0.7e-3, 0.5e-3};
    const auto wave = vibration_waveform(
        machine.vibration, machine.bearing, level, 364.4, 25600.0, 65536, 5
    );
    double squares = 0.0;
    for (const double x : wave) squares += x * x;
    const double rms = std::sqrt(squares / static_cast<double>(wave.size()));
    EXPECT_NEAR(rms, level.total(), 0.02 * level.total());
}

// ---------------------------------------------------------------- robot

TEST(RobotTest, QuinticProfileIsConsistent) {
    // Velocity and acceleration are the derivatives of position.
    constexpr double h = 1e-5;
    for (const double s : {0.1, 0.35, 0.5, 0.8}) {
        EXPECT_NEAR((quintic(s + h) - quintic(s - h)) / (2 * h), quintic_velocity(s), 1e-8);
        EXPECT_NEAR(
            (quintic_velocity(s + h) - quintic_velocity(s - h)) / (2 * h),
            quintic_acceleration(s), 1e-7
        );
    }
    EXPECT_DOUBLE_EQ(quintic(1.0), 1.0);
}

TEST(RobotTest, LiftingWorkEqualsPotentialEnergy) {
    // Slow vertical move: kinetic work cancels out, only m g h remains.
    const RobotParameters robot{20.0, 0.0, 1.0};
    const Point low{0.0, 0.0, 0.0}, high{0.0, 1.5, 0.0};
    constexpr double duration = 60.0;
    constexpr int n = 20000;
    double energy = 0.0;
    for (int i = 0; i < n; ++i) {
        energy += robot_power(robot, low, high, duration, (i + 0.5) / n) * duration / n;
    }
    EXPECT_NEAR(energy, 20.0 * 9.81 * 1.5, 1e-6 * energy);
}
