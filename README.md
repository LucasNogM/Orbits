# Orbits

**Open the simulator: <https://lucasnogm.github.io/Orbits/>**

A static gravity simulator for the browser. It runs full 3D mutually
gravitating bodies in real astronomical units, with no build step and no
server-side code.

## Run locally (optional)

You do not need this if you use the link above. To run the code on your own
machine, clone the repository and serve the folder with any static file
server:

```sh
git clone https://github.com/LucasNogM/Orbits.git
cd Orbits
python -m http.server 8000
```

Then visit <http://localhost:8000>. You can also open `index.html` directly
in a browser.

## Features

- **Real gravity.** Bodies attract each other with Newton's law in three
  dimensions. The integrator is velocity Verlet with an adaptive step.
- **Moons stay put.** Fast moons are integrated in their planet's frame with
  their own smaller step, so a moon is not thrown out of orbit by a coarse
  frame step or by a slow frame rate.
- **Collisions merge bodies.** When two solid bodies touch, they merge into
  one. The merger conserves momentum and volume. The lost orbital energy is
  kept as internal energy and counted in the total energy.
- **Real units.** Masses in solar masses, Earth masses, Jupiter masses or
  kilograms; distances in astronomical units (AU); velocities in km/s;
  time in years. Drawn sizes are not to scale, but collision shapes are.
- **Presets.** Solar System, Solar System (full), Earth and Moon, Binary
  star, Chaos (3 stars), Collapse, and Halley's comet. The full preset has
  the 8 planets, 8 dwarf planets, 19 moons, the main asteroids, 5 comets
  and 600 massless belt particles.
- **Compositions.** Each body type (star, planet, moon, comet, asteroid,
  black hole, custom) has compositions with a color and a mean density.
  You can compute a radius from a mass, or a mass from a radius.
- **Export and import.** Save the whole system to JSON and load it back.
- **Two views.** A top view (x-y) and a side view (x-z) with exaggerated
  height, so inclinations stay readable.

## Controls

| Action | How |
|---|---|
| Start / pause | Play button |
| Step one second of sim time | Step button |
| Reset | Reset button (back to the initial state) |
| Clear | Clear button (remove every body) |
| Time speed | Slider, from 0.1 h/s up to 1000 days/s |
| Pan | Drag on the canvas |
| Zoom | Mouse wheel |
| Select a body | Click it, or click it in the Bodies list |
| Follow a body | Focus button, or click the body in the list |
| Stop following | Click empty space, Fit view, or Center |
| Fit view | Fit view button |
| Center on the system center of mass | Center button |

Clicking a body in the list selects it and centers the camera on it. The
camera then follows the body as it moves. Zoom and pan keep the follow
active. To stop following, click empty space.

Every simulation starts paused, including the presets.

## How it works

- The gravitational constant is `G = 4π² AU³/(M☉·yr²)`, so one solar mass,
  one AU and `2π` give a one-year orbit.
- Massive bodies are integrated with velocity Verlet. The step shrinks for
  close approaches.
- A body bound to a neighbor at least 10 times more massive, with a bound
  osculating orbit, is treated as a satellite. It is recomputed at each
  frame step and integrated in the parent frame, with the parent's own
  acceleration removed. This keeps small moons accurate at any frame rate
  and any time speed.
- Massless particles (the belts) feel gravity but do not pull back. They
  move on their own larger step.
- Shape is an ellipsoid (`a × b × c` in km) with a spin period. Collisions
  test the real ellipsoid surfaces. Rings are drawn from real ring radii,
  inner and outer edges in km and a tilt in degrees.

## Files

| File | Role |
|---|---|
| `index.html` | Page, panels and controls |
| `css/style.css` | Layout and styling |
| `js/physics.js` | Gravity, integrator, collisions, energy |
| `js/presets.js` | Preset systems and body type defaults |
| `js/compositions.js` | Compositions, colors and densities per type |
| `js/render.js` | Top and side views, camera, trails, rings |
| `js/ui.js` | Forms, editor, body list, stats |
| `js/main.js` | App state, frame loop, canvas input |

There is no package manager and no build step. The scripts are plain
browser scripts that share globals (`OrbitalPhysics`, `OrbitalPresets`,
`OrbitalCompositions`, `OrbitalRenderer`, `OrbitalUI`, `OrbitalApp`).

## Deploy

This repository is published with GitHub Pages from the `main` branch, root
folder, at <https://lucasnogm.github.io/Orbits/>. Push to `main` to update
the live site. The folder is a plain static site, so any other static host
also works.

## Notes

- Drawn body sizes are not to scale. Only visibility decides the drawing
  radius; collisions use the true shape.
- At very high time speeds the simulation keeps the selected speed when
  it can, but it caps the work per frame to keep the page responsive.
- Bodies only leave orbit when the physics does that. A long-period comet
  that looks like a straight line is on the far leg of a very stretched
  orbit, not escaping.
