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
  - five same-direction lanes (one 18 m carriageway, no median),
    white edge lines and dashed white lane lines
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

**Not in this milestone** (planned later): multiplayer, leaderboards,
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

## Milestone 02 — AI traffic

Endless traffic across all five same-direction lanes of the merged
carriageway (lane 0 rightmost/slow … lane 4 leftmost/fast — no oncoming
traffic, no central median). A lane-speed gradient (cruising caps rise
from ~77 km/h on the right to ~122 km/h on the left) plus per-type target
speeds make weaving and overtaking the game; buses/trucks stay in the two
rightmost lanes, sports cars favour the left:

- **Seven vehicle types** — sedans, sports cars, hatchbacks, SUVs, pickup
  trucks, buses and heavy trucks — each with its own dimensions, colours,
  wheels/windows/lights and cruising-speed range (trucks/buses slowest,
  sports cars fastest, all slower than the player's top speed). Models are
  merged-geometry and pooled, so spawning allocates nothing.
- **Lane-based AI** in road space (spline arc-length + lateral offset, so
  curves just work): every driver has a rolled character profile
  (aggression, following-gap preference, accel comfort, overtaking
  patience, slow target-speed wander), so no two vehicles drive alike and
  platoons break up naturally. Car-following gaps scale with speed, driver
  caution, vehicle lengths and density; acceleration is jerk-limited and
  brake lights brighten under deceleration.
- **Intelligent overtaking:** a driver stuck behind a slower vehicle past
  their patience checks the lane to the left first (right only if left is
  blocked), gap-checks the destination for the whole manoeuvre against
  relative speeds, changes gradually with indicators, passes, then returns
  toward their preferred lane when clear. Cooldowns/hysteresis prevent
  oscillation, and a change aborts if the destination becomes unsafe
  mid-manoeuvre. Traffic also brakes for a slower player ahead, so crashes
  are avoidable.
- **Endless generation:** vehicles spawn 420–640 m ahead (beyond clear view,
  no pop-in, never in the player's face) in collision-free slots and despawn
  far behind, and spawn checks refuse to complete a solid wall across the
  carriageway. Density is a first-class configuration in
  `src/game/config.ts` (`traffic.presets`): easy = 14 vehicles, large spawn
  and following gaps, gentle lane changes; medium = 26, moderate gaps,
  more overtaking; hard = 38, small gaps, frequent lane changes, wider
  speed spread — still weaveable. `TrafficSystem.setDensity()` applies a
  preset at runtime; the difficulty menu (below) drives it.
- **Difficulty menu:** Easy / Medium / Hard selector on the main menu
  (also in pause, where a change applies to the next run — traffic never
  swaps mid-run). The choice persists in `localStorage`
  (`highway.difficulty.v1`, Medium for new players) and the menu backdrop
  traffic re-populates at the selected density. Scoring is identical on
  every difficulty; instead best score/distance are stored separately
  per difficulty (`src/game/difficulty.ts`), shown in the menu for the
  selected difficulty and on the game-over screen with a NEW BEST badge.
- **Collision:** hitting a traffic vehicle ends the run through the
  existing GAME OVER screen, with the reason shown. Detection is a
  dimension-accurate oriented-box test (slightly forgiving) plus a swept
  road-space interpolation between frames, so high closing speeds at low
  frame rates cannot tunnel through a vehicle. Threading between lanes
  without touching is safe.
- **Near-miss scoring:** passing traffic with <= 1.15 m mirror-to-mirror
  clearance at >= ~25 km/h closing speed (player >= ~80 km/h) awards
  points scaled by closeness and closing speed, once per vehicle per pass,
  with a chaining combo multiplier up to x5 (6 s window). A HUD popup
  shows the award; game-over stats include near-miss count and best combo.
  Rules live in `src/game/NearMissSystem.ts`, tuning in `config.nearMiss`.
- Traffic is kinematic on the spline (no per-car physics bodies) and the
  whole update costs ~0.04–0.07 ms/frame at medium/hard density in Node
  tests, so the 144 FPS desktop feel is preserved.

Traffic code lives in `src/traffic/` (`TrafficSystem`, `TrafficSpawner`,
`TrafficAI`, `LaneManager`, `TrafficCollision`, `VehicleModels`,
`TrafficVehicle`), separate from player physics/scoring/game-over.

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
  traffic/
    TrafficSystem.ts       Pooled traffic orchestration + player collision hook
    TrafficSpawner.ts      Endless spawn/despawn, density presets
    TrafficAI.ts           Car-following, lane changes, braking for player
    LaneManager.ts         Lane layout derived from road config
    TrafficCollision.ts    Oriented-box player/traffic collision
    VehicleModels.ts       7 low-poly traffic vehicle types (merged geometry)
    TrafficVehicle.ts      Pooled vehicle state + spline movement + lights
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
- **Traffic:** done in Milestone 02 (see above), built on
  `RoadSpline.sampleAt(distance, lateralOffset)`.
- **Multiplayer:** simulation state lives in `GameState` as plain data,
  separate from rendering; input is normalised into axes in `InputManager`,
  so remote players' inputs/state can drive additional cars the same way.
- **Mobile:** done — touch controls feed the same `DriveInput`
  (see below).

## Mobile controls

Fully playable on mobile browsers; PC keyboard controls are unchanged.
Touch devices (coarse-pointer detection, not user-agent) automatically get
on-screen controls; Settings (menu or pause) can force them On/Off.

- **Steering buttons:** large hold-to-steer ◀ ▶ buttons with an analog
  ramp in and a smooth return to centre on release. (Tilt/gyro and the
  virtual wheel were removed — buttons are the mobile steering method.)
- **Pedals:** large GAS / BRAKE buttons plus a handbrake button, all
  multitouch (Pointer Events with per-control pointer tracking) so
  steering and pedals work simultaneously; releasing stops input
  immediately, and game over / pause / restart / tab-hide clear all inputs.
- Touch pause + camera buttons; pause menu has reset-to-road and main menu.
- **Mobile performance:** pixel ratio capped at 1.5 and shadow map at
  1024px on mobile-class devices (desktop keeps full quality), safe-area
  insets, portrait rotate hint, no scroll/zoom/pull-refresh during play.
- All sources merge in `InputManager` into the same
  throttle/brake/steer/handbrake axes the vehicle controller consumes.

## Gameplay refinement pass

Game-feel pass over the existing systems (no new features):

- **Camera:** closer, lower chase framing (5.2 m / 2.0 m) with capped
  speed pullback/FOV widening, so the car stays a consistent size;
  smooth frame-rate-independent follow, subtle accel/brake movement,
  restrained high-speed micro-shake and impact shake.
- **Scenery placement:** mountains, trees, rocks and signs are validated
  against the nearest point on the *full* road loop (footprint-aware
  exclusion zone) — geometry can no longer intersect the highway where
  the loop curves back on itself.
- **Handling:** progressive speed-sensitive steering (input ramp +
  curve, lock tightening with speed), yaw inertia, planted grip cap,
  weight-transfer body roll/pitch and suspension settle (visual only;
  one physics authority).
- **Collision severity:** traffic contact is classified minor /
  moderate / heavy from closing speed, penetration and direction.
  Scrapes scrub speed and wobble the car but the run continues;
  heavy impacts (e.g. rear-ending at big closing speed) still end it.
  Per-vehicle cooldowns, camera shake, HUD contact plate and
  synthesised impact sound scale with severity.
- **Traffic spacing:** spawn window caps, all-lane wall rejection,
  staggered candidate scoring, AI anti-wall lane changes and
  abreast-stagger speed offsets — same densities, better gaps.

## Milestone 04 — scoring, difficulty multipliers, progression

- **Difficulty profiles** (`config.traffic.presets`): Easy / Medium /
  Hard each configure traffic count (14/26/38), spawn and following
  gaps, lane-change rate, speed spread, traffic speed factor
  (0.94/1.0/1.07) AND score multiplier (**x1 / x2 / x3**). The
  selector shows cars + multiplier; difficulty changes the actual
  traffic, not just the points.
- **Modular scoring** (`src/game/ScoringSystem.ts`, values in
  `config.scoring`): distance (1 pt/m forward), high-speed bonus
  (above 100 km/h, time-integrated), clean overtakes (25 pts,
  adjacent-lane passes at speed, once per vehicle), near misses
  (existing detection; a near-miss pass counts as an overtake in the
  stats but pays only the near-miss award), and speed streaks
  (hold 140+ km/h, milestone bonus every 5 s). The difficulty
  multiplier is applied in exactly one place, so HUD, popups,
  breakdown and records always agree. Frame-rate independent;
  nothing accrues while paused or after game over.
- **Combo x1–x5:** only near misses raise it; clean overtakes refresh
  its timer; any traffic contact, timeout, or sustained low speed
  resets it. Prominent HUD combo plate with timer bar, plus streak
  indicator, top speed and overtake count in the score panel.
- **Results screen:** score, distance, top/average speed, near
  misses, overtakes, best combo, difficulty + multiplier, per-source
  score breakdown, NEW BEST / NEW OVERALL RECORD badges.
- **Local records** (`src/game/difficulty.ts`, versioned storage):
  highest score, longest distance, highest speed, highest combo,
  lifetime near misses/overtakes/runs, and best per difficulty —
  shown in the menu and on results, surviving refresh. Pre-multiplier
  (v1) bests migrate exactly once: Medium x2, Hard x3, so old records
  keep their value. The records module is the boundary a future
  account/leaderboard layer would sync; no fake leaderboard is shown.

## Suggested next milestone

Sound (engine/wind), more cars to choose from, or online multiplayer.
