# Engineering models

Every model is a textbook simplification. The coolant pump follows a manufacturer's
catalogue; all other parameters are typical for the size of the equipment. None of this
should be used to design, size or control a real machine.

## The plant

Warm aluminium billets arrive on a belt. Robot R-201 loads each one into a hydraulic
press, the press forges it, and robot R-202 puts it back on the belt. A coolant loop
removes heat from the die, the hydraulic oil and the largest motor.

| Tag | Equipment | Modelled |
|---|---|---|
| CV-101 | Belt conveyor, 0.75 kW motor M-101 | motor, gearbox, belt friction, billets on the belt |
| R-201, R-202 | Robot arms | cycle, tool-point motion, electrical power |
| PR-301 | Hydraulic press | stroke sequence, oil demand, die temperature |
| HPU-301 | Hydraulic power unit, 15 kW motor M-301 | motor, pump, accumulator, leakage, oil temperature |
| P-401 | Coolant pump, 1.5 kW motor M-401 | motor, pump curves, loop flow, suction head, cavitation |
| CT-401 | Dry cooler with a variable-speed fan | heat rejection, fan power |
| T-401 | Coolant tank | bulk temperature |

Every machine depends on another: without coolant the oil gets hot, hot oil leaks more,
leakage loads the hydraulic motor, and a hot die stops the press, which backs billets up
on the belt. Cabinets, barriers, columns and secondary pipework are scenery without a
model.

## Conventions

Units are SI inside the engine, with temperatures in degrees Celsius because only
differences enter the equations (the vapour-pressure formula is written for
Celsius). Conversion to display units happens in one place, `engine/src/sensors.cpp`.

| Section | Source file |
|---|---|
| [Motors](#induction-motors) | `models/motor.hpp` |
| [Coolant loop](#coolant-pump-and-loop) | `models/pump.hpp` |
| [Heat exchangers](#heat-exchangers) | `models/heat_exchanger.hpp` |
| [Hydraulic unit](#hydraulic-unit) | `models/hydraulics.hpp` |
| [Conveyor](#conveyor), [press and robots](#press-and-robots) | `plant.cpp`, `models/robot.hpp` |
| [Bearings and vibration](#bearings-and-vibration) | `models/bearing.hpp`, `models/vibration.hpp` |
| [Sensors](#sensors) | `sensors.cpp` |
| [Energy audit](#energy-audit) | `plant.cpp` |

## Induction motors

Three motors: M-101 (0.75 kW), M-301 (15 kW), M-401 (1.5 kW), each on a
variable-frequency drive.

Torque follows the Kloss formula. With constant V/f its shape depends only on the
absolute slip speed $s = \omega_s - \omega$:

$$T = \frac{2 T_b\, s\, s_b}{s^2 + s_b^2}, \qquad
s_b = s_r \left(b + \sqrt{b^2 - 1}\right)$$

where $b$ is breakdown over rated torque and $s_r$ the rated slip.

The rotor current of the same equivalent circuit is proportional to
$s / \sqrt{1 + (s/s_b)^2}$. Normalised to 1 at rated slip and combined with the
magnetising current $i_0$ it gives the stator current:

$$i^2 = i_0^2 + (1 - i_0^2)\, \frac{s^2}{s_r^2}\, \frac{1 + s_r^2/s_b^2}{1 + s^2/s_b^2}$$

Losses are stator copper $P_s i^2 [1 + 0.00323(\theta_w - 75)]$ (the handbook
coefficient 0.00393 belongs to 20 °C and becomes 0.00323 at 75 °C), rotor copper $T s$,
iron loss proportional to $f^{1.5}$, and friction. Electrical power is
$T\omega_s + P_{stator} + P_{iron}$, so power in equals shaft power plus losses by
construction.

Two thermal nodes, winding and frame:

$$C_w \dot\theta_w = P_{stator} + T s - G_{wf}(\theta_w - \theta_f)$$
$$C_f \dot\theta_f = P_{iron} + T_{fr}\omega + G_{wf}(\theta_w - \theta_f) - G_{fa}(\omega)(\theta_f - \theta_a) - \dot Q_{jacket}$$

$G_{fa}$ falls to 35 % when the shaft-mounted fan stops. A motor trips at 155 °C
(insulation class F) and stays off until it is reset.

**Assumptions and limits.** Electrical transients are ignored, so there is no
inrush peak shorter than a few milliseconds. Kloss neglects stator resistance, which
is optimistic below about 20 % speed. Speed is limited to rated frequency, because
above it a real drive runs out of voltage. Drive losses are not modelled, and neither
is an electronic overload trip: a jammed belt motor runs at 1.7 times rated current
for over ten minutes here, where a real drive would stop it much sooner. Real
windings have hot spots above the average that this model reports. A motor that ramps
down returns energy, about 200 J per stop for M-301, and its meter credits it. A real
drive without a brake chopper would turn it into heat.

The drive frequency changes at the start of a step and stays constant within it, while
readings are taken at the end. During a ramp the sampled power is therefore too high, by
up to 150 W for M-301 at the 2 ms step. The energy meters integrate over the step and
are not affected.

## Coolant pump and loop

Head and shaft power at speed ratio $n = \omega/\omega_r$, from the affinity laws:

$$H = H_0 n^2 - k_h Q|Q|, \qquad P = P_0 n^3 + k_p n^2 Q$$

The water in the pipes has inertia:

$$\frac{\rho L}{A}\dot Q = \rho g\left[H - (R + R_s) Q|Q|\right]$$

so the steady flow is $Q = n\sqrt{H_0/(k_h + R + R_s)}$, which the tests check.

Cavitation starts when the margin between available and required suction head is
used up:

$$NPSH_a = \frac{p_{atm} - p_v(\theta)}{\rho g} + z - R_s Q^2, \qquad
NPSH_r = c_0 n^2 + c_1 \frac{Q^3}{n}$$

$p_v$ is the Antoine equation for water. A smooth intensity runs from 0 at a margin
of 0.5 m to 1 at -1.5 m. It removes up to 35 % of the head and adds broadband
vibration. Below one metre of available suction head the flow chokes. If a blockage
closes faster than the water can stop, the column separates: the loss in the suction
pipe ends where the pressure at the inlet reaches $p_v$.

**The pump is a real one.** The curves are fitted to a Pedrollo CP 160B, a 1.5 kW
end-suction pump, at 60 Hz and 3450 1/min (Pedrollo, General Catalogue 60 Hz, pages
73 and 74). `experiments/pump_fit.py` holds the catalogue points and does the fit, and
the engine tests compare the model with every point.

| Curve | Catalogue gives | Points | Largest error of the model |
|---|---|---|---|
| Head | a table, rounded to 0.5 m | 9, from 0 to 220 L/min | 0.83 m |
| Shaft power | a curve, read by eye to about 0.03 kW | 5 | 48 W |
| Required suction head | a curve, read by eye to about 0.15 m | 8 | 0.18 m |
| Best efficiency | 57 % for the best size | 1 | model 56 % at 172 L/min |

A third term in the head curve would lower its error to 0.57 m, and a third term in
the power curve to 22 W. Both gains are smaller than the rounding and reading errors,
so the two-term curves stay. The suction head is different: the catalogue curve rises
with the cube of the flow, and a square would be off by 0.6 m.

The loop resistance is not from a catalogue. It is chosen so that this pump delivers
2 L/s in the cell. There the motor is not fully loaded and turns 1.3 % faster than the
3450 1/min of the catalogue, so at the working point head and shaft power lie about
3 % above the printed curves. The affinity laws carry the curves to that speed.

**Assumptions and limits.** A catalogue curve is the manufacturer's statement with a
tolerance (EN ISO 9906 Grade 3B), not a measurement of one pump. The intensity curve
and the 35 % are engineering judgement, not a correlation. The coolant is treated as
water with constant density. Shaft power is not reduced by cavitation. Erosion of the impeller is not
modelled, and boiling is not either: results with coolant above about 95 °C mean
nothing.

## Heat exchangers

All use the effectiveness-NTU method in counter-flow form:

$$\varepsilon = \frac{1 - e^{-NTU(1 - C_r)}}{1 - C_r e^{-NTU(1 - C_r)}}, \qquad
\dot Q = \varepsilon\, C_{min}(\theta_{h,in} - \theta_{c,in})$$

The die and the motor jacket are single-temperature bodies, the limit $C_r = 0$.
Water-side conductance scales with flow to the power 0.8 (Dittus-Boelter), air-side
with fan speed to the power 0.6.

The coolant leaves the tank, picks up the pump losses, splits over the oil cooler
(40 %), die (45 %) and motor jacket (15 %), mixes, passes the dry cooler and returns
to the tank. The tank is one well-mixed node. The fan speed follows the tank
temperature between 24 and 34 °C.

**Assumptions and limits.** The exchangers react instantly; only the tank, oil, die
and motor frames store heat. The split between branches is fixed, although in a real
loop it would shift with their resistances. Temperature rises along the loop are
divided by at least 5 % of the nominal flow, so they stay finite in a stopped loop. A dry cooler is closer to cross-flow,
which would give a few per cent less heat at the same conductance. The reported
outlet temperature means little when the flow has almost stopped.

## Hydraulic unit

A fixed-displacement pump charges a gas accumulator through an unloading valve: it
loads at 160 bar and unloads at 200 bar.

$$p = p_0 \left(\frac{V_0}{V_0 - V}\right)^{\kappa}, \qquad
\dot V = \eta_v D \omega \cdot [\text{loaded}] - Q_{press} - Q_{leak}$$

Leakage is laminar, so it is proportional to pressure and to fluidity, which grows
with temperature: $Q_{leak} = k_l\, p\, e^{0.02(\theta - 45)}$. This closes a loop
that matters: hot oil leaks more, leaking makes heat, and heat makes the oil hotter.

Everything the pump shaft delivers that is not stored in the gas or used for forming
heats the oil. Of the hydraulic work in the pressing phase 55 % counts as forming work
and stays in the billet as heat, about 10 K. Closing and opening move the ram through
air. The return flow of the pump carries the oil through its cooler, so the cooler
stops working when the motor stops. Near standstill the pump torque fades with
$\tanh(\omega / 4)$, for the same reason as on the belt, and the bladder closes the
outlet over the last 0.1 L of oil.

**Assumptions and limits.** Pressures are absolute and used as pressure differences,
an error of 1 bar in 180. The gas is polytropic with a fixed exponent of 1.2 and
exchanges no heat. Valve switching is instantaneous, so there is no pressure spike.

## Conveyor

$$F = \left[\mu (m_{belt} + m_{billets}) g + F_0 + F_{jam}\right]
\tanh\frac{v}{0.02\,\text{m/s}}, \qquad
T = \frac{F r}{N \eta_g}$$

The hyperbolic tangent replaces the jump of Coulomb friction at zero speed, which an
explicit integrator cannot follow. The reflected inertia is that of the default belt
without billets, whatever `conveyor.belt_mass` is set to.

A billet arrives every feed interval. If the start of the belt is occupied or the belt
stands still, that billet is refused and counted, and the next one comes an interval
later.

**Assumptions and limits.** No belt stretch, no slip on the drum, no static friction
peak. Billets queue at the pick stop and behind each other without pushing.

## Press and robots

The press runs a fixed sequence: closing 1.0 s, pressing 1.0 s, dwell 1.2 s, opening
1.0 s. A stroke starts only with a billet in the die, robot R-201 clear, at least
140 bar, a die below 230 °C and oil below 80 °C. While clamped, the billet gives heat
to the die through a constant contact conductance.

Each robot moves its tool point on a minimum-jerk (quintic) path between fixed
points. Its electrical power is that of a 22 kg point mass on that path plus 320 W
standing power; braking returns nothing.

The bottleneck at high demand is the die area: release 0.4 s, clear 0.8 s, press
4.2 s, unload 2.0 s and insert 0.9 s, together 8.3 s or 434 parts per hour.

**Assumptions and limits.** The die is colder than in practice. Aluminium is normally
forged in heated dies of [250 to 300 °C](https://newequipment.com/home/article/21922184/optimized-concept-for-forging-aluminum),
while this die is water-cooled and settles near 160 °C with an interlock at 230 °C. It
was chosen so that the die depends on the coolant loop. Metal flow, tonnage and die
wear are not modelled. Joint
angles are computed in the browser for the picture and have no effect on power.

## Bearings and vibration

Damage follows the basic rating life of ISO 281 with linear accumulation:

$$L_{10} = 10^6 \left(\frac{C}{P}\right)^3 \text{revolutions}, \qquad
\dot D = \frac{\ln 5}{4}\,\frac{\omega}{2\pi L_{10}}\, 2^{\max(0,\,(\theta_f - 70)/15)}\,(1 + 4D)$$

The temperature factor is the usual rule for grease life. The last factor makes
damage accelerate; its value 4 is a guess, and $\ln 5 / 4$ in front makes a cool
bearing reach $D = 1$ exactly at $L_{10}$. The share of the rating life that is behind a
bearing is therefore $\ln(1 + 4D)/\ln 5$, which is what the interface shows. $P$ is the
radial load plus the rotating force of the unbalance $U\omega^2$; at full severity that
fault shortens the life of the M-301 bearing by a quarter. A worn bearing also has
$1 + 8D^2$ times the friction. `ageing` multiplies this rate, because
the lives are 25,000 to 30,000 hours and nobody will watch that long.

Vibration velocity is the root of the sum of squares of four sources:

- unbalance: exact steady response of a mass on spring and damper,
  $X = \dfrac{U}{M}\dfrac{r^2}{\sqrt{(1-r^2)^2 + (2\zeta r)^2}}$
- bearing damage: $7\,D^{1.5}$ mm/s at rated speed
- cavitation: up to 5.5 mm/s at rated speed
- a constant floor for everything else

For spectra the engine also synthesises a waveform with the same RMS values: a sine
at shaft speed, decaying bursts of a housing mode at the ball-pass frequency of the
outer race, and white noise.

**Assumptions and limits.** The bearing and cavitation levels are chosen to cross
the zone limits of ISO 10816-1 class I at a believable severity. They are signal
models and cannot predict the vibration of a machine. $L_{10}$ is the life that 90 %
of bearings exceed, so damage of 1 is not a predicted failure time.

## Sensors

A reading is the model value plus Gaussian noise plus drift, rounded to the
instrument's resolution. When the link is down the reading is missing. Noise is a
function of seed, signal and sample number and not of a generator state, so a run
with a fault sees the same noise as the run without it.

## Faults

Faults change physical parameters. They never write to an output.

| Fault | What changes at full severity |
|---|---|
| Motor cooling blocked | frame-to-air and jacket conductance x 0.1 |
| Bearing wear | damage rises by the severity over the ramp |
| Rotor unbalance | residual unbalance x 25 |
| Cooler fan failure | fan speed 0, air side falls to natural convection |
| Pump suction blockage | suction resistance x 25 |
| Conveyor obstruction | 3000 N extra drag |
| Internal hydraulic leak | leakage x 8 |
| Sensor drift | offset on one reading, physics untouched |
| Communication loss | readings of one machine missing, physics untouched |

High energy use and high vibration are results of the leak, unbalance or bearing wear,
so they are not faults of their own.

## Energy audit

Each flow of energy is integrated together with the state. At any time

$$E_{electrical} + Q_{billets} - W_{forming} - Q_{ambient} = \Delta E_{stored}$$

must hold, where stored energy covers rotors, the moving water, the gas, and the
heat in windings, frames, oil, die and tank. It is computed from the state and not from
the flows, so the sum can fail. The overview shows the difference as a fraction of the
energy that went in, and the energy screen lists it as not accounted for. A correct sum does not prove that a model is
right, only that nothing is created, lost or counted twice.
