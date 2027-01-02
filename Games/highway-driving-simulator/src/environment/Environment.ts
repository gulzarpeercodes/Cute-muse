import * as THREE from 'three';
import { RoadSpline } from './RoadSpline';
import { Highway } from './Highway';
import { Terrain } from './Terrain';
import { Vegetation } from './Vegetation';
import { Sky } from './Sky';
import { PhysicsWorld } from '../physics/PhysicsWorld';

/** Assembles the whole world: sky, terrain, highway and vegetation. */
export class Environment {
  readonly spline = new RoadSpline();
  readonly sky: Sky;
  readonly terrain: Terrain;
  private readonly highway: Highway;
  readonly vegetation: Vegetation;

  constructor(scene: THREE.Scene) {
    this.sky = new Sky(scene);
    this.terrain = new Terrain(this.spline);
    this.highway = new Highway(this.spline);
    this.vegetation = new Vegetation(this.spline, this.terrain);

    scene.add(this.sky.group, this.terrain.group, this.highway.group, this.vegetation.group);
  }

  registerColliders(physics: PhysicsWorld): void {
    this.highway.registerColliders(physics);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.sky.update(dt, focus);
  }
}
