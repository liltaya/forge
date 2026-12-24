# Experiment 001: how far does a blocked motor fan reach?

## Question

The coolant pump motor M-401 is one of the smaller machines in the cell. If its
cooling air is blocked, does anything else notice, and how long does it take?

## Method

`examples/scenarios/pump-motor-overheats.json`: two simulated hours from a warm cell,
seed 1. After ten minutes the frame-to-air conductance of M-401 falls by 90 % within
one minute. The same run without the fault is the reference. A reading counts as
changed when its one-minute mean stays more than three sensor standard deviations
away from the reference for 30 s.

```bash
forge run examples/scenarios/pump-motor-overheats.json
```

## Result

| After the fault | What changes | Why |
|---|---|---|
| 2 min | M-401 winding temperature starts to rise | heat has nowhere to go |
| 32 min | M-401 draws slightly more power | hot copper has more resistance |
| 43 min | the motor trips at 155 °C, coolant flow stops | thermal protection |
| 44 min | the die gets hotter | it was losing 5.8 kW to the coolant |
| 44 min | the hydraulic oil gets hotter | same reason, larger heat capacity |
| 52 min | the cooler fan slows down | no warm water arrives any more |
| 57 min | the press starts to pause | the die interlock at 230 °C |
| 57 to 59 min | both robots and the belt change | they wait for the press |

Times closer than a minute cannot be told apart, because one-minute means are
compared.

Over the two hours the cell forged 434 parts instead of 719 (40 % fewer), and used
33.2 Wh per part instead of 27.2, because machines that wait still draw power.

The coolant tank is the only machine whose readings did not change. With no flow,
nothing carries heat to it.

## What surprised

The delay. 43 minutes pass between cause and first consequence outside the pump, and
in that time the only sign is one temperature. A warning at 120 °C comes 21 minutes
after the fault, 22 minutes before the trip. That gap is what a maintenance model has
to work with, so trends matter more than sudden deviations.

## Limits

The delay depends directly on two assumed numbers, the frame's heat capacity
(8 kJ/K) and the share of cooling that survives (10 %). A real motor of this size
could take half or twice as long. This experiment did not vary them.

It also depends on how hard the motor works. With the typical pump data used before the
catalogue fit ([D13](../decisions.md#d13-coolant-pump-fitted-to-a-catalogue)) the shaft
needed 1.1 kW instead of 1.3 kW, the winding started from 77 °C instead of 90 °C, and the
same fault tripped the motor after 63 minutes, with 553 parts forged.
