#include <emscripten/bind.h>
#include <emscripten/val.h>

#include "describe.hpp"
#include "forge/alarms.hpp"

using emscripten::val;
using namespace forge;
using namespace forge::bindings;

namespace {

struct Make {
    struct Object {
        val value = val::object();
        template <typename T>
        void set(const char* name, const T& x) { value.set(name, plain(x)); }
    };
    struct List {
        val value = val::array();
        template <typename T>
        void add(const T& x) { value.call<void>("push", plain(x)); }
    };
    static val null() { return val::null(); }

    static val plain(const Object& x) { return x.value; }
    static val plain(const List& x) { return x.value; }
    // JavaScript has no 64-bit integers outside BigInt.
    template <typename T>
    static auto plain(const T& x) {
        if constexpr (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
            return static_cast<double>(x);
        } else {
            return x;
        }
    }
};
using JavaScript = Describe<Make>;

val copy_of(const std::vector<double>& values) {
    const auto view = emscripten::typed_memory_view(values.size(), values.data());
    return val::global("Float64Array").new_(view);
}

// Runs `f` and turns a C++ exception into a JavaScript Error.
template <typename F>
auto guarded(F&& f) {
    try {
        return f();
    } catch (const std::exception& error) {
        val::global("Error").new_(std::string(error.what())).throw_();
    }
}

// A simulation with its alarm monitor, at the step sizes of forge/run.py.
class Session {
public:
    explicit Session(double seed)
        : simulation_(default_parameters(), {.seed = static_cast<std::uint64_t>(seed)}) {}

    void run(double seconds) { simulation_.run(seconds); }
    double time() const { return simulation_.time(); }

    // One array per sample since the last call: the time, then one value per signal.
    val take_samples() {
        val out = val::array();
        for (const Sample& s : simulation_.take_samples()) {
            std::vector<double> row{s.time};
            row.insert(row.end(), s.measured.begin(), s.measured.end());
            out.call<void>("push", copy_of(row));
        }
        return out;
    }

    val view() const {
        val out = JavaScript::cell(simulation_).value;
        out.set("controls", JavaScript::controls(simulation_).value);
        return out;
    }

    void set_controls(double conveyor, double pump, double feed, bool hydraulic) {
        guarded([&] { simulation_.set_controls({conveyor, pump, feed, hydraulic}); });
    }
    void inject(const std::string& kind, const std::string& target, double severity, double ramp) {
        guarded([&] {
            const FaultKey key = fault_from(kind, target);
            simulation_.clear_fault(key.kind, key.target);
            simulation_.inject({key.kind, key.target, severity, simulation_.time(), ramp});
        });
    }
    void clear_fault(const std::string& kind, const std::string& target) {
        guarded([&] {
            const FaultKey key = fault_from(kind, target);
            simulation_.clear_fault(key.kind, key.target);
        });
    }
    void reset_trips() { simulation_.reset_trips(); }
    void replace_bearing(const std::string& machine) {
        guarded([&] { simulation_.replace_bearing(machine_from(machine)); });
    }
    val waveform(const std::string& machine, double rate, double count) const {
        return copy_of(simulation_.waveform(
            machine_from(machine), rate, static_cast<std::size_t>(count)
        ));
    }

    val snapshot() const {
        const std::string bytes = simulation_.snapshot();
        const auto view = emscripten::typed_memory_view(
            bytes.size(), reinterpret_cast<const unsigned char*>(bytes.data())
        );
        return val::global("Uint8Array").new_(view);
    }
    void restore(const std::string& bytes) {
        guarded([&] { simulation_.restore(bytes); });
    }

    // Alarm changes in one sample. The caller passes one sample per second.
    val update_alarms(double time, const val& values) {
        const auto row = emscripten::convertJSArrayToNumberVector<double>(values);
        val out = val::array();
        for (const AlarmEvent& e : alarms_.update(time, row)) {
            val event = val::object();
            event.set("time", e.time);
            event.set("signal", static_cast<double>(e.signal));
            event.set("level", static_cast<int>(e.level));
            event.set("previous", static_cast<int>(e.previous));
            event.set("value", e.value);
            event.set("limit", e.limit);
            out.call<void>("push", event);
        }
        return out;
    }
    int alarm_level(double signal) const {
        return static_cast<int>(alarms_.level(static_cast<std::size_t>(signal)));
    }

private:
    Simulation simulation_;
    AlarmMonitor alarms_;
};

val registry() {
    val out = val::object();
    out.set("engine", std::string(FORGE_VERSION));
    out.set("signals", JavaScript::signals().value);
    out.set("equipment", JavaScript::equipment().value);
    out.set("machines", JavaScript::machines().value);
    out.set("faults", JavaScript::faults().value);
    out.set("parameters", JavaScript::parameters().value);
    return out;
}

}  // namespace

EMSCRIPTEN_BINDINGS(forge) {
    emscripten::function("registry", &registry);
    emscripten::class_<Session>("Session")
        .constructor<double>()
        .function("run", &Session::run)
        .function("time", &Session::time)
        .function("takeSamples", &Session::take_samples)
        .function("view", &Session::view)
        .function("setControls", &Session::set_controls)
        .function("inject", &Session::inject)
        .function("clearFault", &Session::clear_fault)
        .function("resetTrips", &Session::reset_trips)
        .function("replaceBearing", &Session::replace_bearing)
        .function("waveform", &Session::waveform)
        .function("snapshot", &Session::snapshot)
        .function("restore", &Session::restore)
        .function("updateAlarms", &Session::update_alarms)
        .function("alarmLevel", &Session::alarm_level);
}
