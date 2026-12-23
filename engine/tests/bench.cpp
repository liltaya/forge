// Prints engine speed. Not a test: the numbers depend on the machine.
#include "forge/simulation.hpp"

#include <chrono>
#include <cstdio>

int main() {
    using clock = std::chrono::steady_clock;
    for (const double step : {0.001, 0.002, 0.005}) {
        forge::RunOptions options;
        options.step = step;
        forge::Simulation simulation(forge::default_parameters(), options);
        const auto start = clock::now();
        simulation.run(3600.0);
        const double wall = std::chrono::duration<double>(clock::now() - start).count();
        const auto steps = static_cast<double>(simulation.state().steps);
        std::printf(
            "step %.0f ms: %.2f us per step, %.0f times real time, energy residual %.1e\n",
            1e3 * step, 1e6 * wall / steps, 3600.0 / wall, simulation.energy_residual()
        );
    }
}
