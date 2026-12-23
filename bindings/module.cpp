#include <pybind11/numpy.h>
#include <pybind11/pybind11.h>
#include <pybind11/stl.h>

#include <algorithm>
#include <cmath>
#include <map>
#include <numbers>
#include <stdexcept>
#include <string>

#include "forge/simulation.hpp"

namespace py = pybind11;
using namespace forge;

namespace {

using ParameterMap = std::map<std::string, double>;

template <typename Table>
std::uint32_t index_of(const Table& table, const std::string& id, const char* what) {
    const auto it = std::find_if(
        table.begin(), table.end(), [&](const auto& row) { return row.id == id; }
    );
    if (it == table.end()) throw std::invalid_argument(std::string("unknown ") + what + ": " + id);
    return static_cast<std::uint32_t>(it - table.begin());
}

std::uint32_t target_index(const FaultInfo& fault, const std::string& target) {
    switch (fault.target) {
        case FaultTarget::machine: return index_of(machine_table(), target, "motor");
        case FaultTarget::signal: return index_of(signal_table(), target, "signal");
        case FaultTarget::equipment: return index_of(equipment_table(), target, "equipment");
        case FaultTarget::none: break;
    }
    if (!target.empty()) throw std::invalid_argument(std::string(fault.id) + " takes no target");
    return 0;
}

std::string target_name(const Fault& fault) {
    switch (fault_table()[static_cast<std::size_t>(fault.kind)].target) {
        case FaultTarget::machine: return std::string(machine_table()[fault.target].id);
        case FaultTarget::signal: return std::string(signal_table()[fault.target].id);
        case FaultTarget::equipment: return std::string(equipment_table()[fault.target].id);
        case FaultTarget::none: break;
    }
    return "";
}

PlantParameters with_overrides(const ParameterMap& overrides) {
    PlantParameters p = default_parameters();
    std::size_t used = 0;
    visit_parameters(p, [&](const char* name, const char*, double& value, double, double) {
        const auto it = overrides.find(name);
        if (it == overrides.end()) return;
        value = it->second;
        ++used;
    });
    if (used != overrides.size()) {
        for (const auto& [name, value] : overrides) {
            bool known = false;
            visit_parameters(p, [&](const char* n, const char*, double&, double, double) {
                known = known || name == n;
            });
            if (!known) throw std::invalid_argument("unknown parameter: " + name);
        }
    }
    return p;
}

Method method_from(const std::string& name) {
    if (name == "rk4") return Method::rk4;
    if (name == "heun") return Method::heun;
    if (name == "euler") return Method::euler;
    throw std::invalid_argument("method must be rk4, heun or euler");
}

template <typename Enum, std::size_t N>
const char* name_of(Enum value, const std::array<const char*, N>& names) {
    return names.at(static_cast<std::size_t>(value));
}

constexpr std::array press_names{"open_empty", "closing", "pressing", "dwell", "opening", "open_done"};
constexpr std::array place_names{"none", "infeed", "robot_1", "press", "robot_2", "outfeed"};
constexpr std::array robot_names{
    "waiting", "reaching", "gripping", "withdrawing", "carrying",
    "holding", "inserting", "releasing", "clearing", "returning",
};

// Everything the 3D scene and the equipment panels need that is not a signal.
py::dict cell_view(const Simulation& simulation) {
    const PlantState& s = simulation.state();
    const Flows f = simulation.flows();

    py::list machines;
    for (std::size_t m = 0; m < machine_count; ++m) {
        const auto id = static_cast<MachineId>(m);
        py::dict d;
        d["id"] = std::string(machine_table()[m].id);
        d["speed"] = s.y[at(id, speed)];
        d["torque"] = f.electrical[m].torque;
        d["winding_temp"] = s.y[at(id, winding)];
        d["frame_temp"] = s.y[at(id, frame)];
        d["damage"] = s.y[at(id, damage)];
        d["loss"] = f.electrical[m].winding_loss + f.electrical[m].iron_loss;
        d["tripped"] = s.tripped[m];
        machines.append(d);
    }

    py::list billets;
    for (const Billet& b : s.billets) {
        if (b.place == BilletPlace::none) continue;
        py::dict d;
        d["n"] = b.number;
        d["place"] = name_of(b.place, place_names);
        d["x"] = b.position;
        d["temp"] = b.temperature;
        d["forged"] = b.forged;
        billets.append(d);
    }

    py::list robots;
    for (std::size_t r = 0; r < s.robots.size(); ++r) {
        const Point p = simulation.plant().gripper(s, r);
        py::dict d;
        d["phase"] = name_of(s.robots[r].phase, robot_names);
        d["tool"] = py::make_tuple(p.x, p.y, p.z);
        d["power"] = f.robot_power[r];
        robots.append(d);
    }

    py::list faults;
    for (std::uint32_t i = 0; i < s.fault_count; ++i) {
        const Fault& fault = s.faults[i];
        py::dict d;
        d["kind"] = std::string(fault_table()[static_cast<std::size_t>(fault.kind)].id);
        d["target"] = target_name(fault);
        d["severity"] = fault.severity;
        d["start"] = fault.start;
        d["ramp"] = fault.ramp;
        d["level"] = fault.level(simulation.time());
        faults.append(d);
    }

    py::dict heat;
    heat["die"] = f.die_heat;
    heat["oil_cooler"] = f.oil_cooler_heat;
    heat["jacket"] = f.jacket_heat;
    heat["pump"] = f.pump_heat;
    heat["cooler"] = f.cooler_heat;

    py::dict out;
    out["machines"] = machines;
    out["billets"] = billets;
    out["robots"] = robots;
    out["faults"] = faults;
    out["heat"] = heat;
    out["press"] = name_of(s.press, press_names);
    out["press_hold"] = s.press_hold;
    out["pump_loaded"] = s.pump_loaded;
    out["belt_speed"] = f.belt_speed;
    out["fan_speed"] = f.fan_speed;
    out["npsh_margin"] = f.npsh_margin;
    out["cavitation"] = f.cavitation;
    out["parts_done"] = s.billets_done;
    out["parts_fed"] = s.billets_fed;
    out["feeds_blocked"] = s.feeds_blocked;
    out["energy_residual"] = simulation.energy_residual();
    return out;
}

// Energy counters in joules since the run began.
py::dict energy(const Simulation& simulation) {
    const Continuous& y = simulation.state().y;
    py::dict out;
    out["CV-101"] = y[at(conveyor_motor, motor_energy)];
    out["HPU-301"] = y[at(hydraulic_motor, motor_energy)];
    out["P-401"] = y[at(pump_motor, motor_energy)];
    out["CT-401"] = y[fan_energy];
    out["robots"] = y[robot_energy];
    out["billet_heat"] = y[billet_heat];
    out["forming_work"] = y[forming_work];
    out["rejected_heat"] = y[rejected_heat];
    return out;
}

py::tuple take_samples(Simulation& simulation) {
    const auto samples = simulation.take_samples();
    const auto n = static_cast<py::ssize_t>(samples.size());
    const auto width = static_cast<py::ssize_t>(signal_table().size());
    py::array_t<double> times(n);
    py::array_t<double> measured({n, width});
    py::array_t<double> actual({n, width});
    for (py::ssize_t i = 0; i < n; ++i) {
        const Sample& s = samples[static_cast<std::size_t>(i)];
        times.mutable_at(i) = s.time;
        std::copy(s.measured.begin(), s.measured.end(), measured.mutable_data(i, 0));
        std::copy(s.actual.begin(), s.actual.end(), actual.mutable_data(i, 0));
    }
    return py::make_tuple(times, measured, actual);
}

py::list signals() {
    py::list out;
    const auto limit = [](double value) -> py::object {
        return std::isnan(value) ? py::object(py::none()) : py::object(py::float_(value));
    };
    for (const SignalInfo& s : signal_table()) {
        py::dict d;
        d["id"] = std::string(s.id);
        d["equipment"] = std::string(equipment_table()[s.equipment].id);
        d["name"] = std::string(s.name);
        d["unit"] = std::string(s.unit);
        d["noise"] = s.noise;
        d["resolution"] = s.resolution;
        d["low_alarm"] = limit(s.low_alarm);
        d["low_warning"] = limit(s.low_warning);
        d["high_warning"] = limit(s.high_warning);
        d["high_alarm"] = limit(s.high_alarm);
        d["drift_span"] = s.drift_span;
        d["physical"] = s.physical;
        out.append(d);
    }
    return out;
}

py::list parameters() {
    py::list out;
    PlantParameters p = default_parameters();
    visit_parameters(p, [&](const char* name, const char* unit, double& value, double low, double high) {
        py::dict d;
        d["id"] = name;
        d["unit"] = unit;
        d["value"] = value;
        d["low"] = low;
        d["high"] = high;
        out.append(d);
    });
    return out;
}

}  // namespace

PYBIND11_MODULE(_engine, m) {
    m.doc() = "FORGE simulation engine";
    m.attr("version") = FORGE_VERSION;

    m.def("signals", &signals);
    m.def("parameters", &parameters);
    m.def("equipment", [] {
        py::list out;
        for (const EquipmentInfo& e : equipment_table()) {
            py::dict d;
            d["id"] = std::string(e.id);
            d["name"] = std::string(e.name);
            out.append(d);
        }
        return out;
    });
    m.def("machines", [] {
        const PlantParameters p = default_parameters();
        py::list out;
        for (std::size_t m = 0; m < machine_count; ++m) {
            const MachineInfo& e = machine_table()[m];
            const MotorParameters& motor = p.machine[m].motor;
            const BearingParameters& bearing = p.machine[m].bearing;
            const MotorElectrical rated = motor_electrical(
                motor, motor.synchronous_speed, motor.rated_speed, copper_reference_temperature, true
            );
            py::dict d;
            d["id"] = std::string(e.id);
            d["equipment"] = std::string(e.equipment);
            d["name"] = std::string(e.name);
            d["rated_power"] = motor.rated_power;
            d["rated_speed"] = motor.rated_speed;
            d["rated_current"] = motor.rated_current;
            d["rated_loss"] = rated.winding_loss + rated.iron_loss
                + friction_torque(motor, motor.rated_speed, 1.0) * motor.rated_speed;
            d["trip_temperature"] = motor.trip_temperature;
            d["rating_life_hours"] = rating_life(bearing.dynamic_capacity, bearing.load)
                * 2.0 * std::numbers::pi / motor.rated_speed / 3600.0;
            d["outer_race_ratio"] =
                outer_race_frequency(bearing, motor.rated_speed) * 2.0 * std::numbers::pi
                / motor.rated_speed;
            out.append(d);
        }
        return out;
    });
    m.def("faults", [] {
        constexpr std::array targets{"none", "machine", "signal", "equipment"};
        py::list out;
        for (const FaultInfo& f : fault_table()) {
            py::dict d;
            d["id"] = std::string(f.id);
            d["name"] = std::string(f.name);
            d["target"] = name_of(f.target, targets);
            d["mechanism"] = std::string(f.mechanism);
            out.append(d);
        }
        return out;
    });

    // Every method runs under the GIL except run(), which touches no Python object.
    // A Simulation must still be used by one thread at a time.
    py::class_<Simulation>(m, "Simulation")
        .def(
            py::init([](const ParameterMap& overrides, double step, double sample_period,
                        std::uint64_t seed, const std::string& method) {
                return Simulation(
                    with_overrides(overrides), {step, sample_period, seed, method_from(method)}
                );
            }),
            py::arg("parameters") = ParameterMap{}, py::kw_only(), py::arg("step") = 0.002,
            py::arg("sample_period") = 0.1, py::arg("seed") = 1, py::arg("method") = "rk4"
        )
        .def("run", &Simulation::run, py::arg("seconds"), py::call_guard<py::gil_scoped_release>())
        .def_property_readonly("time", &Simulation::time)
        .def_property_readonly("energy_residual", &Simulation::energy_residual)
        .def("energy", &energy)
        .def("view", &cell_view)
        .def("take_samples", &take_samples)
        .def("controls", [](const Simulation& s) {
            const Controls& c = s.state().controls;
            py::dict d;
            d["conveyor_speed"] = c.conveyor_speed;
            d["pump_speed"] = c.pump_speed;
            d["feed_interval"] = c.feed_interval;
            d["hydraulic_enabled"] = c.hydraulic_enabled;
            return d;
        })
        .def(
            "set_controls",
            [](Simulation& s, double conveyor, double pump, double feed, bool hydraulic) {
                s.set_controls({conveyor, pump, feed, hydraulic});
            },
            py::kw_only(), py::arg("conveyor_speed"), py::arg("pump_speed"),
            py::arg("feed_interval"), py::arg("hydraulic_enabled")
        )
        .def(
            "inject",
            [](Simulation& s, const std::string& kind, const std::string& target,
               double severity, double start, double ramp) {
                const std::uint32_t k = index_of(fault_table(), kind, "fault");
                s.inject({
                    static_cast<FaultKind>(k), target_index(fault_table()[k], target),
                    severity, start, ramp,
                });
            },
            py::arg("kind"), py::arg("target") = "", py::kw_only(), py::arg("severity") = 1.0,
            py::arg("start") = 0.0, py::arg("ramp") = 0.0
        )
        .def(
            "clear_fault",
            [](Simulation& s, const std::string& kind, const std::string& target) {
                const std::uint32_t k = index_of(fault_table(), kind, "fault");
                s.clear_fault(static_cast<FaultKind>(k), target_index(fault_table()[k], target));
            },
            py::arg("kind"), py::arg("target") = ""
        )
        .def("reset_trips", &Simulation::reset_trips)
        .def("replace_bearing", [](Simulation& s, const std::string& machine) {
            s.replace_bearing(static_cast<MachineId>(index_of(machine_table(), machine, "motor")));
        })
        .def(
            "waveform",
            [](const Simulation& s, const std::string& machine, double rate, std::size_t count) {
                const auto wave = s.waveform(
                    static_cast<MachineId>(index_of(machine_table(), machine, "motor")), rate, count
                );
                return py::array_t<double>(static_cast<py::ssize_t>(wave.size()), wave.data());
            },
            py::arg("machine"), py::arg("sample_rate") = 12800.0, py::arg("count") = 8192
        )
        .def("snapshot", [](const Simulation& s) { return py::bytes(s.snapshot()); })
        .def("restore", [](Simulation& s, const py::bytes& data) { s.restore(data); });
}
