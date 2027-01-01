/** Deterministic seeded RNG so the world looks the same on every load. */
export class SeededRandom {
  private state: number;

  constructor(seed = 1337) {
    this.state = seed >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    // mulberry32
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

/** Smooth 2D value noise (deterministic, no textures needed). */
export class ValueNoise2D {
  private readonly perm: Uint8Array;

  constructor(seed = 4242) {
    const rng = new SeededRandom(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  private lattice(ix: number, iz: number): number {
    return this.perm[(this.perm[ix & 255] + iz) & 255] / 255;
  }

  /** Noise in [0, 1] at world coords scaled by `frequency`. */
  sample(x: number, z: number, frequency: number): number {
    const fx = x * frequency;
    const fz = z * frequency;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);
    const a = this.lattice(ix, iz);
    const b = this.lattice(ix + 1, iz);
    const c = this.lattice(ix, iz + 1);
    const d = this.lattice(ix + 1, iz + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  }

  /** Fractal noise in [0, 1]. */
  fbm(x: number, z: number, frequency: number, octaves = 3): number {
    let sum = 0;
    let amp = 0.5;
    let freq = frequency;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.sample(x, z, freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.1;
    }
    return sum / norm;
  }
}
