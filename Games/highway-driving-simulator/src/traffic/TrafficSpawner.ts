import { CONFIG, DensityPresetName, DensitySettings } from '../game/config';
import { LaneManager } from './LaneManager';
import { PlayerTrafficInfo, TrafficVehicle, signedDelta } from './TrafficVehicle';
import { TrafficVehicleType, VEHICLE_SPECS } from './VehicleModels';

/**
 * Endless traffic generation: maintains the configured density by spawning
 * pooled vehicles in a window far ahead of the player (beyond clear view,
 * so no pop-in) and despawning them far behind. Spawn slots are checked
 * against existing traffic and the player, so vehicles never appear
 * overlapping or directly in front of the player. All vehicles come from
 * a pre-built pool — spawning allocates nothing.
 */
export type DensityPreset = DensityPresetName;

export class TrafficSpawner {
  private density: DensityPreset = CONFIG.traffic.density;
  /** Active density configuration (shared, mutated by TrafficSystem). */
  settings: DensitySettings;
  private spawnTimer = 0;

  constructor(
    private readonly lanes: LaneManager,
    private readonly loopLength: number,
    settings: DensitySettings,
  ) {
    this.settings = settings;
  }

  setDensity(preset: DensityPreset): void {
    this.density = preset;
  }

  get densityName(): DensityPreset {
    return this.density;
  }

  get targetCount(): number {
    return this.settings.targetCount;
  }

  /** Is a spawn slot (distance + lane) free of traffic and the player? */
  private slotFree(
    distance: number,
    lane: number,
    length: number,
    width: number,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): boolean {
    const centre = this.lanes.centreOf(lane);
    const clearOf = (d: number, lateral: number, len: number, wid: number, margin: number) => {
      if (Math.abs(lateral - centre) > (wid + width) / 2 + 0.5) return true;
      const delta = Math.abs(signedDelta(d, distance, this.loopLength));
      return delta > (len + length) / 2 + margin;
    };
    for (const other of vehicles) {
      if (!other.active) continue;
      if (!clearOf(other.distance, other.lateral, other.length, other.width,
        this.settings.spawnGapMargin)) return false;
    }
    // Anti-wall: never complete a solid wall of vehicles across the
    // carriageway at one distance — hard density must stay weaveable,
    // so a spawn that would put 4+ vehicles within a car-length band
    // across lanes is rejected (at least one lane stays open).
    let inBand = 0;
    for (const other of vehicles) {
      if (!other.active) continue;
      const delta = Math.abs(signedDelta(other.distance, distance, this.loopLength));
      if (delta < (other.length + length) / 2 + 5) inBand++;
    }
    if (inBand >= 4) return false;
    return clearOf(
      player.roadDistance, player.lateralOffset, player.length, player.width,
      CONFIG.traffic.minSpawnGapFromPlayer,
    );
  }

  private pickType(vehicles: TrafficVehicle[]): TrafficVehicle | null {
    // Weighted random choice among TYPES that still have a pooled vehicle
    // (weight is per type, not per pooled instance).
    const availableTypes = (Object.keys(VEHICLE_SPECS) as TrafficVehicleType[]).filter(
      (type) => vehicles.some((v) => !v.active && v.spec.type === type),
    );
    if (availableTypes.length === 0) return null;
    let totalWeight = 0;
    for (const type of availableTypes) totalWeight += VEHICLE_SPECS[type].weight;
    let roll = Math.random() * totalWeight;
    let chosen = availableTypes[availableTypes.length - 1];
    for (const type of availableTypes) {
      roll -= VEHICLE_SPECS[type].weight;
      if (roll <= 0) { chosen = type; break; }
    }
    const candidates = vehicles.filter((v) => !v.active && v.spec.type === chosen);
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  /**
   * Lanes a type may use, with a preference weight per lane (index 0 =
   * rightmost/slow .. 4 = leftmost/fast). Wide vehicles stay in the two
   * rightmost lanes; sports cars favour the left; everyday cars spread
   * across the carriageway.
   */
  private lanePreferences(spec: TrafficVehicle['spec']): (number | null)[] {
    if (spec.wide) return [3, 1, null, null, null];
    switch (spec.type) {
      case 'sports': return [null, null, 1, 2, 2.5];
      case 'pickup': return [2.5, 2.5, 1.5, 0.5, null];
      case 'hatchback': return [2, 2.5, 2, 1, 0.4];
      case 'suv': return [1.5, 2, 2.5, 1.5, 0.6];
      default: return [1.2, 2, 2.5, 2, 1]; // sedan
    }
  }

  /**
   * Pick a spawn lane: preference-weighted, but balanced against how
   * many active vehicles already occupy each lane, so all five lanes
   * actually populate instead of clumping in the middle.
   */
  private pickLane(
    spec: TrafficVehicle['spec'],
    vehicles: TrafficVehicle[],
  ): number {
    const prefs = this.lanePreferences(spec);
    const counts = new Array(this.lanes.laneCount).fill(0);
    for (const v of vehicles) if (v.active) counts[v.lane]++;
    let bestLane = 0;
    let bestScore = -Infinity;
    for (let lane = 0; lane < prefs.length; lane++) {
      const pref = prefs[lane];
      if (pref === null || pref === undefined) continue;
      if (!this.lanes.fitsInLane(spec.width, lane)) continue;
      // Preference minus occupancy, with jitter so ties break naturally.
      const score = pref - counts[lane] * 1.6 + Math.random() * 1.2;
      if (score > bestScore) {
        bestScore = score;
        bestLane = lane;
      }
    }
    return bestLane;
  }

  /**
   * The lane this driver prefers to cruise in (returns here after
   * overtaking): rolled from the type's lane preferences, independent
   * of the occupancy-balanced spawn lane.
   */
  private rollPreferredLane(spec: TrafficVehicle['spec'], targetSpeed: number): number {
    const prefs = this.lanePreferences(spec);
    let total = 0;
    for (const p of prefs) if (p !== null && p !== undefined) total += p;
    let roll = Math.random() * total;
    let preferred = 0;
    for (let lane = 0; lane < prefs.length; lane++) {
      const p = prefs[lane];
      if (p === null || p === undefined) continue;
      roll -= p;
      if (roll <= 0) { preferred = lane; break; }
    }
    // A preferred lane whose speed cap strangles the driver's target
    // would fight the cap-escape logic forever; bump it left until the
    // cap roughly accommodates the target (wide vehicles stay right).
    const maxLane = spec.wide ? 1 : this.lanes.laneCount - 1;
    while (
      preferred < maxLane &&
      this.lanes.speedCapOf(preferred) < targetSpeed - 4
    ) preferred++;
    return preferred;
  }

  private trySpawn(
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    aheadMin: number,
    aheadMax: number,
  ): boolean {
    const vehicle = this.pickType(vehicles);
    if (!vehicle) return false;
    const spec = vehicle.spec;
    for (let attempt = 0; attempt < 10; attempt++) {
      const lane = this.pickLane(spec, vehicles);
      const ahead = aheadMin + Math.random() * (aheadMax - aheadMin);
      const distance = player.roadDistance + ahead;
      if (!this.slotFree(distance, lane, spec.length, spec.width, vehicles, player)) continue;
      const [minSpeed, maxSpeed] = spec.speedRange;
      // Continuously distributed target speed (never identical clones),
      // widened/narrowed by the density preset's speed spread.
      const mid = (minSpeed + maxSpeed) / 2;
      let targetSpeed = mid +
        ((minSpeed + Math.random() * (maxSpeed - minSpeed)) - mid) *
        this.settings.speedSpread;
      targetSpeed = Math.min(maxSpeed * 1.03, Math.max(minSpeed * 0.95, targetSpeed));
      // Left lanes flow faster: don't spawn a crawler in the fast lane.
      const laneFloor = [16, 19, 22, 25, 28][lane] ?? minSpeed;
      targetSpeed = Math.max(targetSpeed, Math.min(laneFloor, maxSpeed));
      const colour = spec.colours[Math.floor(Math.random() * spec.colours.length)];
      vehicle.activate(
        distance % this.loopLength, lane, this.lanes, colour, targetSpeed,
        this.rollPreferredLane(spec, targetSpeed),
      );
      return true;
    }
    return false;
  }

  /**
   * Fill the road ahead at run start / restart / menu, spread over a long
   * window so the player meets traffic soon but never instantly.
   */
  populateInitial(vehicles: TrafficVehicle[], player: PlayerTrafficInfo): void {
    for (const vehicle of vehicles) vehicle.deactivate();
    let guard = 0;
    while (
      vehicles.filter((v) => v.active).length < this.targetCount &&
      guard++ < this.targetCount * 6
    ) {
      this.trySpawn(
        vehicles, player,
        CONFIG.traffic.initialAheadMin, CONFIG.traffic.initialAheadMax,
      );
    }
  }

  /** Per-frame: despawn far vehicles, top up density ahead. */
  update(vehicles: TrafficVehicle[], player: PlayerTrafficInfo, dt: number): void {
    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      const relative = signedDelta(vehicle.distance, player.roadDistance, this.loopLength);
      if (relative < -CONFIG.traffic.despawnBehind || relative > CONFIG.traffic.despawnAhead) {
        vehicle.deactivate();
      }
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = 0.4;
    const activeCount = vehicles.reduce((n, v) => n + (v.active ? 1 : 0), 0);
    if (activeCount < this.targetCount) {
      this.trySpawn(
        vehicles, player,
        CONFIG.traffic.spawnAheadMin, CONFIG.traffic.spawnAheadMax,
      );
    }
  }

  /** Remove traffic near the player (e.g. after R reset-to-road). */
  clearNear(vehicles: TrafficVehicle[], player: PlayerTrafficInfo, radius: number): void {
    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      const relative = Math.abs(signedDelta(vehicle.distance, player.roadDistance, this.loopLength));
      if (relative < radius) vehicle.deactivate();
    }
  }
}

export type { TrafficVehicleType };
