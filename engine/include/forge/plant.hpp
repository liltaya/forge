#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>

#include "forge/integrator.hpp"
#include "forge/models/bearing.hpp"
#include "forge/models/hydraulics.hpp"
#include "forge/models/motor.hpp"
#include "forge/models/pump.hpp"
#include "forge/models/robot.hpp"
#include "forge/models/vibration.hpp"

namespace forge {

// ---------------------------------------------------------------- machines

enum MachineId : std::size_t { conveyor_motor, hydraulic_motor, pump_motor, machine_count };

struct MachineInfo {
    std::string_view id;
    std::string_view equipment;
    std::string_view name;
};

std::span<const MachineInfo> machine_table();

struct MachineParameters {
    MotorParameters motor;
    BearingParameters bearing;
    VibrationParameters vibration;
};

struct ConveyorParameters {
    double pulley_radius;        // m
    double gear_ratio;
    double gear_efficiency;
    double belt_mass;            // kg of moving belt
    double friction;             // belt on slider bed
    double bearing_drag;         // N, load-independent
    double pick_position;        // m along the belt
    double place_position;
    double length;
    double spacing;              // m, smallest gap between billet centres
};

struct BilletParameters {
    double mass;                 // kg
    double specific_heat;        // J/(kg K)
    double arrival_temperature;  // C
    double air_conductance;      // W/K on the belt
    double die_conductance;      // W/K while clamped
};

struct PressParameters {
    double closing_time, pressing_time, dwell_time, opening_time;          // s
    double closing_volume, pressing_volume, opening_volume;                // m^3 of oil
    double forming_efficiency;   // share of hydraulic work that shapes the billet
    double stroke;               // m
    double die_capacity;         // J/K
    double die_to_coolant;       // W/K at nominal flow
    double die_to_air;           // W/K
    double maximum_die_temperature;  // C, the press holds above this
};

struct CoolingParameters {
    double coolant_mass;         // kg in the tank
    double specific_heat;        // J/(kg K)
    double nominal_flow;         // m^3/s, reference for the convection terms
    double oil_cooler_share;     // split of the flow between parallel branches
    double die_share;
    double jacket_share;
    double oil_cooler_conductance;   // W/K
    double jacket_conductance;       // W/K, M-301 water jacket
    double air_rate;             // W/K at full fan speed
    double cooler_air_conductance;   // W/K, air side at full fan speed
    double cooler_water_conductance; // W/K, water side at nominal flow
    double still_air;            // equivalent fan speed with the fan stopped
    double fan_power;            // W at full speed
    double tank_to_air;          // W/K
    double fan_low;              // C, fan at minimum below this
    double fan_high;             // C, fan at full speed above this
    double fan_minimum;          // fraction
};

struct PlantParameters {
    std::array<MachineParameters, machine_count> machine;
    ConveyorParameters conveyor;
    BilletParameters billet;
    PressParameters press;
    HydraulicParameters hydraulic;
    PumpParameters pump;
    LoopParameters loop;
    CoolingParameters cooling;
    RobotParameters robot;
    double ambient_temperature;  // C
    double ambient_swing;        // K, standard deviation of slow drift
    double feed_jitter;          // s, standard deviation of billet arrival
    double drive_ramp;           // s from standstill to rated frequency
    double ageing;               // multiplies bearing damage only
};

PlantParameters default_parameters();

// Calls f(name, unit, value, low, high) for every parameter a user may change.
// This table drives validation, serialisation and the settings form. Values that
// only make sense together, such as a motor's data sheet or a pump's curves, are
// not in it.
template <typename Parameters, typename F>
void visit_parameters(Parameters& p, F&& f) {
    f("conveyor.friction", "", p.conveyor.friction, 0.05, 1.0);
    f("conveyor.belt_mass", "kg", p.conveyor.belt_mass, 50.0, 600.0);
    f("conveyor.gear_efficiency", "", p.conveyor.gear_efficiency, 0.6, 0.98);
    f("conveyor.spacing", "m", p.conveyor.spacing, 0.35, 1.2);
    f("conveyor.motor.frame_to_air", "W/K",
      p.machine[conveyor_motor].motor.frame_to_air, 0.5, 20.0);
    f("billet.mass", "kg", p.billet.mass, 0.3, 5.0);
    f("billet.arrival_temperature", "C", p.billet.arrival_temperature, 20.0, 500.0);
    f("press.pressing_volume", "m^3", p.press.pressing_volume, 0.2e-3, 2.4e-3);
    f("press.pressing_time", "s", p.press.pressing_time, 0.4, 5.0);
    f("press.dwell_time", "s", p.press.dwell_time, 0.2, 8.0);
    f("press.forming_efficiency", "", p.press.forming_efficiency, 0.1, 0.9);
    f("press.die_to_coolant", "W/K", p.press.die_to_coolant, 5.0, 300.0);
    f("press.maximum_die_temperature", "C", p.press.maximum_die_temperature, 120.0, 400.0);
    f("hydraulic.displacement", "m^3/rad", p.hydraulic.displacement, 1.0e-6, 5.0e-6);
    f("hydraulic.cut_in_pressure", "Pa", p.hydraulic.cut_in_pressure, 1.45e7, 1.9e7);
    f("hydraulic.cut_out_pressure", "Pa", p.hydraulic.cut_out_pressure, 1.7e7, 2.5e7);
    f("hydraulic.leakage", "m^3/(s Pa)", p.hydraulic.leakage, 0.0, 2.0e-11);
    f("hydraulic.maximum_oil_temperature", "C",
      p.hydraulic.maximum_oil_temperature, 55.0, 100.0);
    f("loop.resistance", "s^2/m^5", p.loop.resistance, 1.0e6, 5.0e7);
    f("loop.suction_resistance", "s^2/m^5", p.loop.suction_resistance, 0.0, 2.0e6);
    f("loop.suction_height", "m", p.loop.suction_height, -5.0, 5.0);
    f("cooling.coolant_mass", "kg", p.cooling.coolant_mass, 50.0, 2000.0);
    f("cooling.cooler_air_conductance", "W/K",
      p.cooling.cooler_air_conductance, 200.0, 10000.0);
    f("cooling.fan_power", "W", p.cooling.fan_power, 100.0, 3000.0);
    f("cooling.fan_low", "C", p.cooling.fan_low, 15.0, 45.0);
    f("cooling.fan_high", "C", p.cooling.fan_high, 25.0, 65.0);
    f("robot.moving_mass", "kg", p.robot.moving_mass, 5.0, 150.0);
    f("ambient.temperature", "C", p.ambient_temperature, 2.0, 45.0);
    f("ambient.swing", "K", p.ambient_swing, 0.0, 5.0);
    f("feed.jitter", "s", p.feed_jitter, 0.0, 3.0);
    f("ageing", "", p.ageing, 0.0, 1.0e6);
}

// Throws std::invalid_argument when a value is out of range or two values
// contradict each other.
void validate(const PlantParameters& p);

// ---------------------------------------------------------------- faults

enum class FaultKind : std::uint32_t {
    motor_cooling_blocked,   // target: machine
    bearing_wear,            // target: machine
    rotor_unbalance,         // target: machine
    cooler_fan_failure,
    suction_blockage,
    sensor_drift,            // target: signal
    conveyor_obstruction,
    hydraulic_leak,
    communication_loss,      // target: equipment
    count
};

enum class FaultTarget : std::uint32_t { none, machine, signal, equipment };

struct FaultInfo {
    std::string_view id;
    std::string_view name;
    FaultTarget target;
    std::string_view mechanism;  // what changes in the model at full severity
};

std::span<const FaultInfo> fault_table();  // in FaultKind order

struct Fault {
    FaultKind kind = FaultKind::motor_cooling_blocked;
    std::uint32_t target = 0;
    double severity = 0.0;   // 0 to 1
    double start = 0.0;      // s
    double ramp = 0.0;       // s to reach full severity

    double level(double time) const;
    bool operator==(const Fault&) const = default;
};

inline constexpr std::size_t max_faults = 16;

// What the active faults do to the physics. Faults never write to an output.
struct FaultEffects {
    std::array<double, machine_count> air_cooling{1.0, 1.0, 1.0};
    std::array<double, machine_count> unbalance{1.0, 1.0, 1.0};
    std::array<double, machine_count> wear_rate{};   // damage per second
    double obstruction_force = 0.0;                  // N
    double fan = 1.0;
    double suction_resistance = 1.0;
    double leakage = 1.0;
};

// ---------------------------------------------------------------- state

// Continuous state. The first five entries repeat for each machine.
enum MachineState : std::size_t { speed, winding, frame, damage, motor_energy, machine_states };

constexpr std::size_t at(MachineId machine, MachineState state) {
    return static_cast<std::size_t>(machine) * static_cast<std::size_t>(machine_states) + state;
}

enum StateIndex : std::size_t {
    coolant_flow =
        static_cast<std::size_t>(machine_count) * static_cast<std::size_t>(machine_states),
    oil_volume,
    oil_temperature,
    die_temperature,
    tank_temperature,
    fan_energy,
    robot_energy,
    billet_heat,
    forming_work,
    rejected_heat,
    state_count
};

using Continuous = Vector<state_count>;

enum class BilletPlace : std::uint32_t {
    none, infeed, robot_1, press, robot_2, outfeed
};

struct Billet {
    std::uint64_t number = 0;
    BilletPlace place = BilletPlace::none;
    double position = 0.0;      // m along the belt
    double temperature = 0.0;   // C
    bool forged = false;

    bool operator==(const Billet&) const = default;
};

inline constexpr std::size_t max_billets = 32;

enum class PressPhase : std::uint32_t { open_empty, closing, pressing, dwell, opening, open_done };

// Both robots run the same cycle between different points: home, source, staging
// and target. They pause in `waiting` for a billet and in `holding` for a free slot.
enum class RobotPhase : std::uint32_t {
    waiting, reaching, gripping, withdrawing, carrying,
    holding, inserting, releasing, clearing, returning, count
};

struct Motion {
    Point from;
    Point to;
    double duration = 0.0;  // s, zero while pausing
};

Motion robot_motion(std::size_t robot, RobotPhase phase);

struct Robot {
    RobotPhase phase = RobotPhase::waiting;
    double elapsed = 0.0;       // s in this phase

    bool operator==(const Robot&) const = default;
};

struct Controls {
    double conveyor_speed = 1.0;   // fraction of rated frequency
    double pump_speed = 1.0;
    double feed_interval = 10.0;   // s
    bool hydraulic_enabled = true;

    bool operator==(const Controls&) const = default;
};

inline constexpr std::size_t completion_window = 9;

// Everything that changes during a run. Trivially copyable, so a snapshot is a
// plain copy.
struct PlantState {
    std::uint64_t steps = 0;
    Continuous y{};
    std::array<double, machine_count> drive_speed{};   // rad/s, synchronous
    std::array<bool, machine_count> tripped{};
    bool pump_loaded = false;
    bool press_hold = false;

    std::array<Billet, max_billets> billets{};
    std::uint64_t billets_fed = 0;
    std::uint64_t billets_done = 0;
    std::uint64_t feeds_blocked = 0;
    double next_feed = 0.0;
    std::array<double, completion_window> completions{};  // s, ring buffer
    double last_cycle_start = -1.0;
    double cycle_time = 0.0;

    PressPhase press = PressPhase::open_empty;
    double press_elapsed = 0.0;
    std::array<Robot, 2> robots{};

    Controls controls{};
    std::array<Fault, max_faults> faults{};
    std::uint32_t fault_count = 0;

    bool operator==(const PlantState&) const = default;
};

// ---------------------------------------------------------------- evaluation

// Algebraic quantities at one instant, all SI except temperatures in C.
struct Flows {
    std::array<MotorElectrical, machine_count> electrical{};
    std::array<double, machine_count> load_torque{};
    std::array<double, machine_count> motor_loss{};    // W, copper, iron and friction
    std::array<VibrationComponents, machine_count> vibration{};
    double belt_speed = 0.0;
    double belt_force = 0.0;
    double head = 0.0;
    double npsh_margin = 0.0;
    double cavitation = 0.0;
    double suction_pressure = 0.0;     // Pa absolute
    double discharge_pressure = 0.0;   // Pa gauge
    double oil_pressure = 0.0;         // Pa absolute
    double leakage = 0.0;              // m^3/s
    double fan_speed = 0.0;            // fraction
    double fan_power = 0.0;
    double cooler_heat = 0.0;          // W to air
    double cooler_outlet = 0.0;        // C
    double oil_cooler_heat = 0.0;      // W into the coolant
    double die_heat = 0.0;
    double jacket_heat = 0.0;
    double pump_heat = 0.0;
    std::array<double, 2> robot_power{};
    double ambient = 0.0;
    double total_power = 0.0;          // W electrical
};

class Plant {
public:
    explicit Plant(const PlantParameters& parameters);

    const PlantParameters& parameters() const { return p_; }

    PlantState initial_state(std::uint64_t seed) const;

    // Advances one step: drives, then the continuous states, then the line, press and
    // robots.
    void step(PlantState& state, double dt, Method method, std::uint64_t seed) const;

    Flows flows(const PlantState& state, double time, std::uint64_t seed) const;

    // Mechanical, thermal, fluid and gas energy above the zero-Celsius rest state.
    double stored_energy(const PlantState& state) const;

    // Energy in minus energy out since the start, and the total that went in.
    struct Balance { double net = 0.0; double input = 0.0; };
    Balance energy_balance(const PlantState& state) const;

    Point gripper(const PlantState& state, std::size_t robot) const;

private:
    struct Inputs {
        double ambient = 0.0;
        double belt_load = 0.0;           // kg of billets
        double press_demand = 0.0;        // m^3/s
        double billet_temperature = 0.0;
        bool billet_in_die = false;
        std::array<double, 2> robot_power{};
        FaultEffects effects;
    };

    Inputs inputs(const PlantState& state, double time, std::uint64_t seed) const;
    Continuous derivative(
        const Continuous& y, const PlantState& state, const Inputs& in, Flows* flows
    ) const;

    void update_drives(PlantState& state, double dt) const;
    void update_line(PlantState& state, double dt, double belt_travel, std::uint64_t seed) const;
    void update_robots(PlantState& state, double dt) const;
    void update_press(PlantState& state, double dt) const;

    PlantParameters p_;
};

FaultEffects fault_effects(const PlantState& state, double time);

double throughput_per_hour(const PlantState& state, double time);

// Billets standing on the infeed, at the pick stop or behind another billet.
std::size_t billets_waiting(const PlantState& state, const ConveyorParameters& belt);

}  // namespace forge
