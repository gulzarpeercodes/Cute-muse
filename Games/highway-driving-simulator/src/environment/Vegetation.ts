import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { RoadSpline } from './RoadSpline';
import { Terrain } from './Terrain';
import { SeededRandom } from '../utils/random';
import { flatMaterial, jitterVertices, mergePainted, paintGeometry } from '../utils/geometry';

/**
 * Pine forests (dominant, reference image 2) + rounded faceted trees on the
 * hills (reference image 1), plus grey rocks and grass tufts.
 *
 * Everything is instanced: thousands of trees/rocks/tufts cost a handful of
 * draw calls. Each tree type is one merged, vertex-coloured geometry
 * (trunk + foliage) drawn with per-instance tint variation. A soft dark
 * blob under every tree fakes ambient occlusion where it meets the ground.
 */
export class Vegetation {
  readonly group = new THREE.Group();
  private readonly rng = new SeededRandom(20270101);

  constructor(
    private readonly spline: RoadSpline,
    private readonly terrain: Terrain,
  ) {
    this.group.add(this.buildPines());
    this.group.add(this.buildRoundTrees());
    this.group.add(this.buildRocks());
    this.group.add(this.buildGrassTufts());
  }

  /** Random spot beside the road; `minOffset`/`maxOffset` are metres from centre. */
  private scatter(minOffset: number, maxOffset: number): THREE.Vector3 {
    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    const distance = this.rng.range(0, this.spline.length);
    // Bias towards the road so forests feel dense where the driver looks.
    const t = Math.pow(this.rng.next(), 1.6);
    const offset = (minOffset + t * (maxOffset - minOffset)) * (this.rng.next() < 0.5 ? -1 : 1);
    this.spline.sampleAt(distance, offset, out);
    out.position.y = this.terrain.heightAt(out.position.x, out.position.z);
    return out.position;
  }

  private instanced(
    geometry: THREE.BufferGeometry,
    placements: { position: THREE.Vector3; scale: number; tint: THREE.Color }[],
    castShadow: boolean,
    name: string,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, flatMaterial({ roughness: 1 }), placements.length);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    placements.forEach((p, i) => {
      euler.set(0, this.rng.range(0, Math.PI * 2), 0);
      quaternion.setFromEuler(euler);
      scale.set(p.scale * this.rng.range(0.85, 1.15), p.scale, p.scale * this.rng.range(0.85, 1.15));
      matrix.compose(p.position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, p.tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    return mesh;
  }

  /** Dark ground blobs under trees = cheap baked ambient occlusion. */
  private contactShadows(
    placements: { position: THREE.Vector3; scale: number }[],
    radius: number,
  ): THREE.InstancedMesh {
    const geometry = new THREE.CircleGeometry(radius, 10);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: 0x14401c,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3();
    placements.forEach((p, i) => {
      pos.copy(p.position);
      pos.y += 0.06;
      scale.setScalar(p.scale);
      matrix.compose(pos, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.renderOrder = 1;
    mesh.name = 'tree-contact-shadows';
    return mesh;
  }

  private buildPines(): THREE.Group {
    // Trunk + three stacked faceted cones, vertex-coloured, merged.
    const trunk = paintGeometry(
      new THREE.CylinderGeometry(0.14, 0.22, 1.4, 6).translate(0, 0.7, 0),
      PALETTE.trunk,
    );
    const tiers: [number, number, number, number][] = [
      // radius, height, centreY, colour
      [1.6, 2.4, 2.1, PALETTE.pineDark],
      [1.3, 2.2, 3.4, PALETTE.pineDark],
      [0.98, 2.0, 4.6, PALETTE.pine],
      [0.62, 1.7, 5.7, PALETTE.pineLight],
    ];
    const parts = [trunk];
    for (const [radius, height, y, colour] of tiers) {
      const cone = new THREE.ConeGeometry(radius, height, 8);
      cone.translate(0, y, 0);
      jitterVertices(cone, 0.07, this.rng);
      parts.push(paintGeometry(cone, colour));
    }
    const geometry = mergePainted(parts);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.pineCount; i++) {
      const position = this.scatter(11, 150);
      position.y -= 0.25;
      tint.setHSL(0.36 + this.rng.range(-0.03, 0.03), 0.28, this.rng.range(0.8, 1.0));
      placements.push({ position, scale: this.rng.range(0.85, 1.9), tint: tint.clone() });
    }
    const group = new THREE.Group();
    group.add(this.instanced(geometry, placements, true, 'pine-trees'));
    group.add(this.contactShadows(placements, 1.7));
    return group;
  }

  private buildRoundTrees(): THREE.Group {
    // Faceted "blob" canopy (icosahedron clusters) in greens and teals.
    const trunk = paintGeometry(
      new THREE.CylinderGeometry(0.16, 0.3, 2.0, 6).translate(0, 1.0, 0),
      PALETTE.trunk,
    );
    const canopyColours = [0x35924b, 0x4da653, PALETTE.tealTree, 0x2b8a5e];
    const parts = [trunk];
    const blobs: [number, number, number, number][] = [
      [0, 3.4, 0, 1.9],
      [1.15, 2.7, 0.3, 1.25],
      [-1.05, 2.85, -0.25, 1.15],
      [0.25, 4.45, -0.4, 1.2],
    ];
    blobs.forEach(([x, y, z, r], i) => {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      blob.translate(x, y, z);
      jitterVertices(blob, 0.12, this.rng);
      parts.push(paintGeometry(blob, canopyColours[i % canopyColours.length]));
    });
    const geometry = mergePainted(parts);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.roundTreeCount; i++) {
      const position = this.scatter(16, 210);
      position.y -= 0.25;
      tint.setHSL(0.35 + this.rng.range(-0.06, 0.02), 0.3, this.rng.range(0.82, 1.0));
      placements.push({ position, scale: this.rng.range(0.9, 1.8), tint: tint.clone() });
    }
    const group = new THREE.Group();
    group.add(this.instanced(geometry, placements, true, 'round-trees'));
    group.add(this.contactShadows(placements, 2.1));
    return group;
  }

  private buildRocks(): THREE.InstancedMesh {
    const rock = new THREE.IcosahedronGeometry(1, 0);
    jitterVertices(rock, 0.22, this.rng);
    rock.scale(1, 0.72, 1);
    paintGeometry(rock, PALETTE.rock);
    const geometry = mergePainted([rock]);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.rockCount; i++) {
      const position = this.scatter(8.5, 90);
      position.y -= 0.15;
      tint.setHSL(0.08, this.rng.range(0.02, 0.1), this.rng.range(0.78, 0.98));
      placements.push({ position, scale: this.rng.range(0.35, 1.7), tint: tint.clone() });
    }
    return this.instanced(geometry, placements, true, 'rocks');
  }

  private buildGrassTufts(): THREE.InstancedMesh {
    const tuft = new THREE.ConeGeometry(0.32, 0.65, 5);
    tuft.translate(0, 0.3, 0);
    jitterVertices(tuft, 0.06, this.rng);
    paintGeometry(tuft, 0x4f9c40);
    const geometry = mergePainted([tuft]);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.grassTuftCount; i++) {
      const position = this.scatter(7.6, 42);
      position.y -= 0.05;
      tint.setHSL(0.3 + this.rng.range(-0.04, 0.04), 0.35, this.rng.range(0.8, 1.0));
      placements.push({ position, scale: this.rng.range(0.7, 1.6), tint: tint.clone() });
    }
    return this.instanced(geometry, placements, false, 'grass-tufts');
  }
}
