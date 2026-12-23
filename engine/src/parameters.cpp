#include <stdexcept>
#include <string>

#include "forge/plant.hpp"

namespace forge {

// Values are typical of the equipment size and were not taken from one product.
// docs/engineering-models.md lists the reasoning behind each group.
PlantParameters default_parameters() {
    PlantParameters p{};

    p.machine[conveyor_motor] = {
        .motor = {
            .rated_power = 750.0, .rated_speed = 182.2, .synchronous_speed = 188.5,
            .breakdown_ratio = 2.8, .rated_current = 1.5, .no_load_current = 0.55,
            .stator_loss = 73.0, .iron_loss = 40.0, .inertia = 0.0041,
            .coulomb_torque = 0.035, .viscous_friction = 1.0e-4,
            .winding_capacity = 460.0, .frame_capacity = 5000.0,
            .winding_to_frame = 4.0, .frame_to_air = 3.1,
            .still_air_fraction = 0.35, .trip_temperature = 155.0,
        },
        .bearing = {13.5e3, 920.0, 8.0, 7.94e-3, 33.5e-3},
        .vibration = {35.0, 4.1e-5, 75.4, 0.08, 7.0e-3, 0.0, 0.45e-3, 2800.0},
    };
    p.machine[hydraulic_motor] = {
        .motor = {
            .rated_power = 15.0e3, .rated_speed = 184.8, .synchronous_speed = 188.5,
            .breakdown_ratio = 2.7, .rated_current = 24.0, .no_load_current = 0.38,
            .stator_loss = 516.0, .iron_loss = 290.0, .inertia = 0.11,
            .coulomb_torque = 0.35, .viscous_friction = 1.5e-3,
            .winding_capacity = 4200.0, .frame_capacity = 50.0e3,
            .winding_to_frame = 22.0, .frame_to_air = 12.0,
            .still_air_fraction = 0.35, .trip_temperature = 155.0,
        },
        .bearing = {55.0e3, 3740.0, 8.0, 17.46e-3, 72.5e-3},
        .vibration = {180.0, 4.7e-4, 75.4, 0.08, 7.0e-3, 0.0, 0.60e-3, 2100.0},
    };
    p.machine[pump_motor] = {
        .motor = {
            .rated_power = 1500.0, .rated_speed = 364.4, .synchronous_speed = 377.0,
            .breakdown_ratio = 2.8, .rated_current = 2.7, .no_load_current = 0.42,
            .stator_loss = 123.0, .iron_loss = 70.0, .inertia = 0.0036,
            .coulomb_torque = 0.05, .viscous_friction = 1.2e-4,
            .winding_capacity = 700.0, .frame_capacity = 8000.0,
            .winding_to_frame = 7.0, .frame_to_air = 5.2,
            .still_air_fraction = 0.35, .trip_temperature = 155.0,
        },
        .bearing = {22.5e3, 1300.0, 7.0, 11.5e-3, 44.4e-3},
        .vibration = {45.0, 3.4e-5, 75.4, 0.08, 7.0e-3, 5.5e-3, 0.50e-3, 3200.0},
    };

    p.conveyor = {
        .pulley_radius = 0.0635, .gear_ratio = 40.0, .gear_efficiency = 0.85,
        .belt_mass = 220.0, .friction = 0.35, .bearing_drag = 150.0,
        .pick_position = 4.2, .place_position = 7.4, .length = 11.6, .spacing = 0.55,
    };
    p.billet = {
        .mass = 1.6, .specific_heat = 1000.0, .arrival_temperature = 430.0,
        .air_conductance = 0.9, .die_conductance = 115.0,
    };
    p.press = {
        .closing_time = 1.0, .pressing_time = 1.0, .dwell_time = 1.2, .opening_time = 1.0,
        .closing_volume = 0.4e-3, .pressing_volume = 1.6e-3, .opening_volume = 0.4e-3,
        .forming_efficiency = 0.55, .stroke = 0.42, .die_capacity = 55.0e3,
        .die_to_coolant = 45.0, .die_to_air = 4.0, .maximum_die_temperature = 230.0,
    };
    p.hydraulic = {
        .displacement = 3.5e-6, .volumetric_efficiency = 0.95,
        .mechanical_efficiency = 0.92, .idle_pressure = 1.0e6,
        .accumulator_volume = 20.0e-3, .precharge_pressure = 1.1e7,
        .polytropic_exponent = 1.2, .cut_in_pressure = 1.6e7, .cut_out_pressure = 2.0e7,
        .minimum_press_pressure = 1.4e7, .leakage = 2.2e-12,
        .leakage_temperature_coefficient = 0.02, .reference_oil_temperature = 45.0,
        .oil_capacity = 230.0e3, .oil_rate = 1140.0, .oil_to_air = 10.0,
        .maximum_oil_temperature = 80.0,
    };
    // Pedrollo CP 160B, 1.5 kW, at 60 Hz and 3450 1/min. Curves fitted to the
    // General Catalogue 60 Hz, pages 73 and 74, by experiments/pump_fit.py. The
    // cavitation head loss is not from the catalogue.
    p.pump = {
        .rated_speed = 361.28, .shutoff_head = 37.22, .head_curve = 0.9956e6,
        .shutoff_power = 818.0, .power_slope = 2.215e5,
        .npsh_required_0 = 1.30, .npsh_required_q = 9.32e7, .cavitation_head_loss = 0.35,
        .density = 998.0, .gravity = 9.81,
    };
    // The resistance is chosen so that the catalogue pump delivers 2 L/s.
    p.loop = {
        .resistance = 8.4e6, .suction_resistance = 0.2e6, .fluid_inertia = 3.2e7,
        .suction_height = 1.5, .atmospheric_pressure = 101325.0,
    };
    p.cooling = {
        .coolant_mass = 250.0, .specific_heat = 4180.0, .nominal_flow = 2.0e-3,
        .oil_cooler_share = 0.40, .die_share = 0.45, .jacket_share = 0.15,
        .oil_cooler_conductance = 320.0, .jacket_conductance = 22.0,
        .air_rate = 3018.0, .cooler_air_conductance = 4000.0,
        .cooler_water_conductance = 7000.0, .still_air = 0.06, .fan_power = 750.0,
        .tank_to_air = 12.0, .fan_low = 24.0, .fan_high = 34.0, .fan_minimum = 0.2,
    };
    p.robot = {.moving_mass = 22.0, .idle_power = 320.0, .drive_efficiency = 0.6};

    p.ambient_temperature = 22.0;
    p.ambient_swing = 0.4;
    p.feed_jitter = 0.35;
    p.drive_ramp = 3.0;
    p.ageing = 1.0;
    return p;
}

void validate(const PlantParameters& p) {
    visit_parameters(p, [](const char* name, const char* unit, double value, double low, double high) {
        // Written so that NaN fails.
        if (!(value >= low && value <= high)) {
            throw std::invalid_argument(
                std::string(name) + " must be between " + std::to_string(low)
                + " and " + std::to_string(high) + (*unit ? std::string(" ") + unit : "")
            );
        }
    });
    if (p.hydraulic.cut_out_pressure < p.hydraulic.cut_in_pressure + 5.0e5) {
        throw std::invalid_argument(
            "hydraulic.cut_out_pressure must exceed hydraulic.cut_in_pressure by 5 bar"
        );
    }
    if (peak_efficiency(p.pump) > 0.85) {
        throw std::invalid_argument("the pump curves give an efficiency above 85 %");
    }
    if (p.cooling.fan_high < p.cooling.fan_low + 1.0) {
        throw std::invalid_argument("cooling.fan_high must exceed cooling.fan_low by 1 K");
    }
}

}  // namespace forge
