/**
 * Central tuning values for Milestone 01.
 * Change colours, road size, car performance and quality settings here
 * instead of hunting through the individual systems.
 */
const LANE_COUNT = 5;
const LANE_WIDTH = 3.6;
const ROAD_WIDTH = LANE_COUNT * LANE_WIDTH; // 18 m, one carriageway

export const CONFIG = {
  title: 'HIGHWAY',
  subtitle: 'No Hesi style five-lane highway driving',

  road: {
    /** Five parallel lanes, ALL travelling in the same direction
     *  (merged No Hesi carriageway — no opposing traffic, no median).
     *  Lane index 0 is the rightmost (slow) lane at lateral -7.2,
     *  lane 4 the leftmost (fast) lane at +7.2. Lateral + = left. */
    laneCount: LANE_COUNT,
    laneWidth: LANE_WIDTH,
    /** Total asphalt width in metres (laneCount × laneWidth). */
    width: ROAD_WIDTH,
    /** Lane the player starts / restarts in (second from right). */
    startLaneIndex: 1,
    /** Lateral offset of the guardrails from the centre line. */
    guardrailOffset: ROAD_WIDTH / 2 + 0.4,
    /**
     * Playable boundary: |lateral offset| of the car centre beyond which it
     * has left the highway (asphalt edge is at width/2 = 9). Crossing it —
     * or hitting the guardrail hard — ends the run. Derived from the same
     * width the asphalt ribbon is built with, so rendering, colliders and
     * boundary detection can never disagree.
     */
    boundaryOffset: ROAD_WIDTH / 2 + 0.05,
    /** |lateral| where the car body reaches the guardrail (rail - half width). */
    railContactOffset: ROAD_WIDTH / 2 - 0.95,
    /** Lateral speed (m/s) into the rail that counts as a crash. */
    crashLateralSpeed: 3.8,
    /** Number of spline samples used for geometry + gameplay queries. */
    samples: 1400,
  },

  car: {
    maxSpeedMs: 58, // ~209 km/h
    maxReverseMs: 12,
    engineAccel: 14.5,
    brakeDecel: 22,
    reverseAccel: 9,
    handbrakeDecel: 17,
    dragCoefficient: 0.0013,
    rollingResistance: 0.35,
    wheelBase: 2.7,
    /** Steering lock (radians) at a standstill / at top speed. */
    steerLockLowSpeed: 0.55,
    steerLockHighSpeed: 0.105,
    paintColour: 0xa81e18,
  },

  camera: {
    // Close, low chase framing. Speed effects are deliberately small:
    // the old +1.6 m pullback and 62->74 FOV widening shrank the car
    // exactly when driving got fast. Now distance/FOV barely move.
    baseFov: 60,
    maxFov: 66,
    chaseDistance: 5.2,
    chaseHeight: 2.0,
    /** Extra follow distance / height at top speed (capped, subtle). */
    speedPullback: 0.35,
    speedRise: 0.15,
    /**
     * Hood camera mount, in car-local metres (front of car is +Z, nose
     * at z≈2.3, cabin front at z≈1.18, bonnet top y≈0.73–0.84, bonnet
     * vents spanning z≈1.1–1.8): at the top of the windshield, high
     * enough that the vents fall below the frame and the bonnet is
     * only a strip along the bottom edge. The old mount (z=0.1,
     * y=1.28) sat inside the glass cabin under the roof; lower mounts
     * (z=1.15–1.3, y=1.05–1.22) put the vents huge in the foreground.
     */
    hoodForward: 1.0,
    hoodHeight: 1.34,
    /** Height of the hood camera's look target 30 m ahead: ~2.6°
     * downward pitch so the road fills the frame and the bonnet
     * strip sits at the bottom edge. */
    hoodLookHeight: 0.0,
  },

  rendering: {
    maxPixelRatio: 2,
    /** Mobile caps: phones have very high DPR; rendering at full DPR
     *  wastes GPU for no visible gain on a small screen. */
    mobileMaxPixelRatio: 1.5,
    shadowMapSize: 2048,
    mobileShadowMapSize: 1024,
    /** Half-extent (m) of the shadow camera box that follows the car. */
    shadowExtent: 58,
    fogNear: 200,
    fogFar: 1150,
  },

  traffic: {
    /**
     * Default density preset for a brand-new player. The difficulty
     * menu (src/game/difficulty.ts) overrides this with the player's
     * saved Easy/Medium/Hard choice via TrafficSystem.setDensity.
     */
    density: 'medium' as 'easy' | 'medium' | 'hard',
    /**
     * First-class density configurations behind the difficulty menu.
     * Each preset tunes more than the vehicle count:
     *  - targetCount: pooled vehicles kept active around the player
     *  - spawnGapMargin: extra metres required around a spawn slot
     *    (bigger = airier, more predictable spacing)
     *  - followGapMultiplier: scales AI desired following distance
     *  - laneChangeRate: scales how eagerly AI overtakes / drifts lanes
     *  - speedSpread: widens/narrows target-speed distribution around
     *    each type's midpoint (less predictable closing speeds)
     * Easy = light traffic, large gaps, easy overtakes. Hard = heavy
     * traffic, small gaps, frequent lane changes — but spawn wall-checks
     * always leave a weaveable gap, so hard stays fair.
     */
    presets: {
      easy: {
        targetCount: 14, spawnGapMargin: 30, followGapMultiplier: 1.3,
        laneChangeRate: 0.55, speedSpread: 0.75,
        scoreMultiplier: 1, trafficSpeedFactor: 0.94,
      },
      medium: {
        targetCount: 26, spawnGapMargin: 19, followGapMultiplier: 1.0,
        laneChangeRate: 1.0, speedSpread: 1.0,
        scoreMultiplier: 2, trafficSpeedFactor: 1.0,
      },
      hard: {
        targetCount: 38, spawnGapMargin: 13, followGapMultiplier: 0.78,
        laneChangeRate: 1.5, speedSpread: 1.18,
        scoreMultiplier: 3, trafficSpeedFactor: 1.07,
      },
    },
    /** Hard cap on pooled traffic vehicles (mobile performance guard). */
    maxVehicles: 38,
    /** Spawn window ahead of the player (m): far enough to avoid pop-in
     *  (fog starts at 200 m), close enough to keep the pool small. */
    spawnAheadMin: 420,
    spawnAheadMax: 640,
    /** Initial traffic is spread over this window ahead at run start. */
    initialAheadMin: 90,
    initialAheadMax: 620,
    /** Despawn when this far behind / ahead of the player (m). */
    despawnBehind: 220,
    despawnAhead: 820,
    /** Never spawn closer than this ahead of the player (m). */
    minSpawnGapFromPlayer: 70,
  },

  /**
   * Near-miss scoring (see src/game/NearMissSystem.ts for the rules):
   * reward close, fast passes through traffic — the No Hesi loop.
   */
  /**
   * Milestone 04 scoring (see src/game/ScoringSystem.ts). All values
   * are BASE points; the difficulty score multiplier (easy x1,
   * medium x2, hard x3, in traffic.presets) is applied in exactly
   * one place inside ScoringSystem, so HUD, popups, breakdown and
   * records always agree.
   */
  scoring: {
    /** Base points per metre of forward travel. */
    distancePointsPerMetre: 1,
    /** High-speed bonus starts above this speed (km/h)... */
    speedBonusThresholdKmh: 100,
    /** ...earning this many base points per second per km/h above it
     *  (at 195 km/h: ~57 pts/s on top of distance points). */
    speedBonusPerKmhSecond: 0.6,
    /** Clean overtake base points (near-miss passes earn the larger
     *  near-miss award instead — never both for one pass). */
    overtakePoints: 25,
    /** Overtake needs at least this player speed (m/s ≈ 60 km/h)... */
    overtakeMinPlayerSpeedMs: 16.7,
    /** ...this closing speed (m/s ≈ 11 km/h)... */
    overtakeMinRelativeSpeedMs: 3,
    /** ...and a pass within this centre-to-centre lateral distance
     *  (m): adjacent-lane passes (3.6 m) count, two lanes away
     *  (7.2 m) do not. */
    overtakeMaxLateralM: 5.4,
    /** Driving streak: hold at least this speed (km/h)... */
    streakSpeedKmh: 140,
    /** ...dropping below this (km/h) breaks it (hysteresis)... */
    streakBreakKmh: 125,
    /** ...for this many seconds per milestone... */
    streakMilestoneSeconds: 5,
    /** ...worth this many base points, +25 per consecutive milestone
     *  (50, 75, 100, ... capped at streakMaxMilestonePoints). */
    streakBasePoints: 50,
    streakMaxMilestonePoints: 125,
    /** Combo also resets after this long below near-miss speed. */
    comboLowSpeedResetSeconds: 2,
    /** A clean overtake refreshes the combo timer to at least this
     *  many seconds (only near misses raise the multiplier). */
    comboOvertakeRefreshSeconds: 3,
  },

  nearMiss: {
    /** Max mirror-to-mirror lateral clearance (m) that still counts. */
    maxClearanceM: 1.15,
    /** Minimum closing speed (m/s ≈ 25 km/h) — slow passes don't count. */
    minRelativeSpeedMs: 7,
    /** Minimum player speed (m/s ≈ 80 km/h) to earn a near miss. */
    minPlayerSpeedMs: 22,
    /** Seconds between near misses that still chain the combo. */
    comboWindowSeconds: 6,
    /** Combo multiplier cap (x1 .. x5). */
    maxCombo: 5,
  },

  world: {
    terrainSize: 1900,
    terrainSegments: 256,
    pineCount: 1100,
    roundTreeCount: 380,
    rockCount: 260,
    grassTuftCount: 1400,
    mountainCount: 56,
    cloudCount: 56,
  },
} as const;

/** One traffic density configuration (see CONFIG.traffic.presets). */
export interface DensitySettings {
  targetCount: number;
  spawnGapMargin: number;
  followGapMultiplier: number;
  laneChangeRate: number;
  speedSpread: number;
  /** Milestone 04: every point earned on this difficulty is scaled
   *  by this (easy x1 / medium x2 / hard x3). */
  scoreMultiplier: number;
  /** Scales traffic target speeds (easy calmer, hard faster). */
  trafficSpeedFactor: number;
}
export type DensityPresetName = keyof typeof CONFIG.traffic.presets;

/** Flat-shaded palette from Muhammad's reference images, toned down so the
 * grass reads natural (not neon) and the dark asphalt stays distinct. */
export const PALETTE = {
  skyZenith: 0x2a6db0,
  skyHorizon: 0xcfe2ec,
  fog: 0xbdd3e2,
  sun: 0xfff0d4,
  grassLight: 0x5a7a44,
  grass: 0x426138,
  grassDark: 0x2e4c2e,
  pineDark: 0x1c4229,
  pine: 0x285434,
  pineLight: 0x38663e,
  tealTree: 0x2c5f4c,
  trunk: 0x6e4226,
  mountainGrey: 0x565e66,
  mountainTan: 0x7d6f5c,
  mountainPeak: 0xa7b6c0,
  rock: 0x7c8288,
  asphalt: 0x2f3339,
  lineWhite: 0xf8f4e6,
  lineYellow: 0xf5b81a,
  guardrail: 0xd4dae0,
  guardrailPost: 0x767d85,
} as const;
