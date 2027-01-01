import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

/**
 * Thin wrapper around the Rapier physics world.
 *
 * Milestone 01 approach: the car is a real dynamic Rapier rigid body with a
 * cuboid collider, supported by static road-segment colliders and fenced in
 * by static guardrail colliders. The arcade VehicleController drives it by
 * setting its velocity each fixed step (instead of simulating an engine and
 * tyre forces), which keeps the handling predictable while collisions with
 * the road and guardrails are still solved by Rapier.
 *
 * Upgrade path: replace the velocity control in VehicleController with
 * raycast wheels / suspension forces applied to this same rigid body —
 * nothing else in the game needs to change.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  /** Add an immovable box (road segment, guardrail segment, ground…). */
  addStaticBox(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    halfExtents: THREE.Vector3,
    friction = 1,
  ): void {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(position.x, position.y, position.z)
        .setRotation({
          x: quaternion.x,
          y: quaternion.y,
          z: quaternion.z,
          w: quaternion.w,
        }),
    );
    const collider = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z,
    )
      .setFriction(friction)
      .setRestitution(0);
    this.world.createCollider(collider, body);
  }

  /** Create the player's car body. Rotation is locked: the controller owns yaw. */
  createCarBody(position: THREE.Vector3, yaw: number): RAPIER.RigidBody {
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      yaw,
    );
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0)
        .setAngularDamping(10)
        .setCcdEnabled(true)
        .enabledRotations(false, false, false),
    );
    // Roughly the car's footprint: 1.8 m wide, 4.4 m long.
    const collider = RAPIER.ColliderDesc.cuboid(0.9, 0.45, 2.2)
      .setTranslation(0, -0.1, 0)
      .setFriction(0.2)
      .setRestitution(0.05)
      .setDensity(220);
    this.world.createCollider(collider, body);
    return body;
  }

  step(): void {
    this.world.step();
  }

  dispose(): void {
    this.world.free();
  }
}
