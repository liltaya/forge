# Design system

## Idea

The interface follows the rule used in control rooms (ISA-101, high-performance
HMI): normal is grey. Colour means "look here". A healthy cell is almost
monochrome, so one amber tag is visible from across the room.

That rule decides most questions:

- Running equipment is not green. It has no status colour at all.
- Cyan marks only what the person selected or can act on.
- Amber is a warning, red is an alarm, and both also carry a shape.
- The 3D scene uses material colours that stay out of the way of amber and red.

## Colour

| Token | Value | Use |
|---|---|---|
| `--page` | `#0e1012` | behind everything |
| `--panel` | `#15181b` | panels, chart surface |
| `--raised` | `#1c2024` | rows under the pointer, inputs |
| `--control` | `#272d32` | buttons |
| `--line` | `#2b3137` | hairlines |
| `--line-strong` | `#444d55` | control borders, axis |
| `--ink` | `#e8ecee` | values, headings |
| `--ink-2` | `#b0b9bf` | text |
| `--mute` | `#8a949b` | units, axis labels |
| `--cyan` | `#3cc8ea` | selection, focus, primary action |
| `--amber` | `#f0a63a` | warning, with a triangle |
| `--red` | `#ff6257` | alarm, with a filled square |

Series colours, in fixed order: `#24a5c6`, `#c9774a`, `#9a7bea`, `#6aa84f`. The
set passes the lightness, chroma, contrast and colour-vision checks on `--panel`
(worst adjacent difference 17.7 for deuteranopia, 7.7 for tritanopia). At most four
signals share a chart, and each line is also labelled at its end.

Temperature is one ramp from graphite through copper to pale yellow, always shown
with its scale.

## Type

The same two families as my portfolio site, so the projects read as one body of
work.

- **Big Shoulders** for the wordmark, screen titles and equipment tags. It comes
  from Chicago's industrial signage. It has no tabular figures, so it never carries
  a live number.
- **Instrument Sans** for everything else. Readings use its tabular figures, and
  dense tables use its condensed width axis.

Sizes: 11, 12, 13, 15, 20, 28 and 44 px. Sentence case everywhere. Units follow the
value in the muted ink.

## Layout

One screen, no page scroll on desktop. Panels are divided by hairlines, not boxed
as cards. Radius is 2 px on controls and 0 on panels. Spacing is a multiple of
4 px.

```
top bar      screens | session clock | run, step, speed
left         equipment list with state          232 px, collapsible
centre       3D view, readings under it
right        selected machine, readings, faults 320 px
bottom       event timeline
```

Under 1100 px wide the right panel moves below the view. Under 760 px the list
collapses to icons.

## 3D

- One light rig, one tone-mapping setting, shared materials.
- Every moving part reads the engine. Shafts are drawn at 1/20 of their true speed,
  because 30 turns a second cannot be shown at 60 frames a second.
- Tags are drawn like instrument bubbles on a piping drawing: letters over number.
- Anything without a model behind it (cabinets, trays, barriers) is scenery and
  cannot be selected.

## Honesty in the interface

- Readings are called "simulated readings". True model values appear only in the
  scenario laboratory and are labelled as such.
- A missing reading is shown as "no data", never as the last value or zero.
- Predictions will have their own label and an interval (stage 2).
