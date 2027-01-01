/**
 * Central tuning values for Milestone 01.
 * Change colours, road size, car performance and quality settings here
 * instead of hunting through the individual systems.
 */
export const CONFIG = {
  title: 'HIGHWAY',
  subtitle: 'No Hesi style highway driving',

  road: {
    /** Total asphalt width in metres (2 lanes each way). */
    width: 12,
    /** Lateral offset of the white lane dashes from the centre line. */
    laneDashOffset: 3,
    /** Lateral offset of the guardrails from the centre line. */
    guardrailOffset: 6.4,
    /**
     * Playable boundary: |lateral offset| of the car centre beyond which it
     * has left the highway (asphalt edge is at width/2 = 6). Crossing it —
     * or hitting the guardrail hard — ends the run. Derived from the same
     * width the asphalt ribbon is built with, so rendering, colliders and
     * boundary detection can never disagree.
     */
    boundaryOffset: 6.05,
    /** |lateral| where the car body reaches the guardrail (rail - half width). */
    railContactOffset: 5.05,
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
    paintColour: 0xc1271f,
  },

  camera: {
    baseFov: 62,
    maxFov: 74,
    chaseDistance: 8.6,
    chaseHeight: 3.0,
  },

  rendering: {
    maxPixelRatio: 2,
    shadowMapSize: 2048,
    /** Half-extent (m) of the shadow camera box that follows the car. */
    shadowExtent: 70,
    fogNear: 260,
    fogFar: 1150,
  },

  world: {
    terrainSize: 1900,
    terrainSegments: 256,
    pineCount: 1100,
    roundTreeCount: 380,
    rockCount: 260,
    grassTuftCount: 700,
    mountainCount: 56,
    cloudCount: 42,
  },
} as const;

/** Flat-shaded palette from Muhammad's reference images, toned down so the
 * grass reads natural (not neon) and the dark asphalt stays distinct. */
export const PALETTE = {
  skyZenith: 0x2a7fd4,
  skyHorizon: 0xcfe9f7,
  fog: 0xc4e2f2,
  sun: 0xfff2d8,
  grassLight: 0x69b84a,
  grass: 0x4c9a3f,
  grassDark: 0x2f6e35,
  pineDark: 0x1e5c34,
  pine: 0x2a7a44,
  pineLight: 0x3f9955,
  tealTree: 0x2b8a72,
  trunk: 0x7a4a2b,
  mountainGrey: 0x7e858e,
  mountainTan: 0xa08a6e,
  mountainPeak: 0xeef2f5,
  rock: 0x9aa0a6,
  asphalt: 0x33373d,
  lineWhite: 0xf7f3e3,
  lineYellow: 0xffc21c,
  guardrail: 0xcdd3d9,
  guardrailPost: 0x8a9097,
} as const;
