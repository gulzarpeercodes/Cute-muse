import { CONFIG } from '../game/config';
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
export type DensityPreset = keyof typeof CONFIG.traffic.presets;

export class TrafficSpawner {
  private density: DensityPreset = CONFIG.traffic.density;
  private spawnTimer = 0;

  constructor(
    private readonly lanes: LaneManager,
    private readonly loopLength: number,
  ) {}

  setDensity(preset: DensityPreset): void {
    this.density = preset;
  }

  get targetCount(): number {
    return CONFIG.traffic.presets[this.density].targetCount;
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
      if (!clearOf(other.distance, other.lateral, other.length, other.width, 16)) return false;
    }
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

  private trySpawn(
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    aheadMin: number,
    aheadMax: number,
  ): boolean {
    const vehicle = this.pickType(vehicles);
    if (!vehicle) return false;
    const spec = vehicle.spec;
    // Wide/slow vehicles belong in the slow lane; faster types favour the
    // fast lane. Lane must physically fit the vehicle width.
    const laneChoices = spec.wide
      ? [0]
      : spec.type === 'sports'
        ? [1, 1, 0]
        : [0, 0, 1];
    for (let attempt = 0; attempt < 8; attempt++) {
      const lane = laneChoices[Math.floor(Math.random() * laneChoices.length)];
      if (!this.lanes.fitsInLane(spec.width, lane)) continue;
      const ahead = aheadMin + Math.random() * (aheadMax - aheadMin);
      const distance = player.roadDistance + ahead;
      if (!this.slotFree(distance, lane, spec.length, spec.width, vehicles, player)) continue;
      const [minSpeed, maxSpeed] = spec.speedRange;
      const targetSpeed = minSpeed + Math.random() * (maxSpeed - minSpeed);
      const colour = spec.colours[Math.floor(Math.random() * spec.colours.length)];
      vehicle.activate(distance % this.loopLength, lane, this.lanes, colour, targetSpeed);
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
