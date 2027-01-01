# HIGHWAY — 3D Driving Simulator

A browser-based 3D highway driving game inspired by Assetto Corsa *No Hesi*:
fast, flowing highway driving through a polished stylised low-poly world —
faceted mountains, pine forests, rolling green hills, bright blue sky.
The visual style follows the reference images in `docs/reference/`.

**Stack:** Three.js (3D) · TypeScript (game logic) · Vite (dev/build) ·
Rapier.js (physics) · React (menus/HUD)

## Milestone 01 — what's included

- A long, smooth, curved highway (a closed loop of roughly 3.0 km, so you can
  drive forever) built from a spline, with:
  - asphalt with a speckled texture and tyre-polish bands
  - double yellow centre line, white edge lines and lane dashes
  - metal guardrails with posts and red/white reflectors
  - chevron curve signs and speed-limit signs
- Faceted low-poly environment: grey/tan mountains with pale peaks, rolling
  green hills, ~1,100 pine trees, ~380 rounded faceted trees, rocks and
  grass tufts — all instanced for performance
- Bright daylight: gradient sky with sun glow, fluffy low-poly clouds,
  warm directional sunlight with soft shadows that follow the car,
  hemisphere fill light, distance fog and ACES tone mapping
- A stylised red sports coupe (extruded body profile, glass cabin, spoiler,
  lights, mirrors, exhausts) with spinning wheels and steering front wheels
- Arcade-but-weighty keyboard driving on a real Rapier physics body
  (120 Hz substeps, ground-detection raycasts, gravity when airborne):
  smooth pedals, speed-sensitive steering, subtle body roll/pitch,
  handbrake slides, guardrail collision and scrape slowdown
- Road-boundary game over: leave the highway or hit the guardrail hard and
  the run ends with a GAME OVER screen (final score, distance, max speed,
  Restart / Main menu). Score = 1 pt per metre + high-speed bonus, shown
  live in the HUD
- Smooth third-person chase camera with speed-aware field of view
  (plus a simple hood camera on `C`)
- React start overlay + HUD with speedometer (km/h), gear indicator and FPS

**Not in this milestone** (planned later): traffic, multiplayer, leaderboards,
car customisation, cockpit interior, touch controls.

## Milestone 01.5 — visual polish

Environment and vehicle presentation pass (physics, boundary, scoring and
game over unchanged): three mountain variants plus a distant blue-grey
range for atmospheric depth, three pine variants with clustered forest
distribution, bushes and boulders, natural (non-lime) grass palette,
balanced sunlight/hemisphere/exposure, texel-snapped soft shadows,
image-based lighting for paint/glass/metal, richer asphalt with tyre-wear
bands, two-tone shoulders, W-beam guardrails, reflective-feel markings,
two cloud variants with shaded undersides, and a detailed coupe (clearcoat
paint, glasshouse pillars, segmented lights, split-spoke wheels with brake
discs/calipers).

## How to run it

You need [Node.js](https://nodejs.org) installed (the LTS version). Then, in
a terminal opened inside this project folder:

```bash
npm install     # first time only — downloads the libraries
npm run dev     # starts the game for development
```

Vite prints a local address (usually `http://localhost:5173`). Open it in
your browser, click **Start driving**, and drive with the keyboard.

To make an optimised production build:

```bash
npm run build   # type-checks, then builds into dist/
npm run preview # serves that build locally to try it
```

Tip: adding `?demo=1` to the URL auto-starts the game and accelerates on its
own — handy for screenshots and quick visual checks.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake, then reverse |
| `A` / `D` or `←` / `→` | Steer |
| `Space` | Handbrake |
| `C` | Switch camera (chase / hood) |
| `R` | Reset car to the road |
| `Esc` / `P` | Pause |

## Project structure

```
src/
  main.tsx                 React entry point
  App.tsx                  React shell: canvas container + HUD state
  styles.css               HUD / overlay styling
  game/
    Game.ts                Orchestration: game loop, fixed-step physics, HUD bridge
    GameState.ts           Plain-data simulation state (multiplayer-ready)
    config.ts              All tuning values + colour palette in one place
  rendering/
    Renderer.ts            WebGL renderer, tone mapping, resize handling
  environment/
    Environment.ts         Assembles sky + terrain + highway + vegetation
    RoadSpline.ts          Highway centre line + road sampling API
    Highway.ts             Asphalt, markings, guardrails, signs, colliders
    Terrain.ts             Hills + faceted mountains, height function
    Vegetation.ts          Instanced pines, round trees, rocks, grass
    Sky.ts                 Sky dome shader, clouds, sun + shadows, fog
  vehicle/
    CarModel.ts            The placeholder coupe (geometry + wheel animation)
    VehicleController.ts   Driving feel: steering, speed, body motion
  physics/
    PhysicsWorld.ts        Rapier world wrapper (car body, static colliders)
  input/
    InputManager.ts        Keyboard → normalised driving axes
  camera/
    CameraRig.ts           Chase + hood camera modes, speed-aware FOV
  ui/
    Hud.tsx                Speedometer, gear, FPS
    StartOverlay.tsx       Title / pause menu
  utils/
    math.ts                clamp/lerp/angle helpers
    random.ts              Seeded RNG + value noise (same world every load)
    geometry.ts            Painted/merged geometry + ribbon builders
docs/
  reference/               The two style-reference images
  screenshots/             Milestone screenshots
```

### Which file controls what

- **Car speed/handling:** `src/game/config.ts` (numbers) and
  `src/vehicle/VehicleController.ts` (behaviour)
- **Road shape:** control points in `src/environment/RoadSpline.ts`;
  road width/markings in `config.ts` + `src/environment/Highway.ts`
- **Colours/look:** `PALETTE` in `config.ts`, lighting in
  `src/environment/Sky.ts`, tone mapping in `src/rendering/Renderer.ts`
- **Trees/mountains density:** counts in `config.ts`, placement in
  `Vegetation.ts` / `Terrain.ts`
- **Camera feel:** `src/camera/CameraRig.ts`
- **Menus/HUD:** `src/ui/` + `src/styles.css`

## Design decisions worth knowing

**Physics.** Rapier is genuinely integrated: the car is a dynamic rigid body
with a cuboid collider, the road deck and guardrails are static colliders,
and the world steps at a fixed 60 Hz. For Milestone 01 the controller drives
the body by setting its velocity each step (arcade control) rather than
simulating engine/tyre forces — this keeps handling predictable while
collisions stay physical. **Upgrade path:** replace the velocity control in
`VehicleController` with raycast wheels + suspension forces on the same
rigid body; nothing else needs to change.

**Ambient occlusion.** A full SSAO post-processing pass is expensive on
phone GPUs, so AO is baked instead: terrain vertex colours darken valleys
and sun-averted facets, and soft blob shadows sit under trees and the car.
Combined with PCF soft shadows this gives the grounded look at almost no
frame cost. SSAO can be added later as a quality setting on desktop.

**Performance.** Trees, rocks, posts, dashes and mountains are all
`InstancedMesh` (thousands of objects, a handful of draw calls). Pixel ratio
is capped at 1.75, the 2048px shadow camera follows the car instead of
covering the whole map, and fog hides the far distance. The world is
generated from a seeded RNG, so it looks identical on every load.

## Prepared for future milestones

- **Cockpit camera:** `CameraRig` already switches modes (`chase`, `hood`);
  a first-person cockpit mode is one more branch plus an interior model.
- **Real vehicle physics:** see the upgrade path above.
- **Traffic:** `RoadSpline.sampleAt(distance, lateralOffset)` gives any
  system a position/heading on a lane; traffic cars can spawn and drive
  along the spline, and `nearestSample()` maps world positions back to
  road coordinates.
- **Multiplayer:** simulation state lives in `GameState` as plain data,
  separate from rendering; input is normalised into axes in `InputManager`,
  so remote players' inputs/state can drive additional cars the same way.
- **Mobile:** input axes are device-agnostic, so touch pedals/steering can
  feed the same `DriveInput` without touching the vehicle code.

## Suggested next milestone (Milestone 02)

Traffic cars driving the highway (lane following + simple avoidance) and a
near-miss/combo scoring system — the core No Hesi gameplay loop — plus
touch controls so it plays on phones.
