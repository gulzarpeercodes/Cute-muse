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
    // 120 Hz substeps (Game steps twice per 60 Hz tick): at 209 km/h the
    // car moves ~0.48 m per substep, so it cannot tunnel through the
    // guardrail or skip over road-deck seams.
    this.world.timestep = 1 / 120;
    this.world.numSolverIterations = 8;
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

  /**
   * Add an immovable convex hull from world-space points. Used for road
   * deck / guardrail segments: consecutive hulls share exact end faces, so
   * the surface the car slides along has no sawtooth joints to catch on
   * (overlapping boxes on a curve launched the car upwards).
   */
  addStaticHull(points: THREE.Vector3[], friction = 1): void {
    const vertices = new Float32Array(points.length * 3);
    points.forEach((pt, i) => {
      vertices[i * 3] = pt.x;
      vertices[i * 3 + 1] = pt.y;
      vertices[i * 3 + 2] = pt.z;
    });
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const desc = RAPIER.ColliderDesc.convexHull(vertices);
    if (!desc) throw new Error('convexHull collider failed');
    desc.setFriction(friction).setRestitution(0);
    this.world.createCollider(desc, body);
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
    // Roughly the car's footprint: 1.8 m wide, 4.4 m long. Rounded corners
    // so sliding along guardrail segment joints can't catch a sharp corner
    // and wedge the car upwards.
    const collider = RAPIER.ColliderDesc.roundCuboid(0.82, 0.37, 2.12, 0.08)
      .setTranslation(0, -0.1, 0)
      .setFriction(0)
      .setRestitution(0)
      .setDensity(220);
    this.world.createCollider(collider, body);
    return body;
  }

  step(): void {
    this.world.step();
  }

  /**
   * Ground detection: cast a ray straight down and return the distance to
   * the first collider hit (road deck), or null if nothing is below within
   * `maxDistance`. The car's own body is excluded.
   */
  raycastDown(
    origin: THREE.Vector3,
    maxDistance: number,
    excludeBody: RAPIER.RigidBody,
  ): number | null {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: 0, y: -1, z: 0 },
    );
    const hit = this.world.castRay(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      undefined,
      excludeBody,
    );
    return hit ? hit.timeOfImpact : null;
  }

  dispose(): void {
    this.world.free();
  }
}
