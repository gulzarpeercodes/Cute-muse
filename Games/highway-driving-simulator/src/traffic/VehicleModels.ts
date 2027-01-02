import * as THREE from 'three';
import { mergePainted, paintGeometry } from '../utils/geometry';

/**
 * Low-poly traffic vehicle models: sedans, sports cars, hatchbacks, SUVs,
 * pickup trucks, buses and heavy trucks.
 *
 * Performance approach: each vehicle type's bodywork is merged once into a
 * handful of shared geometries (paint / glass / trim / lights), so a pooled
 * vehicle is ~10 meshes and spawning never builds geometry. Paint, brake
 * light and indicator materials are per-vehicle clones so pooled vehicles
 * can change colour and light state; everything else is shared.
 * Front of every vehicle faces +Z, matching the player car.
 */

export type TrafficVehicleType =
  | 'sedan'
  | 'sports'
  | 'hatchback'
  | 'suv'
  | 'pickup'
  | 'bus'
  | 'truck';

export interface VehicleSpec {
  type: TrafficVehicleType;
  /** Overall dimensions in metres. */
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  /** Target cruising speed range, m/s. */
  speedRange: [number, number];
  /** Comfortable acceleration / braking, m/s^2. */
  accel: number;
  brake: number;
  /** Spawn weight (relative frequency). */
  weight: number;
  /** Wide vehicles stay in the slow lane and never change lanes. */
  wide: boolean;
  colours: number[];
}

export const VEHICLE_SPECS: Record<TrafficVehicleType, VehicleSpec> = {
  sedan: {
    type: 'sedan', length: 4.7, width: 1.85, height: 1.45, wheelRadius: 0.34,
    speedRange: [22, 30], accel: 2.0, brake: 4.2, weight: 26, wide: false,
    colours: [0xb8bcc2, 0x2e4a6b, 0x6b1f1f, 0xdadada, 0x243028, 0x7a6a4f],
  },
  sports: {
    type: 'sports', length: 4.5, width: 1.92, height: 1.24, wheelRadius: 0.35,
    speedRange: [28, 36], accel: 3.0, brake: 5.0, weight: 12, wide: false,
    colours: [0xd8a012, 0x1c5fa8, 0xe8e8e8, 0x8c1d40, 0x2a2d33, 0x1d7a4a],
  },
  hatchback: {
    type: 'hatchback', length: 4.15, width: 1.8, height: 1.52, wheelRadius: 0.33,
    speedRange: [20, 28], accel: 1.9, brake: 4.0, weight: 18, wide: false,
    colours: [0xc23b2a, 0x3a7ca5, 0xe3e3e3, 0x555c63, 0x7fb069, 0xe0a458],
  },
  suv: {
    type: 'suv', length: 4.8, width: 2.0, height: 1.82, wheelRadius: 0.39,
    speedRange: [21, 29], accel: 1.8, brake: 3.8, weight: 18, wide: false,
    colours: [0x33383f, 0xcfd2d6, 0x4a5d3a, 0x5b3a2a, 0x27354d, 0x8a8f96],
  },
  pickup: {
    type: 'pickup', length: 5.35, width: 2.05, height: 1.92, wheelRadius: 0.42,
    speedRange: [20, 27], accel: 1.7, brake: 3.6, weight: 12, wide: false,
    colours: [0xd8d8d8, 0x7a2a1e, 0x2f4f4f, 0x3b3f46, 0xb8860b, 0x51606e],
  },
  bus: {
    type: 'bus', length: 11.0, width: 2.55, height: 3.1, wheelRadius: 0.5,
    speedRange: [17, 22], accel: 1.1, brake: 3.0, weight: 6, wide: true,
    colours: [0xe8e4da, 0x2e7d6b, 0xd97c2b, 0x3a6ea5, 0xc9c9c9],
  },
  truck: {
    type: 'truck', length: 12.0, width: 2.55, height: 3.65, wheelRadius: 0.52,
    speedRange: [16, 21], accel: 1.0, brake: 2.8, weight: 8, wide: true,
    colours: [0xe8e8e8, 0x31517d, 0x8c2f26, 0x3f5a3a, 0xd9d9d9],
  },
};

/** How many pooled models of each type to pre-build (sums to the hard cap). */
export const POOL_COUNTS: Record<TrafficVehicleType, number> = {
  sedan: 10, sports: 4, hatchback: 7, suv: 7, pickup: 4, bus: 3, truck: 3,
};

export interface TrafficModel {
  group: THREE.Group;
  wheels: THREE.Group[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeMaterial: THREE.MeshStandardMaterial;
  indicatorMaterial: THREE.MeshStandardMaterial;
}

// ---------------------------------------------------------------- materials
const glassMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x101c2a, roughness: 0.08, metalness: 0.1,
  clearcoat: 1, clearcoatRoughness: 0.08, flatShading: true,
});
const trimMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.15,
});
const headlightMaterial = new THREE.MeshStandardMaterial({
  color: 0xfff6d8, emissive: 0xffedb5, emissiveIntensity: 1.5, roughness: 0.3,
});
const wheelMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.25,
});
const shadowMaterial = new THREE.MeshBasicMaterial({
  color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false,
});

// ------------------------------------------------------------------ helpers
type Profile = [number, number][];

/** Extruded side profile (x = length, front +x; y = height) across width. */
function profileGeometry(points: Profile, width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(width - bevel * 2, 0.05),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 1,
    steps: 1,
  });
  geometry.rotateY(-Math.PI / 2); // profile +x (front) -> +z
  geometry.translate(width / 2 - bevel, 0, 0);
  return geometry;
}

function box(
  w: number, h: number, l: number,
  x: number, y: number, z: number,
  colour?: number, rotX = 0, rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  if (colour !== undefined) paintGeometry(g, colour);
  return g;
}

const TRIM = 0x1b1e24;
const CHROME = 0xc9d1d8;
const PLATE = 0xf2f2ee;

interface PartSets {
  paint: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  trim: THREE.BufferGeometry[];
  headlights: THREE.BufferGeometry[];
  taillights: THREE.BufferGeometry[];
  indicators: THREE.BufferGeometry[];
  wheelPositions: [number, number][]; // [x, z]
}

function baseParts(): PartSets {
  return {
    paint: [], glass: [], trim: [], headlights: [], taillights: [],
    indicators: [], wheelPositions: [],
  };
}

/** Lights, grille, bumpers, mirrors, plates shared by car-like vehicles. */
function addCarDetails(p: PartSets, spec: VehicleSpec, lightY: number, mirrorY: number): void {
  const hl = spec.length / 2;
  const hw = spec.width / 2;
  // Bumpers (painted) + dark valances
  p.paint.push(box(spec.width * 0.98, 0.24, 0.3, 0, 0.44, hl - 0.16));
  p.paint.push(box(spec.width * 0.98, 0.26, 0.3, 0, 0.46, -hl + 0.16));
  p.trim.push(box(spec.width * 0.94, 0.2, 0.26, 0, 0.26, hl - 0.14, TRIM));
  p.trim.push(box(spec.width * 0.94, 0.2, 0.26, 0, 0.27, -hl + 0.14, TRIM));
  // Grille + plates
  p.trim.push(box(spec.width * 0.52, 0.16, 0.06, 0, lightY - 0.06, hl - 0.02, TRIM));
  p.trim.push(box(0.52, 0.14, 0.04, 0, 0.44, hl + 0.01, PLATE));
  p.trim.push(box(0.52, 0.14, 0.04, 0, 0.5, -hl - 0.01, PLATE));
  // Headlights / taillights / indicators
  for (const side of [1, -1]) {
    p.headlights.push(box(0.44, 0.14, 0.07, side * hw * 0.66, lightY, hl - 0.03));
    p.taillights.push(box(0.46, 0.13, 0.07, side * hw * 0.66, lightY + 0.08, -hl + 0.03));
    p.indicators.push(box(0.1, 0.09, 0.3, side * (hw + 0.01), lightY + 0.02, hl - 0.42));
    p.indicators.push(box(0.1, 0.09, 0.3, side * (hw + 0.01), lightY + 0.08, -hl + 0.42));
    // Mirrors
    p.paint.push(box(0.2, 0.11, 0.09, side * (hw + 0.08), mirrorY, hl * 0.32));
    // Side skirt + chrome beltline strip
    p.trim.push(box(0.05, 0.14, spec.length * 0.52, side * hw * 0.99, 0.24, 0, TRIM));
  }
  // Wheel-arch shadow discs
  for (const [x, z] of p.wheelPositions) {
    const disc = new THREE.CircleGeometry(spec.wheelRadius * 1.22, 14);
    disc.rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2);
    disc.translate(x * 1.01, spec.wheelRadius, z);
    paintGeometry(disc, 0x101216);
    p.trim.push(disc);
  }
}

function carWheels(spec: VehicleSpec, frontZ: number, rearZ: number): [number, number][] {
  const x = spec.width / 2 - 0.13;
  return [[x, frontZ], [-x, frontZ], [x, rearZ], [-x, rearZ]];
}

// ------------------------------------------------------------- type builders
function buildSedanLike(spec: VehicleSpec, kind: 'sedan' | 'hatchback' | 'sports'): PartSets {
  const p = baseParts();
  const hl = spec.length / 2;
  if (kind === 'sports') {
    p.paint.push(profileGeometry([
      [-hl + 0.05, 0.2], [-hl, 0.55], [-hl + 0.2, 0.8], [-1.1, 0.86],
      [0.7, 0.8], [1.8, 0.68], [hl - 0.05, 0.5], [hl, 0.26], [hl - 0.2, 0.14], [-hl + 0.3, 0.14],
    ], spec.width, 0.11));
    p.glass.push(profileGeometry([
      [-1.25, 0.8], [-0.95, 1.16], [-0.25, 1.24], [0.45, 1.2], [1.1, 0.84], [1.15, 0.78], [-1.15, 0.78],
    ], spec.width * 0.74, 0.08));
    p.paint.push(profileGeometry([
      [-0.98, 1.18], [-0.25, 1.28], [0.48, 1.25], [0.58, 1.18], [-0.88, 1.14],
    ], spec.width * 0.7, 0.05));
    // Spoiler
    p.trim.push(box(0.07, 0.22, 0.18, 0.55, 0.94, -hl + 0.24, TRIM));
    p.trim.push(box(0.07, 0.22, 0.18, -0.55, 0.94, -hl + 0.24, TRIM));
    p.paint.push(box(1.66, 0.06, 0.34, 0, 1.07, -hl + 0.22));
    p.wheelPositions = carWheels(spec, 1.48, -1.48);
    addCarDetails(p, spec, 0.62, 0.98);
  } else if (kind === 'hatchback') {
    p.paint.push(profileGeometry([
      [-hl + 0.04, 0.22], [-hl, 0.95], [-hl + 0.14, 1.06], [-0.7, 1.0],
      [0.85, 0.94], [1.8, 0.8], [hl - 0.04, 0.55], [hl, 0.28], [hl - 0.18, 0.15], [-hl + 0.26, 0.15],
    ], spec.width, 0.1));
    p.glass.push(profileGeometry([
      [-hl + 0.18, 1.0], [-hl + 0.42, 1.42], [-0.75, 1.5], [0.35, 1.46], [1.12, 0.98], [1.16, 0.92], [-hl + 0.3, 0.92],
    ], spec.width * 0.8, 0.08));
    p.paint.push(profileGeometry([
      [-hl + 0.5, 1.44], [-0.75, 1.54], [0.38, 1.5], [0.52, 1.43], [-hl + 0.62, 1.39],
    ], spec.width * 0.76, 0.05));
    p.wheelPositions = carWheels(spec, 1.32, -1.34);
    addCarDetails(p, spec, 0.7, 1.06);
  } else {
    p.paint.push(profileGeometry([
      [-hl + 0.05, 0.22], [-hl, 0.62], [-hl + 0.18, 0.9], [-1.15, 0.96],
      [0.85, 0.92], [1.95, 0.8], [hl - 0.04, 0.56], [hl, 0.28], [hl - 0.2, 0.15], [-hl + 0.28, 0.15],
    ], spec.width, 0.1));
    p.glass.push(profileGeometry([
      [-1.35, 0.9], [-1.02, 1.34], [-0.25, 1.43], [0.55, 1.39], [1.22, 0.95], [1.26, 0.88], [-1.24, 0.88],
    ], spec.width * 0.8, 0.08));
    p.paint.push(profileGeometry([
      [-1.06, 1.36], [-0.25, 1.46], [0.58, 1.42], [0.7, 1.35], [-0.94, 1.31],
    ], spec.width * 0.76, 0.05));
    p.wheelPositions = carWheels(spec, 1.52, -1.52);
    addCarDetails(p, spec, 0.7, 1.04);
  }
  return p;
}

function buildSuv(spec: VehicleSpec): PartSets {
  const p = baseParts();
  const hl = spec.length / 2;
  p.paint.push(profileGeometry([
    [-hl + 0.05, 0.24], [-hl, 1.05], [-hl + 0.16, 1.16], [-0.9, 1.12],
    [0.95, 1.08], [1.95, 0.95], [hl - 0.04, 0.66], [hl, 0.3], [hl - 0.2, 0.16], [-hl + 0.3, 0.16],
  ], spec.width, 0.1));
  p.glass.push(profileGeometry([
    [-hl + 0.2, 1.1], [-hl + 0.36, 1.68], [-0.9, 1.78], [0.45, 1.74], [1.22, 1.14], [1.26, 1.06], [-hl + 0.32, 1.06],
  ], spec.width * 0.84, 0.08));
  p.paint.push(profileGeometry([
    [-hl + 0.44, 1.7], [-0.9, 1.82], [0.48, 1.78], [0.62, 1.7], [-hl + 0.56, 1.65],
  ], spec.width * 0.8, 0.05));
  // Roof rails
  for (const side of [1, -1]) {
    p.trim.push(box(0.06, 0.06, 2.4, side * spec.width * 0.34, 1.86, -0.55, CHROME));
  }
  p.wheelPositions = carWheels(spec, 1.55, -1.55);
  addCarDetails(p, spec, 0.82, 1.28);
  return p;
}

function buildPickup(spec: VehicleSpec): PartSets {
  const p = baseParts();
  const hl = spec.length / 2;
  // Lower body full length; cab at front, open bed at rear.
  p.paint.push(profileGeometry([
    [-hl + 0.04, 0.26], [-hl, 1.02], [-0.55, 1.06], [0.7, 1.04],
    [1.95, 0.98], [hl - 0.04, 0.72], [hl, 0.34], [hl - 0.2, 0.18], [-hl + 0.3, 0.18],
  ], spec.width, 0.09));
  p.glass.push(profileGeometry([
    [-0.5, 1.04], [-0.34, 1.74], [0.1, 1.86], [0.78, 1.8], [1.42, 1.1], [1.46, 1.02], [-0.4, 1.0],
  ], spec.width * 0.82, 0.08));
  p.paint.push(profileGeometry([
    [-0.4, 1.78], [0.1, 1.9], [0.8, 1.84], [0.92, 1.76], [-0.3, 1.72],
  ], spec.width * 0.78, 0.05));
  // Bed: dark floor + inner walls visible from chase camera
  p.trim.push(box(spec.width * 0.82, 0.08, 1.95, 0, 0.92, -hl + 1.12, 0x24282e));
  for (const side of [1, -1]) {
    p.paint.push(box(0.12, 0.34, 2.05, side * (spec.width / 2 - 0.08), 1.12, -hl + 1.12));
  }
  p.paint.push(box(spec.width * 0.94, 0.34, 0.12, 0, 1.12, -hl + 0.14)); // tailgate
  for (const side of [1, -1]) {
    p.taillights.push(box(0.16, 0.52, 0.07, side * (spec.width / 2 - 0.12), 0.98, -hl + 0.02));
  }
  p.wheelPositions = carWheels(spec, 1.78, -1.72);
  addCarDetails(p, spec, 0.86, 1.34);
  return p;
}

function buildBus(spec: VehicleSpec): PartSets {
  const p = baseParts();
  const hl = spec.length / 2;
  const hw = spec.width / 2;
  // Main body: tall profile with sloped nose
  p.paint.push(profileGeometry([
    [-hl + 0.05, 0.32], [-hl, 2.92], [-hl + 0.3, 3.08], [hl - 1.15, 3.08],
    [hl - 0.28, 2.35], [hl - 0.05, 1.15], [hl, 0.42], [hl - 0.25, 0.26], [-hl + 0.35, 0.26],
  ], spec.width, 0.1));
  // White roof cap
  p.trim.push(box(spec.width * 0.92, 0.14, spec.length * 0.86, 0, 3.1, -0.35, 0xf0efe9));
  // Side window band with pillars
  for (const side of [1, -1]) {
    p.glass.push(box(0.05, 0.95, spec.length * 0.8, side * (hw + 0.005), 2.18, -0.45));
    for (let i = 0; i < 7; i++) {
      p.paint.push(box(0.06, 0.98, 0.14, side * (hw + 0.01), 2.18, -hl + 1.35 + i * 1.28));
    }
    // Livery stripe + skirt
    p.trim.push(box(0.05, 0.3, spec.length * 0.92, side * (hw + 0.005), 1.28, 0, 0x2b3138));
    p.trim.push(box(0.05, 0.34, spec.length * 0.94, side * (hw + 0.005), 0.5, 0, TRIM));
    // Mirrors on stalks
    p.trim.push(box(0.06, 0.5, 0.06, side * (hw + 0.16), 2.35, hl - 0.55, TRIM));
    p.trim.push(box(0.1, 0.42, 0.16, side * (hw + 0.2), 2.05, hl - 0.55, TRIM));
  }
  // Windshield + destination board + rear window
  p.glass.push(box(spec.width * 0.86, 1.15, 0.07, 0, 2.28, hl - 0.34, undefined, -0.32));
  p.trim.push(box(1.5, 0.34, 0.06, 0, 2.92, hl - 0.62, 0x14181d, -0.32));
  p.glass.push(box(spec.width * 0.7, 0.8, 0.06, 0, 2.25, -hl - 0.01));
  // Lights
  for (const side of [1, -1]) {
    p.headlights.push(box(0.5, 0.26, 0.08, side * hw * 0.68, 0.92, hl - 0.04));
    p.taillights.push(box(0.34, 0.62, 0.08, side * hw * 0.8, 1.15, -hl - 0.02));
    p.indicators.push(box(0.12, 0.14, 0.4, side * (hw + 0.01), 0.95, hl - 0.6));
    p.indicators.push(box(0.12, 0.14, 0.4, side * (hw + 0.01), 1.5, -hl + 0.5));
  }
  p.trim.push(box(spec.width * 0.96, 0.34, 0.22, 0, 0.48, hl - 0.08, TRIM));
  p.trim.push(box(spec.width * 0.96, 0.34, 0.22, 0, 0.48, -hl + 0.08, TRIM));
  p.trim.push(box(0.6, 0.16, 0.04, 0, 0.62, hl + 0.02, PLATE));
  const wx = hw - 0.16;
  p.wheelPositions = [[wx, 3.55], [-wx, 3.55], [wx, -3.35], [-wx, -3.35]];
  return p;
}

function buildTruck(spec: VehicleSpec): PartSets {
  const p = baseParts();
  const hl = spec.length / 2;
  const hw = spec.width / 2;
  // Trailer box (rear 2/3), light grey with coloured stripe via trim
  const trailerLen = 7.6;
  const trailerCentreZ = -hl + trailerLen / 2 + 0.1;
  p.trim.push(box(spec.width, 2.75, trailerLen, 0, 2.22, trailerCentreZ, 0xe4e6e8));
  p.trim.push(box(spec.width + 0.04, 0.1, trailerLen, 0, 3.62, trailerCentreZ, 0xcfd3d8));
  for (const side of [1, -1]) {
    p.paint.push(box(0.05, 0.55, trailerLen * 0.94, side * (hw + 0.01), 2.0, trailerCentreZ));
    // Trailer side ribs
    for (let i = 0; i < 6; i++) {
      p.trim.push(box(0.04, 2.6, 0.09, side * (hw + 0.01), 2.22, -hl + 0.8 + i * 1.3, 0xc4c9cf));
    }
    // Rear doors outline + lights
    p.taillights.push(box(0.4, 0.24, 0.08, side * hw * 0.72, 0.82, -hl - 0.02));
    p.indicators.push(box(0.12, 0.14, 0.4, side * (hw + 0.01), 0.82, -hl + 0.55));
  }
  p.trim.push(box(0.07, 2.6, 0.05, 0, 2.22, -hl - 0.01, 0xb9bfc6));
  p.trim.push(box(spec.width * 0.9, 0.3, 0.18, 0, 0.52, -hl + 0.05, TRIM)); // rear underrun
  // Chassis
  p.trim.push(box(1.5, 0.34, spec.length * 0.94, 0, 0.62, 0, 0x23262b));
  // Cab (front), painted profile with glass band
  const cabFront = hl;
  p.paint.push(profileGeometry([
    [cabFront - 2.5, 0.35], [cabFront - 2.55, 2.5], [cabFront - 2.3, 2.95],
    [cabFront - 0.85, 3.0], [cabFront - 0.28, 2.1], [cabFront - 0.05, 1.05],
    [cabFront, 0.45], [cabFront - 0.3, 0.3], [cabFront - 2.2, 0.3],
  ], spec.width * 0.96, 0.09));
  p.glass.push(box(spec.width * 0.84, 0.95, 0.07, 0, 2.42, cabFront - 0.42, undefined, -0.3));
  for (const side of [1, -1]) {
    p.glass.push(box(0.05, 0.8, 1.55, side * (hw * 0.96 + 0.01), 2.42, cabFront - 1.55));
    p.trim.push(box(0.06, 0.55, 0.06, side * (hw + 0.14), 2.6, cabFront - 0.75, TRIM));
    p.trim.push(box(0.1, 0.46, 0.16, side * (hw + 0.18), 2.28, cabFront - 0.75, TRIM));
    p.headlights.push(box(0.52, 0.28, 0.08, side * hw * 0.66, 0.95, cabFront - 0.03));
    p.indicators.push(box(0.12, 0.14, 0.4, side * (hw + 0.01), 1.0, cabFront - 0.62));
    // Fuel tank
    const tank = new THREE.CylinderGeometry(0.34, 0.34, 1.5, 12);
    tank.rotateX(Math.PI / 2);
    tank.translate(side * (hw - 0.3), 0.62, cabFront - 3.1);
    paintGeometry(tank, CHROME);
    p.trim.push(tank);
  }
  p.trim.push(box(spec.width * 0.7, 0.55, 0.07, 0, 1.35, cabFront - 0.04, TRIM)); // grille
  p.trim.push(box(spec.width * 0.97, 0.36, 0.24, 0, 0.52, cabFront - 0.1, TRIM));
  p.trim.push(box(0.6, 0.16, 0.04, 0, 0.66, cabFront + 0.02, PLATE));
  const wx = hw - 0.17;
  p.wheelPositions = [
    [wx, cabFront - 1.55], [-wx, cabFront - 1.55],
    [wx, cabFront - 3.6], [-wx, cabFront - 3.6],
    [wx, -hl + 1.55], [-wx, -hl + 1.55],
    [wx, -hl + 2.85], [-wx, -hl + 2.85],
  ];
  return p;
}

function buildParts(spec: VehicleSpec): PartSets {
  switch (spec.type) {
    case 'sedan': return buildSedanLike(spec, 'sedan');
    case 'sports': return buildSedanLike(spec, 'sports');
    case 'hatchback': return buildSedanLike(spec, 'hatchback');
    case 'suv': return buildSuv(spec);
    case 'pickup': return buildPickup(spec);
    case 'bus': return buildBus(spec);
    case 'truck': return buildTruck(spec);
  }
}

// ------------------------------------------------------------ shared geometry
interface Template {
  paint: THREE.BufferGeometry;
  glass: THREE.BufferGeometry | null;
  trim: THREE.BufferGeometry | null;
  headlights: THREE.BufferGeometry;
  taillights: THREE.BufferGeometry;
  indicators: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  wheelPositions: [number, number][];
  shadow: THREE.BufferGeometry;
}

const templates = new Map<TrafficVehicleType, Template>();

function wheelGeometry(radius: number, width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tyre = new THREE.CylinderGeometry(radius, radius, width, 18);
  tyre.rotateZ(Math.PI / 2);
  paintGeometry(tyre, 0x15171b);
  parts.push(tyre);
  // Rim barrel + face + 5 spokes + hub, both faces so either side reads.
  for (const side of [1, -1]) {
    const rim = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, 0.05, 14);
    rim.rotateZ(Math.PI / 2);
    rim.translate(side * (width / 2 - 0.02), 0, 0);
    paintGeometry(rim, 0x3a4048);
    parts.push(rim);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.BoxGeometry(0.05, radius * 0.95, radius * 0.2);
      spoke.translate(0, radius * 0.26, 0);
      spoke.rotateX((i / 5) * Math.PI * 2);
      spoke.translate(side * (width / 2 - 0.01), 0, 0);
      paintGeometry(spoke, 0xb9c0c8);
      parts.push(spoke);
    }
    const hub = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, 0.07, 10);
    hub.rotateZ(Math.PI / 2);
    hub.translate(side * (width / 2 - 0.01), 0, 0);
    paintGeometry(hub, 0x8b939c);
    parts.push(hub);
  }
  return mergePainted(parts);
}

function templateFor(spec: VehicleSpec): Template {
  let template = templates.get(spec.type);
  if (template) return template;
  const parts = buildParts(spec);
  const mergePlain = (geos: THREE.BufferGeometry[]) =>
    mergePainted(geos.map((g) => paintGeometry(g, 0xffffff)));
  template = {
    paint: mergePlain(parts.paint),
    glass: parts.glass.length ? mergePlain(parts.glass) : null,
    trim: parts.trim.length ? mergePainted(parts.trim) : null,
    headlights: mergePlain(parts.headlights),
    taillights: mergePlain(parts.taillights),
    indicators: mergePlain(parts.indicators),
    wheel: wheelGeometry(spec.wheelRadius, spec.wide ? 0.34 : 0.26),
    wheelPositions: parts.wheelPositions,
    shadow: new THREE.PlaneGeometry(spec.width * 1.12, spec.length * 1.04),
  };
  templates.set(spec.type, template);
  return template;
}

/** Build one pooled model instance for a type (geometry shared, colour free). */
export function buildTrafficModel(spec: VehicleSpec): TrafficModel {
  const template = templateFor(spec);
  const group = new THREE.Group();
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: spec.colours[0], roughness: 0.5, metalness: 0.08,
    clearcoat: 0.3, clearcoatRoughness: 0.25, envMapIntensity: 0.2,
    specularIntensity: 0.3, flatShading: true,
  });
  const brakeMaterial = new THREE.MeshStandardMaterial({
    color: 0xff2a2a, emissive: 0xd40000, emissiveIntensity: 0.9, roughness: 0.3,
  });
  const indicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xff9a1e, emissive: 0xff7d00, emissiveIntensity: 0.15, roughness: 0.35,
  });

  const add = (geometry: THREE.BufferGeometry | null, material: THREE.Material) => {
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    group.add(mesh);
  };
  add(template.paint, paintMaterial);
  add(template.glass, glassMaterial);
  add(template.trim, trimMaterial);
  add(template.headlights, headlightMaterial);
  add(template.taillights, brakeMaterial);
  add(template.indicators, indicatorMaterial);

  const wheels: THREE.Group[] = [];
  for (const [x, z] of template.wheelPositions) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(x, spec.wheelRadius, z);
    const wheel = new THREE.Mesh(template.wheel, wheelMaterial);
    wheel.castShadow = true;
    wheelGroup.add(wheel);
    group.add(wheelGroup);
    wheels.push(wheelGroup);
  }

  const shadow = new THREE.Mesh(template.shadow, shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  group.visible = false;
  return { group, wheels, paintMaterial, brakeMaterial, indicatorMaterial };
}
