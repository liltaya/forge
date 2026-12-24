#include "forge/simulation.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <stdexcept>
#include <type_traits>

namespace forge {
namespace {

constexpr std::uint64_t snapshot_magic = 0x464f524745303033ULL;  // "FORGE003"

struct SnapshotHeader {
    std::uint64_t magic = snapshot_magic;
    double step = 0.0;             // time is counted in steps, so they must match
    std::uint64_t parameters = 0;  // the stored energy only makes sense for its own plant
};

// FNV-1a over the bytes. The struct holds nothing but doubles, so it has no padding.
std::uint64_t fingerprint(const PlantParameters& parameters) {
    static_assert(std::is_trivially_copyable_v<PlantParameters>);
    std::array<unsigned char, sizeof(PlantParameters)> bytes;
    std::memcpy(bytes.data(), &parameters, bytes.size());
    std::uint64_t hash = 0xcbf29ce484222325ULL;
    for (const unsigned char byte : bytes) hash = (hash ^ byte) * 0x100000001b3ULL;
    return hash;
}

void require(bool condition, const char* message) {
    if (!condition) throw std::invalid_argument(message);
}

void check_fault(const Fault& fault) {
    const auto kind = static_cast<std::uint32_t>(fault.kind);
    require(kind < static_cast<std::uint32_t>(FaultKind::count), "unknown fault");
    require(fault.severity > 0.0 && fault.severity <= 1.0, "severity must be above 0 and at most 1");
    require(fault.ramp >= 0.0 && fault.ramp <= 1e6, "ramp must be between 0 and 1e6 s");
    require(fault.start >= 0.0 && std::isfinite(fault.start), "start must not be negative");

    std::size_t targets = 1;
    if (fault.kind == FaultKind::motor_cooling_blocked || fault.kind == FaultKind::bearing_wear
        || fault.kind == FaultKind::rotor_unbalance) {
        targets = machine_count;
    } else if (fault.kind == FaultKind::sensor_drift) {
        targets = signal_table().size();
    } else if (fault.kind == FaultKind::communication_loss) {
        targets = equipment_table().size();
    }
    require(fault.target < targets, "fault target does not exist");
    if (fault.kind == FaultKind::sensor_drift) {
        require(signal_table()[fault.target].physical, "this value does not come from a sensor");
    }
}

void check_state(const PlantState& state) {
    constexpr const char* damaged = "snapshot is damaged";
    require(state.fault_count <= max_faults, damaged);
    for (std::uint32_t i = 0; i < state.fault_count; ++i) check_fault(state.faults[i]);
    require(state.press <= PressPhase::open_done, damaged);
    for (const Robot& robot : state.robots) require(robot.phase < RobotPhase::count, damaged);
    for (const Billet& billet : state.billets) {
        require(billet.place <= BilletPlace::outfeed, damaged);
    }
}

}  // namespace

Simulation::Simulation(const PlantParameters& parameters, const RunOptions& options)
    : plant_(parameters), options_(options) {
    // The fastest mode is M-301 settling to its slip, 210 per second. The smoothed
    // friction of a heavy, jammed belt near standstill reaches about 460 with the
    // most extreme parameters. RK4 is stable up to 2.79 divided by that rate, Heun
    // and Euler up to 2.
    const double longest = options.method == Method::rk4 ? 0.005 : 0.004;
    require(options.step >= 1e-4, "step must be at least 0.0001 s");
    require(options.step <= longest, "step is too long for this method (0.005 s for rk4, 0.004 s otherwise)");
    const double ratio = options.sample_period / options.step;
    require(ratio >= 0.999 && ratio <= 1e6, "sample_period must be at least one step");
    require(std::abs(ratio - std::round(ratio)) < 1e-6, "sample_period must be a whole number of steps");
    steps_per_sample_ = static_cast<std::uint64_t>(std::llround(ratio));

    run_.state = plant_.initial_state(options.seed);
    run_.initial_energy = plant_.stored_energy(run_.state);
    take_sample();
}

double Simulation::time() const {
    return static_cast<double>(run_.state.steps) * options_.step;
}

Flows Simulation::flows() const { return plant_.flows(run_.state, time(), options_.seed); }

void Simulation::run(double seconds) {
    require(seconds >= 0.0 && seconds <= 1e7, "seconds must be between 0 and 1e7");
    const auto steps = static_cast<std::uint64_t>(std::llround(seconds / options_.step));
    for (std::uint64_t i = 0; i < steps; ++i) {
        plant_.step(run_.state, options_.step, options_.method, options_.seed);
        if (run_.state.steps % steps_per_sample_ == 0) take_sample();
    }
}

void Simulation::take_sample() {
    const Flows now = flows();
    Sample sample;
    sample.time = time();
    sample.actual = true_values(plant_, run_.state, now, sample.time);

    // Plain mean at first, exponential average once the window is full.
    constexpr double window = 600.0;  // s
    ++run_.samples;
    const double weight = std::max(
        options_.sample_period / window, 1.0 / static_cast<double>(run_.samples)
    );
    run_.average_power += (now.total_power - run_.average_power) * std::min(weight, 1.0);
    const double rate = throughput_per_hour(run_.state, sample.time);
    sample.actual.back() = rate > 0.0 ? run_.average_power / rate : 0.0;

    sample.measured = read_sensors(
        sample.actual, run_.state, sample.time, options_.seed,
        run_.state.steps / steps_per_sample_
    );
    samples_.push_back(std::move(sample));
}

std::vector<Sample> Simulation::take_samples() {
    std::vector<Sample> out;
    out.swap(samples_);
    return out;
}

void Simulation::set_controls(const Controls& c) {
    // Above rated frequency the drive runs out of voltage, which is not modelled.
    require(c.conveyor_speed >= 0.0 && c.conveyor_speed <= 1.0, "conveyor_speed must be between 0 and 1");
    require(c.pump_speed >= 0.0 && c.pump_speed <= 1.0, "pump_speed must be between 0 and 1");
    require(c.feed_interval >= 2.0 && c.feed_interval <= 600.0, "feed_interval must be between 2 and 600 s");
    run_.state.controls = c;
    // A shorter interval applies to the billet that is already on its way.
    run_.state.next_feed = std::min(run_.state.next_feed, time() + c.feed_interval);
}

void Simulation::inject(const Fault& fault) {
    check_fault(fault);
    require(run_.state.fault_count < max_faults, "too many active faults");
    run_.state.faults[run_.state.fault_count++] = fault;
}

void Simulation::clear_fault(FaultKind kind, std::uint32_t target) {
    PlantState& s = run_.state;
    std::uint32_t kept = 0;
    for (std::uint32_t i = 0; i < s.fault_count; ++i) {
        if (s.faults[i].kind == kind && s.faults[i].target == target) continue;
        s.faults[kept++] = s.faults[i];
    }
    for (std::uint32_t i = kept; i < s.fault_count; ++i) s.faults[i] = Fault{};
    s.fault_count = kept;
}

void Simulation::reset_trips() { run_.state.tripped.fill(false); }

void Simulation::replace_bearing(MachineId machine) {
    require(machine < machine_count, "machine does not exist");
    run_.state.y[at(machine, damage)] = 0.0;
}

double Simulation::stored_energy() const {
    return plant_.stored_energy(run_.state) - run_.initial_energy;
}

double Simulation::energy_residual() const {
    const Plant::Balance balance = plant_.energy_balance(run_.state);
    if (balance.input <= 0.0) return 0.0;
    return (balance.net - stored_energy()) / balance.input;
}

std::vector<double> Simulation::waveform(
    MachineId machine, double sample_rate, std::size_t count
) const {
    require(machine < machine_count, "machine does not exist");
    // The bearing bursts ring at a few kilohertz and would fold back below this.
    require(sample_rate >= 8000.0 && sample_rate <= 100000.0, "sample_rate must be between 8 and 100 kHz");
    require(count >= 2 && count <= 262144, "count must be between 2 and 262144");
    const MachineParameters& parameters = plant_.parameters().machine[machine];
    return vibration_waveform(
        parameters.vibration, parameters.bearing, flows().vibration[machine],
        run_.state.y[at(machine, speed)], sample_rate, count,
        hash_counter(options_.seed, 200 + machine, run_.state.steps)
    );
}

std::string Simulation::snapshot() const {
    static_assert(std::is_trivially_copyable_v<RunState>);
    const SnapshotHeader header{
        snapshot_magic, options_.step, fingerprint(plant_.parameters())
    };
    std::string bytes(sizeof(header) + sizeof(RunState), '\0');
    std::memcpy(bytes.data(), &header, sizeof(header));
    std::memcpy(bytes.data() + sizeof(header), &run_, sizeof(RunState));
    return bytes;
}

void Simulation::restore(const std::string& bytes) {
    SnapshotHeader header;
    require(bytes.size() == sizeof(header) + sizeof(RunState), "snapshot has the wrong size");
    std::memcpy(&header, bytes.data(), sizeof(header));
    require(header.magic == snapshot_magic, "not a FORGE snapshot");
    require(header.step == options_.step, "snapshot was taken with another step");
    require(
        header.parameters == fingerprint(plant_.parameters()),
        "snapshot was taken with other parameters"
    );

    // Checked before it replaces anything, because indices from it are used later.
    RunState loaded;
    std::memcpy(&loaded, bytes.data() + sizeof(header), sizeof(RunState));
    check_state(loaded.state);
    run_ = loaded;
    samples_.clear();
}

}  // namespace forge
