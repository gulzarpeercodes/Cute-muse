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
    crashLateralSpeed: 3.2,
    /** Number of spline samples used for geometry + gameplay queries. */
    samples: 1400,
  },

  car: {
    maxSpeedMs: 58, // ~209 km/h
    maxReverseMs: 12,
    engineAccel: 16,
    brakeDecel: 24,
    reverseAccel: 9,
    handbrakeDecel: 17,
    dragCoefficient: 0.0016,
    rollingResistance: 0.35,
    wheelBase: 2.7,
    /** Steering lock (radians) at a standstill / at top speed. */
    steerLockLowSpeed: 0.55,
    steerLockHighSpeed: 0.105,
    paintColour: 0xa81e18,
  },

  camera: {
    baseFov: 62,
    maxFov: 74,
    chaseDistance: 6.2,
    chaseHeight: 2.4,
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
     * Active density preset. Change this one value ('easy' | 'medium' |
     * 'hard') to retune traffic — no system rewrite needed. A future
     * difficulty menu only has to set this (or call
     * TrafficSystem.setDensity) before a run.
     */
    density: 'medium' as 'easy' | 'medium' | 'hard',
    presets: {
      easy: { targetCount: 14 },
      medium: { targetCount: 26 },
      hard: { targetCount: 38 },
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
