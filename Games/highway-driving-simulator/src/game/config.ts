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
    paintColour: 0xa81e18,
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
    shadowExtent: 58,
    fogNear: 240,
    fogFar: 1350,
  },

  world: {
    terrainSize: 1900,
    terrainSegments: 256,
    pineCount: 1100,
    roundTreeCount: 380,
    rockCount: 260,
    grassTuftCount: 700,
    mountainCount: 56,
    cloudCount: 56,
  },
} as const;

/** Flat-shaded palette from Muhammad's reference images, toned down so the
 * grass reads natural (not neon) and the dark asphalt stays distinct. */
export const PALETTE = {
  skyZenith: 0x1e6dc2,
  skyHorizon: 0xd8edf8,
  fog: 0xc7e0ee,
  sun: 0xfff0d4,
  grassLight: 0x548f42,
  grass: 0x3f7a36,
  grassDark: 0x2b5a30,
  pineDark: 0x1a4f2e,
  pine: 0x256b3c,
  pineLight: 0x357f47,
  tealTree: 0x267a63,
  trunk: 0x6e4226,
  mountainGrey: 0x6b727c,
  mountainTan: 0x8a7558,
  mountainPeak: 0xdde5eb,
  rock: 0x878e96,
  asphalt: 0x2f3339,
  lineWhite: 0xf8f4e6,
  lineYellow: 0xf5b81a,
  guardrail: 0xd4dae0,
  guardrailPost: 0x767d85,
} as const;
