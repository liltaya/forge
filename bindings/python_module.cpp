#include <pybind11/numpy.h>
#include <pybind11/pybind11.h>
#include <pybind11/stl.h>

#include "describe.hpp"
#include "forge/alarms.hpp"

namespace py = pybind11;
using namespace forge;
using namespace forge::bindings;

namespace {

struct Make {
    struct Object {
        py::dict value;
        template <typename T>
        void set(const char* name, const T& x) { value[name] = plain(x); }
    };
    struct List {
        py::list value;
        template <typename T>
        void add(const T& x) { value.append(plain(x)); }
    };
    static py::none null() { return {}; }

    static py::dict plain(const Object& x) { return x.value; }
    static py::list plain(const List& x) { return x.value; }
    template <typename T>
    static const T& plain(const T& x) { return x; }
};
using Python = Describe<Make>;

Method method_from(const std::string& name) {
    if (name == "rk4") return Method::rk4;
    if (name == "heun") return Method::heun;
    if (name == "euler") return Method::euler;
    throw std::invalid_argument("method must be rk4, heun or euler");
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

using Values = py::array_t<double, py::array::c_style | py::array::forcecast>;

// (time, signal index, level, previous level, value, limit) for each event.
py::list update_alarms(AlarmMonitor& monitor, double time, const Values& values) {
    if (values.ndim() != 1) throw std::invalid_argument("one value per signal");
    py::list out;
    const std::span row(values.data(), static_cast<std::size_t>(values.size()));
    for (const AlarmEvent& e : monitor.update(time, row)) {
        out.append(py::make_tuple(
            e.time, e.signal, static_cast<int>(e.level), static_cast<int>(e.previous),
            e.value, e.limit
        ));
    }
    return out;
}

}  // namespace

PYBIND11_MODULE(_engine, m) {
    m.doc() = "FORGE simulation engine";
    m.attr("version") = FORGE_VERSION;

    m.def("signals", [] { return Python::signals().value; });
    m.def("parameters", [] { return Python::parameters().value; });
    m.def("equipment", [] { return Python::equipment().value; });
    m.def("machines", [] { return Python::machines().value; });
    m.def("faults", [] { return Python::faults().value; });

    // Every method runs under the GIL except run(), which touches no Python object.
    // A Simulation must still be used by one thread at a time.
    py::class_<Simulation>(m, "Simulation")
        .def(
            py::init([](const std::map<std::string, double>& overrides, double step,
                        double sample_period, std::uint64_t seed, const std::string& method) {
                return Simulation(
                    with_overrides(overrides), {step, sample_period, seed, method_from(method)}
                );
            }),
            py::arg("parameters") = std::map<std::string, double>{}, py::kw_only(),
            py::arg("step") = 0.002, py::arg("sample_period") = 0.1, py::arg("seed") = 1,
            py::arg("method") = "rk4"
        )
        .def("run", &Simulation::run, py::arg("seconds"), py::call_guard<py::gil_scoped_release>())
        .def_property_readonly("time", &Simulation::time)
        .def_property_readonly("energy_residual", &Simulation::energy_residual)
        .def("meter", [](const Simulation& s) { return Python::meter(s).value; })
        .def("view", [](const Simulation& s) { return Python::cell(s).value; })
        .def("take_samples", &take_samples)
        .def("controls", [](const Simulation& s) { return Python::controls(s).value; })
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
                const FaultKey key = fault_from(kind, target);
                s.inject({key.kind, key.target, severity, start, ramp});
            },
            py::arg("kind"), py::arg("target") = "", py::kw_only(), py::arg("severity") = 1.0,
            py::arg("start") = 0.0, py::arg("ramp") = 0.0
        )
        .def(
            "clear_fault",
            [](Simulation& s, const std::string& kind, const std::string& target) {
                const FaultKey key = fault_from(kind, target);
                s.clear_fault(key.kind, key.target);
            },
            py::arg("kind"), py::arg("target") = ""
        )
        .def("reset_trips", &Simulation::reset_trips)
        .def("replace_bearing", [](Simulation& s, const std::string& machine) {
            s.replace_bearing(machine_from(machine));
        })
        .def(
            "waveform",
            [](const Simulation& s, const std::string& machine, double rate, std::size_t count) {
                const auto wave = s.waveform(machine_from(machine), rate, count);
                return py::array_t<double>(static_cast<py::ssize_t>(wave.size()), wave.data());
            },
            py::arg("machine"), py::arg("sample_rate") = 12800.0, py::arg("count") = 8192
        )
        .def("snapshot", [](const Simulation& s) { return py::bytes(s.snapshot()); })
        .def("restore", [](Simulation& s, const py::bytes& data) { s.restore(data); });

    py::class_<AlarmMonitor>(m, "AlarmMonitor")
        .def(py::init<bool>(), py::arg("warm") = true)
        .def("update", &update_alarms, py::arg("time"), py::arg("values"))
        .def("level", [](const AlarmMonitor& a, std::size_t signal) {
            return static_cast<int>(a.level(signal));
        });
}
