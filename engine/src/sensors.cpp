#include "forge/sensors.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <numbers>

#include "forge/random.hpp"

namespace forge {
namespace {

constexpr double none = std::numeric_limits<double>::quiet_NaN();
constexpr std::uint64_t sensor_stream = 100;

enum Equipment : std::uint32_t { cv101, r201, r202, pr301, hpu301, p401, ct401, t401, cell };

constexpr std::array<EquipmentInfo, 9> equipment{{
    {"CV-101", "Belt conveyor"},
    {"R-201", "Loading robot"},
    {"R-202", "Unloading robot"},
    {"PR-301", "Forging press"},
    {"HPU-301", "Hydraulic power unit"},
    {"P-401", "Coolant pump"},
    {"CT-401", "Dry cooler"},
    {"T-401", "Coolant tank"},
    {"CELL", "Whole cell"},
}};

// Vibration limits are the ISO 10816-1 class I zone borders B/C and C/D.
constexpr std::array<SignalInfo, 32> signals{{
    {"CV-101.belt_speed", cv101, "Belt speed", "m/s", 0.001, 0.001, 0.15, 0.22, none, none, 0.10, true},
    {"CV-101.current", cv101, "Motor current", "A", 0.01, 0.01, none, none, 1.65, 2.2, 0.8, true},
    {"CV-101.winding_temp", cv101, "Winding temperature", "\u00b0C", 0.25, 0.1, none, none, 120.0, 145.0, 45.0, true},
    {"CV-101.vibration", cv101, "Vibration velocity", "mm/s", 0.03, 0.01, none, none, 1.8, 4.5, 3.0, true},
    {"CV-101.power", cv101, "Electrical power", "kW", 0.003, 0.001, none, none, 0.95, 1.5, 0.4, true},
    {"R-201.power", r201, "Electrical power", "kW", 0.01, 0.01, none, none, none, none, 0.5, true},
    {"R-202.power", r202, "Electrical power", "kW", 0.01, 0.01, none, none, none, none, 0.5, true},
    {"PR-301.die_temp", pr301, "Die temperature", "\u00b0C", 0.8, 0.5, none, none, 210.0, 230.0, 60.0, true},
    {"PR-301.cycle_time", pr301, "Cycle time", "s", 0.0, 0.01, none, none, 14.0, 25.0, 0.0, false},
    {"PR-301.ram_travel", pr301, "Ram travel", "mm", 0.2, 0.1, none, none, none, none, 20.0, true},
    {"HPU-301.pressure", hpu301, "System pressure", "bar", 0.4, 0.1, 125.0, 140.0, 215.0, 230.0, 30.0, true},
    {"HPU-301.oil_temp", hpu301, "Oil temperature", "\u00b0C", 0.2, 0.1, none, none, 65.0, 78.0, 25.0, true},
    {"HPU-301.current", hpu301, "Motor current", "A", 0.12, 0.1, none, none, 27.0, 34.0, 8.0, true},
    {"HPU-301.winding_temp", hpu301, "Winding temperature", "\u00b0C", 0.25, 0.1, none, none, 120.0, 145.0, 45.0, true},
    {"HPU-301.vibration", hpu301, "Vibration velocity", "mm/s", 0.04, 0.01, none, none, 1.8, 4.5, 3.0, true},
    {"HPU-301.power", hpu301, "Electrical power", "kW", 0.05, 0.01, none, none, none, none, 4.0, true},
    {"P-401.flow", p401, "Coolant flow", "L/min", 0.5, 0.1, 70.0, 100.0, none, none, 40.0, true},
    {"P-401.suction_pressure", p401, "Suction pressure", "kPa", 0.3, 0.1, 25.0, 60.0, none, none, 30.0, true},
    {"P-401.discharge_pressure", p401, "Discharge pressure", "bar", 0.01, 0.01, 1.8, 2.5, none, none, 1.0, true},
    {"P-401.current", p401, "Motor current", "A", 0.015, 0.01, none, none, 2.9, 3.8, 1.0, true},
    {"P-401.winding_temp", p401, "Winding temperature", "\u00b0C", 0.25, 0.1, none, none, 120.0, 145.0, 45.0, true},
    {"P-401.vibration", p401, "Vibration velocity", "mm/s", 0.03, 0.01, none, none, 1.8, 4.5, 3.0, true},
    {"P-401.power", p401, "Electrical power", "kW", 0.005, 0.001, none, none, 1.75, 2.3, 0.5, true},
    {"CT-401.fan_speed", ct401, "Fan speed", "%", 0.3, 0.1, 5.0, 15.0, none, none, 30.0, true},
    {"CT-401.outlet_temp", ct401, "Outlet temperature", "\u00b0C", 0.15, 0.1, none, none, 42.0, 55.0, 15.0, true},
    {"CT-401.power", ct401, "Electrical power", "kW", 0.003, 0.001, none, none, none, none, 0.3, true},
    {"T-401.temp", t401, "Tank temperature", "\u00b0C", 0.12, 0.1, none, none, 42.0, 55.0, 15.0, true},
    {"CELL.throughput", cell, "Throughput", "parts/h", 0.0, 1.0, none, 250.0, none, none, 0.0, false},
    {"CELL.belt_queue", cell, "Billets waiting", "parts", 0.0, 1.0, none, none, 5.0, 7.0, 0.0, false},
    {"CELL.ambient_temp", cell, "Ambient temperature", "\u00b0C", 0.1, 0.1, none, none, none, none, 8.0, true},
    {"CELL.power", cell, "Cell power", "kW", 0.05, 0.01, none, none, none, none, 4.0, true},
    {"CELL.efficiency", cell, "Energy per part", "Wh/part", 0.0, 0.1, none, none, none, none, 0.0, false},
}};

double ram_travel(const PlantParameters& p, const PlantState& state) {
    const PressParameters& press = p.press;
    constexpr double approach = 0.85;  // the fast approach covers most of the stroke
    const double progress = state.press_elapsed;
    switch (state.press) {
        case PressPhase::closing:
            return press.stroke * approach * quintic(std::min(progress / press.closing_time, 1.0));
        case PressPhase::pressing:
            return press.stroke
                * (approach + (1.0 - approach) * std::min(progress / press.pressing_time, 1.0));
        case PressPhase::dwell: return press.stroke;
        case PressPhase::opening:
            return press.stroke * (1.0 - quintic(std::min(progress / press.opening_time, 1.0)));
        case PressPhase::open_empty:
        case PressPhase::open_done: break;
    }
    return 0.0;
}

}  // namespace

std::span<const EquipmentInfo> equipment_table() { return equipment; }
std::span<const SignalInfo> signal_table() { return signals; }

std::vector<double> true_values(
    const Plant& plant, const PlantState& state, const Flows& f, double time
) {
    const Continuous& y = state.y;
    const auto temperature = [&](MachineId machine) { return y[at(machine, winding)]; };
    const auto vibration = [&](MachineId machine) { return 1e3 * f.vibration[machine].total(); };
    const auto power = [&](MachineId machine) { return 1e-3 * f.electrical[machine].electrical_power; };

    double waiting = 0.0;
    for (const Billet& billet : state.billets) {
        if (billet.place == BilletPlace::infeed) waiting += 1.0;
    }
    const double rate = throughput_per_hour(state, time);

    return {
        f.belt_speed,
        f.electrical[conveyor_motor].current,
        temperature(conveyor_motor),
        vibration(conveyor_motor),
        power(conveyor_motor),
        1e-3 * f.robot_power[0],
        1e-3 * f.robot_power[1],
        y[die_temperature],
        // A stroke that is overdue counts as a long cycle.
        state.last_cycle_start < 0.0
            ? 0.0 : std::max(state.cycle_time, time - state.last_cycle_start),
        1e3 * ram_travel(plant.parameters(), state),
        1e-5 * f.oil_pressure,
        y[oil_temperature],
        f.electrical[hydraulic_motor].current,
        temperature(hydraulic_motor),
        vibration(hydraulic_motor),
        power(hydraulic_motor),
        6e4 * y[coolant_flow],
        1e-3 * f.suction_pressure,
        1e-5 * f.discharge_pressure,
        f.electrical[pump_motor].current,
        temperature(pump_motor),
        vibration(pump_motor),
        power(pump_motor),
        100.0 * f.fan_speed,
        f.cooler_outlet,
        1e-3 * f.fan_power,
        y[tank_temperature],
        rate,
        waiting,
        f.ambient,
        1e-3 * f.total_power,
        0.0,  // filled by Simulation, which averages power over the cycle
    };
}

std::vector<double> read_sensors(
    std::span<const double> values, const PlantState& state,
    double time, std::uint64_t seed, std::uint64_t sample
) {
    std::vector<double> out(values.begin(), values.end());

    for (std::size_t i = 0; i < signals.size(); ++i) {
        out[i] += signals[i].noise * normal(seed, sensor_stream + i, sample);
    }
    for (std::uint32_t k = 0; k < state.fault_count; ++k) {
        const Fault& fault = state.faults[k];
        if (fault.kind == FaultKind::sensor_drift) {
            out[fault.target] += signals[fault.target].drift_span * fault.level(time);
        }
    }
    for (std::size_t i = 0; i < signals.size(); ++i) {
        out[i] = std::round(out[i] / signals[i].resolution) * signals[i].resolution;
        // Only temperatures can be negative; an RMS or a speed reading stops at zero.
        if (signals[i].unit != "\u00b0C") out[i] = std::max(out[i], 0.0);
    }
    for (std::uint32_t k = 0; k < state.fault_count; ++k) {
        const Fault& fault = state.faults[k];
        if (fault.kind != FaultKind::communication_loss || fault.level(time) <= 0.0) continue;
        for (std::size_t i = 0; i < signals.size(); ++i) {
            if (signals[i].equipment == fault.target) out[i] = none;
        }
    }
    return out;
}

// ---------------------------------------------------------------- waveform

std::vector<double> vibration_waveform(
    const VibrationParameters& p, const BearingParameters& bearing,
    const VibrationComponents& level, double speed,
    double sample_rate, std::size_t samples, std::uint64_t seed
) {
    using std::numbers::pi;
    using std::numbers::sqrt2;

    std::vector<double> out(samples, 0.0);
    std::vector<double> bursts(samples, 0.0);

    const double dt = 1.0 / sample_rate;
    const double impacts = outer_race_frequency(bearing, speed);
    const double damping = 0.05 * 2.0 * pi * p.resonance;
    const double phase = 2.0 * pi * uniform(seed, 1, 0);
    const double noise = std::hypot(level.floor, level.cavitation);

    double burst_power = 0.0;
    for (std::size_t i = 0; i < samples; ++i) {
        const double t = static_cast<double>(i) * dt;
        out[i] = sqrt2 * level.unbalance * std::sin(speed * t + phase)
            + noise * normal(seed, 2, i);
        if (impacts > 0.0) {
            // One to two per cent slip between impacts, as rolling elements do.
            const double count = std::floor(t * impacts);
            const double jitter =
                0.01 * normal(seed, 3, static_cast<std::uint64_t>(count));
            const double since = t - (count + std::abs(jitter)) / impacts;
            if (since >= 0.0) {
                bursts[i] = std::exp(-damping * since)
                    * std::sin(2.0 * pi * p.resonance * since);
            }
        }
        burst_power += bursts[i] * bursts[i];
    }
    if (burst_power > 0.0) {
        const double scale =
            level.bearing / std::sqrt(burst_power / static_cast<double>(samples));
        for (std::size_t i = 0; i < samples; ++i) out[i] += scale * bursts[i];
    }
    return out;
}

}  // namespace forge
