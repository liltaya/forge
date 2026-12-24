#include "forge/plant.hpp"

#include <algorithm>
#include <cmath>

#include "forge/models/heat_exchanger.hpp"
#include "forge/random.hpp"

namespace forge {
namespace {

enum NoiseStream : std::uint64_t { ambient_stream = 1, feed_stream = 2 };

constexpr std::array<double, static_cast<std::size_t>(RobotPhase::count)> phase_time{
    0.0, 0.8, 0.4, 0.8, 1.2, 0.0, 0.9, 0.4, 0.8, 1.2
};

struct Route { Point home, source, staging, target; };

// Tool points in cell coordinates: x along the belt, y up, z towards the operator.
constexpr std::array<Route, 2> routes{{
    {{4.2, 1.50, 0.0}, {4.2, 0.98, 0.0}, {5.2, 1.60, -1.3}, {5.8, 1.12, -2.6}},
    {{6.4, 1.60, -1.3}, {5.8, 1.12, -2.6}, {7.4, 1.50, 0.0}, {7.4, 0.98, 0.0}},
}};

Billet* find(PlantState& state, BilletPlace place) {
    for (Billet& billet : state.billets) {
        if (billet.place == place) return &billet;
    }
    return nullptr;
}

// Billet furthest along one belt section among those fed later than number `after`.
template <typename State>
auto* leading(State& state, BilletPlace place, std::uint64_t after) {
    decltype(&state.billets[0]) best = nullptr;
    for (auto& billet : state.billets) {
        if (billet.place != place || billet.number <= after) continue;
        if (!best || billet.number < best->number) best = &billet;
    }
    return best;
}

// The loading robot is in the die area while it places a billet.
bool robot_1_in_die(const Robot& r) {
    return r.phase == RobotPhase::inserting || r.phase == RobotPhase::releasing
        || r.phase == RobotPhase::clearing;
}

RobotPhase next(RobotPhase phase) {
    const auto count = static_cast<std::uint32_t>(RobotPhase::count);
    return static_cast<RobotPhase>((static_cast<std::uint32_t>(phase) + 1) % count);
}

}  // namespace

Motion robot_motion(std::size_t robot, RobotPhase phase) {
    const Route& r = routes[robot];
    const double duration = phase_time[static_cast<std::size_t>(phase)];
    switch (phase) {
        case RobotPhase::reaching: return {r.home, r.source, duration};
        case RobotPhase::gripping: return {r.source, r.source, duration};
        case RobotPhase::withdrawing: return {r.source, r.home, duration};
        case RobotPhase::carrying: return {r.home, r.staging, duration};
        case RobotPhase::holding: return {r.staging, r.staging, duration};
        case RobotPhase::inserting: return {r.staging, r.target, duration};
        case RobotPhase::releasing: return {r.target, r.target, duration};
        case RobotPhase::clearing: return {r.target, r.staging, duration};
        case RobotPhase::returning: return {r.staging, r.home, duration};
        case RobotPhase::waiting:
        case RobotPhase::count: break;
    }
    return {r.home, r.home, duration};
}

// ---------------------------------------------------------------- tables

std::span<const MachineInfo> machine_table() {
    static constexpr std::array<MachineInfo, machine_count> table{{
        {"M-101", "CV-101", "Conveyor drive motor"},
        {"M-301", "HPU-301", "Hydraulic pump motor"},
        {"M-401", "P-401", "Coolant pump motor"},
    }};
    return table;
}

std::span<const FaultInfo> fault_table() {
    using enum FaultTarget;
    static constexpr std::array<FaultInfo, static_cast<std::size_t>(FaultKind::count)> table{{
        {"motor_cooling_blocked", "Motor cooling blocked", machine,
         "Frame-to-air and jacket conductance fall by 90 %"},
        {"bearing_wear", "Bearing wear", machine,
         "Bearing damage rises by the severity over the ramp time"},
        {"rotor_unbalance", "Rotor unbalance", machine,
         "Residual unbalance grows to 25 times its healthy value"},
        {"cooler_fan_failure", "Cooler fan failure", none,
         "The fan stops, leaving natural convection"},
        {"suction_blockage", "Pump suction blockage", none,
         "Suction resistance grows 25-fold, so NPSH falls and the pump cavitates"},
        {"sensor_drift", "Sensor drift", signal,
         "The reading moves away from the true value"},
        {"conveyor_obstruction", "Conveyor obstruction", none,
         "3000 N of extra drag on the belt"},
        {"hydraulic_leak", "Internal hydraulic leak", none,
         "Leakage grows 8-fold, so the pump runs loaded for longer"},
        {"communication_loss", "Communication loss", equipment,
         "No readings arrive from the equipment"},
    }};
    return table;
}

// ---------------------------------------------------------------- faults

double Fault::level(double time) const {
    if (time < start) return 0.0;
    if (ramp <= 0.0) return severity;
    return severity * std::min((time - start) / ramp, 1.0);
}

FaultEffects fault_effects(const PlantState& state, double time) {
    FaultEffects out;
    for (std::uint32_t i = 0; i < state.fault_count; ++i) {
        const Fault& fault = state.faults[i];
        const double level = fault.level(time);
        switch (fault.kind) {
            case FaultKind::motor_cooling_blocked:
                out.air_cooling[fault.target] *= 1.0 - 0.9 * level;
                break;
            case FaultKind::bearing_wear: {
                const double duration = std::max(fault.ramp, 1.0);
                if (time >= fault.start && time < fault.start + duration) {
                    out.wear_rate[fault.target] += fault.severity / duration;
                }
                break;
            }
            case FaultKind::rotor_unbalance:
                out.unbalance[fault.target] += 24.0 * level;
                break;
            case FaultKind::cooler_fan_failure: out.fan *= 1.0 - level; break;
            case FaultKind::suction_blockage: out.suction_resistance += 24.0 * level; break;
            case FaultKind::conveyor_obstruction: out.obstruction_force += 3000.0 * level; break;
            case FaultKind::hydraulic_leak: out.leakage += 7.0 * level; break;
            // These two act on the measurement, in sensors.cpp.
            case FaultKind::sensor_drift:
            case FaultKind::communication_loss:
            case FaultKind::count: break;
        }
    }
    return out;
}

// ---------------------------------------------------------------- plant

Plant::Plant(const PlantParameters& parameters) : p_(parameters) { validate(p_); }

PlantState Plant::initial_state(std::uint64_t seed) const {
    PlantState state;
    const double ambient = p_.ambient_temperature
        + p_.ambient_swing * smooth_noise(seed, ambient_stream, 0.0, 300.0);
    for (std::size_t m = 0; m < machine_count; ++m) {
        const auto machine = static_cast<MachineId>(m);
        state.y[at(machine, winding)] = ambient;
        state.y[at(machine, frame)] = ambient;
    }
    state.y[oil_volume] = oil_volume_at(p_.hydraulic, p_.hydraulic.cut_in_pressure);
    state.y[oil_temperature] = ambient;
    state.y[die_temperature] = ambient;
    state.y[tank_temperature] = ambient;
    state.next_feed = 6.0;  // after the drives have run up
    return state;
}

Plant::Inputs Plant::inputs(const PlantState& state, double time, std::uint64_t seed) const {
    Inputs in;
    in.effects = fault_effects(state, time);
    in.ambient = p_.ambient_temperature
        + p_.ambient_swing * smooth_noise(seed, ambient_stream, time, 300.0);

    for (const Billet& billet : state.billets) {
        if (billet.place == BilletPlace::infeed || billet.place == BilletPlace::outfeed) {
            in.belt_load += p_.billet.mass;
        }
        if (billet.place == BilletPlace::press) in.billet_temperature = billet.temperature;
    }

    const PressParameters& press = p_.press;
    switch (state.press) {
        case PressPhase::closing:
            in.press_demand = press.closing_volume / press.closing_time;
            break;
        case PressPhase::pressing:
            in.press_demand = press.pressing_volume / press.pressing_time;
            in.billet_in_die = true;
            break;
        case PressPhase::dwell: in.billet_in_die = true; break;
        case PressPhase::opening:
            in.press_demand = press.opening_volume / press.opening_time;
            break;
        case PressPhase::open_empty:
        case PressPhase::open_done: break;
    }

    for (std::size_t r = 0; r < state.robots.size(); ++r) {
        const Motion motion = robot_motion(r, state.robots[r].phase);
        const double s = motion.duration > 0.0
            ? std::min(state.robots[r].elapsed / motion.duration, 1.0) : 0.0;
        in.robot_power[r] = robot_power(p_.robot, motion.from, motion.to, motion.duration, s);
    }
    return in;
}

Continuous Plant::derivative(
    const Continuous& y, const PlantState& state, const Inputs& in, Flows* flows
) const {
    Continuous d{};
    Flows local;
    Flows& f = flows ? *flows : local;
    f.ambient = in.ambient;

    // Loads on the three shafts.
    const double conveyor_speed = y[at(conveyor_motor, speed)];
    const double hydraulic_speed = y[at(hydraulic_motor, speed)];
    const double pump_speed = y[at(pump_motor, speed)];

    const ConveyorParameters& belt = p_.conveyor;
    constexpr double smoothing_speed = 0.02;  // m/s, see friction_torque
    f.belt_speed = conveyor_speed * belt.pulley_radius / belt.gear_ratio;
    f.belt_force = (belt.friction * (belt.belt_mass + in.belt_load) * 9.81
                    + belt.bearing_drag + in.effects.obstruction_force)
        * std::tanh(f.belt_speed / smoothing_speed);
    f.load_torque[conveyor_motor] =
        f.belt_force * belt.pulley_radius / (belt.gear_ratio * belt.gear_efficiency);

    const HydraulicParameters& oil = p_.hydraulic;
    f.oil_pressure = accumulator_pressure(oil, y[oil_volume]);
    const double pump_pressure = state.pump_loaded ? f.oil_pressure : oil.idle_pressure;
    f.load_torque[hydraulic_motor] =
        oil.displacement * pump_pressure / oil.mechanical_efficiency
        * std::tanh(hydraulic_speed / 4.0);

    const double q = y[coolant_flow];
    f.load_torque[pump_motor] = pump_shaft_torque(p_.pump, pump_speed, q);

    // Motors: torque balance, two-node thermal network, bearing damage.
    double motor_power = 0.0;
    const CoolingParameters& cooling = p_.cooling;
    const double relative_flow = std::max(q, 0.0) / cooling.nominal_flow;
    const double coolant_rate = p_.pump.density * std::max(q, 0.0) * cooling.specific_heat;
    const double rate_floor =
        0.05 * p_.pump.density * cooling.nominal_flow * cooling.specific_heat;

    // Coolant loop hydraulics.
    const double suction = p_.loop.suction_resistance * in.effects.suction_resistance;
    const double available = npsh_available(p_.pump, p_.loop, suction, q, y[tank_temperature]);
    const double required = npsh_required(p_.pump, pump_speed, q);
    f.npsh_margin = available - required;
    f.cavitation = cavitation_intensity(f.npsh_margin);
    f.head = pump_head(p_.pump, pump_speed, q) * surviving_head(p_.pump, available, required);
    const double weight = p_.pump.density * p_.pump.gravity;
    const double inlet_loss = suction_loss(
        suction, q, suction_reserve(p_.pump, p_.loop, y[tank_temperature])
    );
    const double head_loss = p_.loop.resistance * q * std::abs(q) + inlet_loss;
    d[coolant_flow] = weight * (f.head - head_loss) / p_.loop.fluid_inertia;

    f.suction_pressure = p_.loop.atmospheric_pressure
        + weight * (p_.loop.suction_height - inlet_loss);
    f.discharge_pressure =
        f.suction_pressure - p_.loop.atmospheric_pressure + weight * f.head;

    // Shaft power that does not become useful head heats the coolant, and so does
    // the pipe friction.
    f.pump_heat = f.load_torque[pump_motor] * pump_speed
        - weight * q * f.head + weight * q * head_loss;

    // Coolant leaves the pump and splits between three parallel branches.
    const double supply = y[tank_temperature] + f.pump_heat / std::max(coolant_rate, rate_floor);
    const double convection = flow_conductance(1.0, relative_flow, 0.8);

    const double oil_cooler = in_series(
        2.0 * cooling.oil_cooler_conductance, 2.0 * cooling.oil_cooler_conductance * convection
    );
    // The return flow of the hydraulic pump carries the oil through its cooler.
    const double circulation =
        std::clamp(hydraulic_speed / p_.machine[hydraulic_motor].motor.rated_speed, 0.0, 1.0);
    f.oil_cooler_heat = exchanger_heat(
        oil_cooler, oil.oil_rate * circulation, cooling.oil_cooler_share * coolant_rate,
        y[oil_temperature], supply
    );
    f.die_heat = body_heat(
        p_.press.die_to_coolant * convection, cooling.die_share * coolant_rate,
        y[die_temperature], supply
    );
    f.jacket_heat = body_heat(
        cooling.jacket_conductance * convection * in.effects.air_cooling[hydraulic_motor],
        cooling.jacket_share * coolant_rate, y[at(hydraulic_motor, frame)], supply
    );

    // Dry cooler with a proportional fan.
    f.fan_speed = in.effects.fan * std::clamp(
        (y[tank_temperature] - cooling.fan_low) / (cooling.fan_high - cooling.fan_low),
        cooling.fan_minimum, 1.0
    );
    f.fan_power = cooling.fan_power * f.fan_speed * f.fan_speed * f.fan_speed;
    const double air = std::max(f.fan_speed, cooling.still_air);
    const double cooler = in_series(
        flow_conductance(cooling.cooler_air_conductance, air, 0.6),
        cooling.cooler_water_conductance * convection
    );
    const double collected = f.pump_heat + f.oil_cooler_heat + f.die_heat + f.jacket_heat;
    const double hot = y[tank_temperature] + collected / std::max(coolant_rate, rate_floor);
    f.cooler_heat = exchanger_heat(
        cooler, coolant_rate, cooling.air_rate * air, hot, in.ambient
    );
    f.cooler_outlet = hot - f.cooler_heat / std::max(coolant_rate, rate_floor);

    const double tank_loss = cooling.tank_to_air * (y[tank_temperature] - in.ambient);
    d[tank_temperature] = (collected - f.cooler_heat - tank_loss)
        / (cooling.coolant_mass * cooling.specific_heat);

    double rejected = f.cooler_heat + tank_loss + f.fan_power
        + f.load_torque[conveyor_motor] * conveyor_speed;

    for (std::size_t m = 0; m < machine_count; ++m) {
        const auto machine = static_cast<MachineId>(m);
        const MachineParameters& parameters = p_.machine[m];
        const MotorParameters& motor = parameters.motor;
        const double w = y[at(machine, speed)];
        const double t_winding = y[at(machine, winding)];
        const double t_frame = y[at(machine, frame)];
        const double worn = y[at(machine, damage)];

        const MotorElectrical electrical = motor_electrical(
            motor, state.drive_speed[m], w, t_winding, state.drive_speed[m] > 0.0
        );
        const double friction = friction_torque(motor, w, bearing_friction_factor(worn));
        const double to_frame = motor.winding_to_frame * (t_winding - t_frame);
        const double to_air = frame_conductance(motor, w) * in.effects.air_cooling[m]
            * (t_frame - in.ambient);
        const double to_coolant = machine == hydraulic_motor ? f.jacket_heat : 0.0;

        d[at(machine, speed)] =
            (electrical.torque - friction - f.load_torque[m]) / motor.inertia;
        d[at(machine, winding)] =
            (electrical.winding_loss - to_frame) / motor.winding_capacity;
        d[at(machine, frame)] =
            (electrical.iron_loss + friction * w + to_frame - to_air - to_coolant)
            / motor.frame_capacity;

        const double unbalance_force =
            parameters.vibration.unbalance * in.effects.unbalance[m] * w * w;
        d[at(machine, damage)] = worn >= 1.0 ? 0.0
            : p_.ageing * damage_rate(parameters.bearing, w, t_frame, unbalance_force, worn)
                + in.effects.wear_rate[m];
        d[at(machine, motor_energy)] = electrical.electrical_power;

        rejected += to_air;
        motor_power += electrical.electrical_power;
        f.electrical[m] = electrical;
        f.motor_loss[m] = electrical.winding_loss + electrical.iron_loss + friction * w;
        f.vibration[m] = vibration_components(
            parameters.vibration, w, motor.rated_speed, in.effects.unbalance[m],
            std::clamp(worn, 0.0, 1.0), machine == pump_motor ? f.cavitation : 0.0
        );
    }

    // Hydraulic oil: volume and heat.
    f.leakage = leakage_flow(
        oil, f.oil_pressure, y[oil_temperature], y[oil_volume], in.effects.leakage
    );
    const double delivered = state.pump_loaded
        ? oil.volumetric_efficiency * oil.displacement * std::max(hydraulic_speed, 0.0) : 0.0;
    const double demand = in.press_demand * outlet_opening(y[oil_volume]);
    d[oil_volume] = delivered - demand - f.leakage;

    // Only the pressing phase works on the billet. Closing and opening move the ram
    // through air, and their energy ends as heat in the oil.
    const double forming = state.press == PressPhase::pressing
        ? p_.press.forming_efficiency * demand * f.oil_pressure : 0.0;
    const double oil_loss = oil.oil_to_air * (y[oil_temperature] - in.ambient);
    d[oil_temperature] = (f.load_torque[hydraulic_motor] * hydraulic_speed
                          - f.oil_pressure * (delivered - f.leakage - demand)
                          - forming - f.oil_cooler_heat - oil_loss)
        / oil.oil_capacity;

    // Die.
    const double from_billet = in.billet_in_die
        ? p_.billet.die_conductance * (in.billet_temperature - y[die_temperature]) : 0.0;
    const double die_loss = p_.press.die_to_air * (y[die_temperature] - in.ambient);
    d[die_temperature] = (from_billet - f.die_heat - die_loss) / p_.press.die_capacity;

    const double robots = in.robot_power[0] + in.robot_power[1];
    f.robot_power = in.robot_power;
    rejected += oil_loss + die_loss + robots;

    d[fan_energy] = f.fan_power;
    d[robot_energy] = robots;
    d[billet_heat] = from_billet;
    d[forming_work] = forming;
    d[rejected_heat] = rejected;

    f.total_power = motor_power + f.fan_power + robots;
    return d;
}

Flows Plant::flows(const PlantState& state, double time, std::uint64_t seed) const {
    Flows out;
    derivative(state.y, state, inputs(state, time, seed), &out);
    return out;
}

void Plant::step(PlantState& state, double dt, Method method, std::uint64_t seed) const {
    const double time = static_cast<double>(state.steps) * dt;

    update_drives(state, dt);
    const Inputs in = inputs(state, time, seed);
    const Continuous before = state.y;
    state.y = integrate_step(method, before, dt, [&](const Continuous& y) {
        return derivative(y, state, in, nullptr);
    });

    // The billet gives up exactly the heat the die received and keeps the forming
    // work, which turns into heat inside the metal.
    const double heat = state.y[billet_heat] - before[billet_heat]
        - (state.y[forming_work] - before[forming_work]);
    const double heat_capacity = p_.billet.mass * p_.billet.specific_heat;
    const double decay = std::exp(-p_.billet.air_conductance * dt / heat_capacity);
    for (Billet& billet : state.billets) {
        if (billet.place == BilletPlace::none) continue;
        if (billet.place == BilletPlace::press && in.billet_in_die) {
            billet.temperature -= heat / heat_capacity;
        } else {
            billet.temperature = in.ambient + (billet.temperature - in.ambient) * decay;
        }
    }

    const double travel = p_.conveyor.pulley_radius / p_.conveyor.gear_ratio * dt
        * 0.5 * (before[at(conveyor_motor, speed)] + state.y[at(conveyor_motor, speed)]);
    update_line(state, dt, travel, seed);
    update_press(state, dt);
    update_robots(state, dt);
    ++state.steps;
}

// ---------------------------------------------------------------- discrete logic

void Plant::update_drives(PlantState& state, double dt) const {
    const std::array<double, machine_count> command{
        state.controls.conveyor_speed,
        state.controls.hydraulic_enabled ? 1.0 : 0.0,
        state.controls.pump_speed,
    };
    for (std::size_t m = 0; m < machine_count; ++m) {
        const MotorParameters& motor = p_.machine[m].motor;
        if (state.y[at(static_cast<MachineId>(m), winding)] >= motor.trip_temperature) {
            state.tripped[m] = true;
        }
        if (state.tripped[m]) {
            state.drive_speed[m] = 0.0;
            continue;
        }
        const double target = command[m] * motor.synchronous_speed;
        const double change = motor.synchronous_speed / p_.drive_ramp * dt;
        state.drive_speed[m] +=
            std::clamp(target - state.drive_speed[m], -change, change);
    }

    const HydraulicParameters& oil = p_.hydraulic;
    const double pressure = accumulator_pressure(oil, state.y[oil_volume]);
    if (pressure <= oil.cut_in_pressure) state.pump_loaded = true;
    if (pressure >= oil.cut_out_pressure) state.pump_loaded = false;
}

void Plant::update_line(
    PlantState& state, double dt, double travel, std::uint64_t seed
) const {
    const ConveyorParameters& belt = p_.conveyor;
    const double time = static_cast<double>(state.steps + 1) * dt;

    // Billets queue behind the pick stop and behind each other.
    double limit = belt.pick_position;
    double last = belt.length;
    std::uint64_t number = 0;
    while (Billet* billet = leading(state, BilletPlace::infeed, number)) {
        billet->position = std::min(billet->position + travel, std::max(limit, billet->position));
        limit = billet->position - belt.spacing;
        last = billet->position;
        number = billet->number;
    }

    for (Billet& billet : state.billets) {
        if (billet.place != BilletPlace::outfeed) continue;
        billet.position += travel;
        if (billet.position >= belt.length) {
            billet = Billet{};
            state.completions[state.billets_done % completion_window] = time;
            ++state.billets_done;
        }
    }

    if (time < state.next_feed) return;

    // A billet that finds no room is refused. The next one arrives an interval later.
    const double jitter =
        p_.feed_jitter * normal(seed, feed_stream, state.billets_fed + state.feeds_blocked + 1);
    state.next_feed +=
        std::max(state.controls.feed_interval + jitter, 0.2 * state.controls.feed_interval);

    Billet* slot = find(state, BilletPlace::none);
    const bool moving = travel > 0.02 * dt;
    if (slot && moving && last >= belt.spacing) {
        ++state.billets_fed;
        *slot = Billet{
            .number = state.billets_fed, .place = BilletPlace::infeed, .position = 0.0,
            .temperature = p_.billet.arrival_temperature, .forged = false,
        };
    } else {
        ++state.feeds_blocked;
    }
}

void Plant::update_press(PlantState& state, double dt) const {
    const PressParameters& press = p_.press;
    const HydraulicParameters& oil = p_.hydraulic;

    const double die = state.y[die_temperature];
    const double oil_temp = state.y[oil_temperature];
    if (die > press.maximum_die_temperature || oil_temp > oil.maximum_oil_temperature) {
        state.press_hold = true;
    } else if (die < press.maximum_die_temperature - 8.0
               && oil_temp < oil.maximum_oil_temperature - 4.0) {
        state.press_hold = false;
    }

    const auto enter = [&](PressPhase phase) {
        state.press = phase;
        state.press_elapsed = 0.0;
    };

    state.press_elapsed += dt;
    switch (state.press) {
        case PressPhase::open_empty: {
            const bool ready = find(state, BilletPlace::press) != nullptr
                && !robot_1_in_die(state.robots[0]) && !state.press_hold
                && accumulator_pressure(oil, state.y[oil_volume]) >= oil.minimum_press_pressure;
            if (!ready) break;
            const double time = static_cast<double>(state.steps + 1) * dt;
            if (state.last_cycle_start >= 0.0) state.cycle_time = time - state.last_cycle_start;
            state.last_cycle_start = time;
            enter(PressPhase::closing);
            break;
        }
        case PressPhase::closing:
            if (state.press_elapsed >= press.closing_time) enter(PressPhase::pressing);
            break;
        case PressPhase::pressing:
            if (state.press_elapsed >= press.pressing_time) {
                if (Billet* billet = find(state, BilletPlace::press)) billet->forged = true;
                enter(PressPhase::dwell);
            }
            break;
        case PressPhase::dwell:
            if (state.press_elapsed >= press.dwell_time) enter(PressPhase::opening);
            break;
        case PressPhase::opening:
            if (state.press_elapsed >= press.opening_time) enter(PressPhase::open_done);
            break;
        case PressPhase::open_done: break;  // robot 2 empties it
    }
}

void Plant::update_robots(PlantState& state, double dt) const {
    const ConveyorParameters& belt = p_.conveyor;

    for (std::size_t r = 0; r < state.robots.size(); ++r) {
        Robot& robot = state.robots[r];
        robot.elapsed += dt;

        bool advance_phase = robot.elapsed >= phase_time[static_cast<std::size_t>(robot.phase)];

        if (robot.phase == RobotPhase::waiting) {
            if (r == 0) {
                const Billet* billet = leading(state, BilletPlace::infeed, 0);
                advance_phase = billet && billet->position >= belt.pick_position - 1e-6;
            } else {
                advance_phase = state.press == PressPhase::open_done;
            }
        } else if (robot.phase == RobotPhase::holding) {
            if (r == 0) {
                // The press reports empty only once robot 2 has withdrawn.
                advance_phase = state.press == PressPhase::open_empty
                    && !find(state, BilletPlace::press);
            } else {
                advance_phase = std::none_of(
                    state.billets.begin(), state.billets.end(), [&](const Billet& billet) {
                        return billet.place == BilletPlace::outfeed
                            && billet.position < belt.place_position + belt.spacing;
                    }
                );
            }
        }
        if (!advance_phase) continue;

        // Hand the billet over when the gripper closes or opens.
        if (robot.phase == RobotPhase::gripping) {
            Billet* billet = r == 0 ? leading(state, BilletPlace::infeed, 0)
                                    : find(state, BilletPlace::press);
            if (billet) billet->place = r == 0 ? BilletPlace::robot_1 : BilletPlace::robot_2;
        } else if (robot.phase == RobotPhase::releasing) {
            Billet* billet =
                find(state, r == 0 ? BilletPlace::robot_1 : BilletPlace::robot_2);
            if (billet) {
                billet->place = r == 0 ? BilletPlace::press : BilletPlace::outfeed;
                if (r == 1) billet->position = belt.place_position;
            }
        } else if (robot.phase == RobotPhase::withdrawing && r == 1) {
            state.press = PressPhase::open_empty;
            state.press_elapsed = 0.0;
        }

        robot.phase = next(robot.phase);
        robot.elapsed = 0.0;
    }
}

// ---------------------------------------------------------------- reporting

double Plant::stored_energy(const PlantState& state) const {
    const Continuous& y = state.y;
    double energy = 0.0;
    for (std::size_t m = 0; m < machine_count; ++m) {
        const auto machine = static_cast<MachineId>(m);
        const MotorParameters& motor = p_.machine[m].motor;
        const double w = y[at(machine, speed)];
        energy += 0.5 * motor.inertia * w * w
            + motor.winding_capacity * y[at(machine, winding)]
            + motor.frame_capacity * y[at(machine, frame)];
    }
    return energy
        + 0.5 * p_.loop.fluid_inertia * y[coolant_flow] * y[coolant_flow]
        + accumulator_energy(p_.hydraulic, y[oil_volume])
        + p_.hydraulic.oil_capacity * y[oil_temperature]
        + p_.press.die_capacity * y[die_temperature]
        + p_.cooling.coolant_mass * p_.cooling.specific_heat * y[tank_temperature];
}

Plant::Balance Plant::energy_balance(const PlantState& state) const {
    const Continuous& y = state.y;
    double input = y[fan_energy] + y[robot_energy] + y[billet_heat];
    for (std::size_t m = 0; m < machine_count; ++m) {
        input += y[at(static_cast<MachineId>(m), motor_energy)];
    }
    return {input - y[forming_work] - y[rejected_heat], input};
}

Point Plant::gripper(const PlantState& state, std::size_t robot) const {
    const Robot& r = state.robots[robot];
    const Motion motion = robot_motion(robot, r.phase);
    const double s = motion.duration > 0.0 ? std::min(r.elapsed / motion.duration, 1.0) : 0.0;
    return along(motion.from, motion.to, s);
}

double throughput_per_hour(const PlantState& state, double time) {
    const std::uint64_t done = state.billets_done;
    if (done < 2) return 0.0;
    const std::uint64_t n = std::min<std::uint64_t>(done, completion_window);
    const double latest = state.completions[(done - 1) % completion_window];
    const double oldest = state.completions[(done - n) % completion_window];
    const auto gaps = static_cast<double>(n - 1);
    // The second term lets the rate fall once the line has stopped.
    const double span =
        std::max(latest - oldest, (time - oldest) * gaps / static_cast<double>(n));
    return 3600.0 * gaps / span;
}

std::size_t billets_waiting(const PlantState& state, const ConveyorParameters& belt) {
    std::size_t waiting = 0;
    double stop = belt.pick_position;
    std::uint64_t number = 0;
    while (const Billet* billet = leading(state, BilletPlace::infeed, number)) {
        if (billet->position < stop - 1e-6) break;
        ++waiting;
        stop = billet->position - belt.spacing;
        number = billet->number;
    }
    return waiting;
}

}  // namespace forge
