#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "forge/plant.hpp"
#include "forge/sensors.hpp"

namespace forge {

struct RunOptions {
    double step = 0.002;            // s
    double sample_period = 0.1;     // s, sensors are read this often
    std::uint64_t seed = 1;
    Method method = Method::rk4;
};

struct Sample {
    double time = 0.0;
    std::vector<double> measured;   // NaN where nothing arrived
    std::vector<double> actual;     // model values, for evaluation only
};

// One run: a plant, its state and its instruments. Holds no reference to anything
// outside, so any number of runs can exist side by side.
class Simulation {
public:
    Simulation(const PlantParameters& parameters, const RunOptions& options);

    void run(double seconds);       // rounded to whole steps
    double time() const;

    const Plant& plant() const { return plant_; }
    const PlantState& state() const { return run_.state; }
    Flows flows() const;

    void set_controls(const Controls& controls);
    void inject(const Fault& fault);
    void clear_fault(FaultKind kind, std::uint32_t target);
    void reset_trips();
    void replace_bearing(MachineId machine);

    // Samples taken since the last call.
    std::vector<Sample> take_samples();

    // Energy in the plant beyond what it held at the start, J.
    double stored_energy() const;

    // Relative error of the energy balance since the start.
    double energy_residual() const;

    std::vector<double> waveform(MachineId machine, double sample_rate, std::size_t count) const;

    // Only valid for the same engine build, step and parameters, which are checked.
    std::string snapshot() const;
    void restore(const std::string& bytes);

private:
    struct RunState {
        PlantState state;
        double average_power = 0.0;  // W over the last ten minutes or so
        std::uint64_t samples = 0;
        double initial_energy = 0.0;
        bool operator==(const RunState&) const = default;
    };

    void take_sample();

    Plant plant_;
    RunOptions options_;
    std::uint64_t steps_per_sample_;
    RunState run_;
    std::vector<Sample> samples_;
};

}  // namespace forge
