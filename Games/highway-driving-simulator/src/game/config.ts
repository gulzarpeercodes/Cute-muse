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
    /** Number of spline samples used for geometry + gameplay queries. */
    samples: 1400,
  },

  car: {
    maxSpeedMs: 58, // ~209 km/h
    maxReverseMs: 12,
    engineAccel: 15,
    brakeDecel: 24,
    reverseAccel: 9,
    handbrakeDecel: 17,
    dragCoefficient: 0.011,
    rollingResistance: 0.35,
    wheelBase: 2.7,
    /** Steering lock (radians) at a standstill / at top speed. */
    steerLockLowSpeed: 0.55,
    steerLockHighSpeed: 0.13,
    paintColour: 0xd92323,
  },

  camera: {
    baseFov: 62,
    maxFov: 74,
    chaseDistance: 8.2,
    chaseHeight: 3.1,
  },

  rendering: {
    maxPixelRatio: 1.75,
    shadowMapSize: 2048,
    /** Half-extent (m) of the shadow camera box that follows the car. */
    shadowExtent: 70,
    fogNear: 220,
    fogFar: 1150,
  },

  world: {
    terrainSize: 1900,
    terrainSegments: 170,
    pineCount: 1100,
    roundTreeCount: 380,
    rockCount: 260,
    grassTuftCount: 700,
    mountainCount: 56,
    cloudCount: 42,
  },
} as const;

/** Saturated flat-shaded palette taken from Muhammad's reference images. */
export const PALETTE = {
  skyZenith: 0x1e90e8,
  skyHorizon: 0xbfe8ff,
  fog: 0xaedcff,
  sun: 0xfff2d8,
  grassLight: 0x7ed321,
  grass: 0x4caf2e,
  grassDark: 0x2e7d32,
  pineDark: 0x1b6b3a,
  pine: 0x24914c,
  pineLight: 0x3cb35c,
  tealTree: 0x12907e,
  trunk: 0x7a4a2b,
  mountainGrey: 0x8d9299,
  mountainTan: 0xb09a7d,
  mountainPeak: 0xeef2f5,
  rock: 0x9aa0a6,
  asphalt: 0x3c4046,
  lineWhite: 0xf7f3e3,
  lineYellow: 0xffc21c,
  guardrail: 0xc7ccd1,
  guardrailPost: 0x8a9097,
} as const;
