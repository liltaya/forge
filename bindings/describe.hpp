#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <numbers>
#include <stdexcept>
#include <string>

#include "forge/simulation.hpp"

// Engine tables and state as nested objects, shared by the Python and the JavaScript
// module. `Make` supplies the object and list types of the target language:
//   Make::Object  with set(name, value)
//   Make::List    with add(value)
//   Make::null()  the language's "no value"
namespace forge::bindings {

template <typename Table>
std::uint32_t index_of(const Table& table, const std::string& id, const char* what) {
    const auto it = std::find_if(
        table.begin(), table.end(), [&](const auto& row) { return row.id == id; }
    );
    if (it == table.end()) throw std::invalid_argument(std::string("unknown ") + what + ": " + id);
    return static_cast<std::uint32_t>(it - table.begin());
}

inline MachineId machine_from(const std::string& id) {
    return static_cast<MachineId>(index_of(machine_table(), id, "motor"));
}

struct FaultKey {
    FaultKind kind;
    std::uint32_t target;
};

inline FaultKey fault_from(const std::string& kind, const std::string& target) {
    const std::uint32_t k = index_of(fault_table(), kind, "fault");
    const FaultInfo& fault = fault_table()[k];
    std::uint32_t index = 0;
    switch (fault.target) {
        case FaultTarget::machine: index = index_of(machine_table(), target, "motor"); break;
        case FaultTarget::signal: index = index_of(signal_table(), target, "signal"); break;
        case FaultTarget::equipment: index = index_of(equipment_table(), target, "equipment"); break;
        case FaultTarget::none:
            if (!target.empty()) throw std::invalid_argument(kind + " takes no target");
    }
    return {static_cast<FaultKind>(k), index};
}

inline std::string target_name(const Fault& fault) {
    switch (fault_table()[static_cast<std::size_t>(fault.kind)].target) {
        case FaultTarget::machine: return std::string(machine_table()[fault.target].id);
        case FaultTarget::signal: return std::string(signal_table()[fault.target].id);
        case FaultTarget::equipment: return std::string(equipment_table()[fault.target].id);
        case FaultTarget::none: break;
    }
    return "";
}

inline PlantParameters with_overrides(const std::map<std::string, double>& overrides) {
    PlantParameters p = default_parameters();
    std::map<std::string, double> unknown = overrides;
    visit_parameters(p, [&](const char* name, const char*, double& value, double, double) {
        const auto it = unknown.find(name);
        if (it == unknown.end()) return;
        value = it->second;
        unknown.erase(it);
    });
    if (!unknown.empty()) {
        throw std::invalid_argument("unknown parameter: " + unknown.begin()->first);
    }
    return p;
}

template <typename Enum, std::size_t N>
std::string name_of(Enum value, const std::array<const char*, N>& names) {
    return names.at(static_cast<std::size_t>(value));
}

inline constexpr std::array press_names{
    "open_empty", "closing", "pressing", "dwell", "opening", "open_done",
};
inline constexpr std::array place_names{
    "none", "infeed", "robot_1", "press", "robot_2", "outfeed",
};
inline constexpr std::array robot_names{
    "waiting", "reaching", "gripping", "withdrawing", "carrying",
    "holding", "inserting", "releasing", "clearing", "returning",
};
inline constexpr std::array target_names{"none", "machine", "signal", "equipment"};

template <typename Make>
struct Describe {
    using Object = typename Make::Object;
    using List = typename Make::List;

    static auto text(std::string_view value) { return std::string(value); }

    static List signals() {
        List out;
        for (const SignalInfo& s : signal_table()) {
            Object d;
            d.set("id", text(s.id));
            d.set("equipment", text(equipment_table()[s.equipment].id));
            d.set("name", text(s.name));
            d.set("unit", text(s.unit));
            d.set("noise", s.noise);
            d.set("resolution", s.resolution);
            const auto limit = [&d](const char* name, double value) {
                if (std::isnan(value)) d.set(name, Make::null());
                else d.set(name, value);
            };
            limit("low_alarm", s.low_alarm);
            limit("low_warning", s.low_warning);
            limit("high_warning", s.high_warning);
            limit("high_alarm", s.high_alarm);
            d.set("drift_span", s.drift_span);
            d.set("physical", s.physical);
            out.add(d);
        }
        return out;
    }

    static List parameters() {
        List out;
        PlantParameters p = default_parameters();
        visit_parameters(p, [&](const char* name, const char* unit, double& value, double low, double high) {
            Object d;
            d.set("id", text(name));
            d.set("unit", text(unit));
            d.set("value", value);
            d.set("low", low);
            d.set("high", high);
            out.add(d);
        });
        return out;
    }

    static List equipment() {
        List out;
        for (const EquipmentInfo& e : equipment_table()) {
            Object d;
            d.set("id", text(e.id));
            d.set("name", text(e.name));
            out.add(d);
        }
        return out;
    }

    static List machines() {
        const PlantParameters p = default_parameters();
        List out;
        for (std::size_t m = 0; m < machine_count; ++m) {
            const MachineInfo& e = machine_table()[m];
            const MotorParameters& motor = p.machine[m].motor;
            const BearingParameters& bearing = p.machine[m].bearing;
            const MotorElectrical rated = motor_electrical(
                motor, motor.synchronous_speed, motor.rated_speed, copper_reference_temperature, true
            );
            constexpr double turn = 2.0 * std::numbers::pi;
            Object d;
            d.set("id", text(e.id));
            d.set("equipment", text(e.equipment));
            d.set("name", text(e.name));
            d.set("rated_power", motor.rated_power);
            d.set("rated_speed", motor.rated_speed);
            d.set("rated_current", motor.rated_current);
            d.set("rated_loss", rated.winding_loss + rated.iron_loss
                + friction_torque(motor, motor.rated_speed, 1.0) * motor.rated_speed);
            d.set("trip_temperature", motor.trip_temperature);
            d.set("rating_life_hours",
                rating_life(bearing.dynamic_capacity, bearing.load) * turn / motor.rated_speed / 3600.0);
            d.set("outer_race_ratio",
                outer_race_frequency(bearing, motor.rated_speed) * turn / motor.rated_speed);
            out.add(d);
        }
        return out;
    }

    static List faults() {
        List out;
        for (const FaultInfo& f : fault_table()) {
            Object d;
            d.set("id", text(f.id));
            d.set("name", text(f.name));
            d.set("target", name_of(f.target, target_names));
            d.set("mechanism", text(f.mechanism));
            out.add(d);
        }
        return out;
    }

    // Everything the 3D scene and the equipment panels need that is not a signal.
    static Object cell(const Simulation& simulation) {
        const PlantState& s = simulation.state();
        const Flows f = simulation.flows();

        List machines;
        for (std::size_t m = 0; m < machine_count; ++m) {
            const auto id = static_cast<MachineId>(m);
            Object d;
            d.set("id", text(machine_table()[m].id));
            d.set("speed", s.y[at(id, speed)]);
            d.set("torque", f.electrical[m].torque);
            d.set("winding_temp", s.y[at(id, winding)]);
            d.set("frame_temp", s.y[at(id, frame)]);
            d.set("life_used", life_used(s.y[at(id, damage)]));
            d.set("loss", f.motor_loss[m]);
            d.set("tripped", bool{s.tripped[m]});
            machines.add(d);
        }

        List billets;
        for (const Billet& b : s.billets) {
            if (b.place == BilletPlace::none) continue;
            Object d;
            d.set("n", b.number);
            d.set("place", name_of(b.place, place_names));
            d.set("x", b.position);
            d.set("temp", b.temperature);
            d.set("forged", b.forged);
            billets.add(d);
        }

        List robots;
        for (std::size_t r = 0; r < s.robots.size(); ++r) {
            const Point p = simulation.plant().gripper(s, r);
            List tool;
            for (const double x : {p.x, p.y, p.z}) tool.add(x);
            Object d;
            d.set("phase", name_of(s.robots[r].phase, robot_names));
            d.set("tool", tool);
            d.set("power", f.robot_power[r]);
            robots.add(d);
        }

        List faults;
        for (std::uint32_t i = 0; i < s.fault_count; ++i) {
            const Fault& fault = s.faults[i];
            Object d;
            d.set("kind", text(fault_table()[static_cast<std::size_t>(fault.kind)].id));
            d.set("target", target_name(fault));
            d.set("severity", fault.severity);
            d.set("start", fault.start);
            d.set("ramp", fault.ramp);
            d.set("level", fault.level(simulation.time()));
            faults.add(d);
        }

        Object heat;
        heat.set("die", f.die_heat);
        heat.set("oil_cooler", f.oil_cooler_heat);
        heat.set("jacket", f.jacket_heat);
        heat.set("pump", f.pump_heat);
        heat.set("cooler", f.cooler_heat);

        Object out;
        out.set("machines", machines);
        out.set("billets", billets);
        out.set("robots", robots);
        out.set("faults", faults);
        out.set("heat", heat);
        out.set("press", name_of(s.press, press_names));
        out.set("press_hold", s.press_hold);
        out.set("pump_loaded", s.pump_loaded);
        out.set("belt_speed", f.belt_speed);
        out.set("fan_speed", f.fan_speed);
        out.set("parts_done", s.billets_done);
        out.set("feeds_blocked", s.feeds_blocked);
        out.set("energy_residual", simulation.energy_residual());
        return out;
    }

    static Object controls(const Simulation& simulation) {
        const Controls& c = simulation.state().controls;
        Object d;
        d.set("conveyor_speed", c.conveyor_speed);
        d.set("pump_speed", c.pump_speed);
        d.set("feed_interval", c.feed_interval);
        d.set("hydraulic_enabled", c.hydraulic_enabled);
        return d;
    }

    // Energy counters in joules since the run began, and the finished parts.
    static Object meter(const Simulation& simulation) {
        const Continuous& y = simulation.state().y;
        Object out;
        out.set("CV-101", y[at(conveyor_motor, motor_energy)]);
        out.set("HPU-301", y[at(hydraulic_motor, motor_energy)]);
        out.set("P-401", y[at(pump_motor, motor_energy)]);
        out.set("CT-401", y[fan_energy]);
        out.set("robots", y[robot_energy]);
        out.set("billet_heat", y[billet_heat]);
        out.set("forming_work", y[forming_work]);
        out.set("rejected_heat", y[rejected_heat]);
        out.set("stored", simulation.stored_energy());
        out.set("parts", static_cast<double>(simulation.state().billets_done));
        return out;
    }
};

}  // namespace forge::bindings
