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
  /** All placements with object radius, for road-clearance audits. */
  readonly placements: { x: number; z: number; radius: number; kind: string }[] = [];
  private readonly rng = new SeededRandom(20270101);

  constructor(
    private readonly spline: RoadSpline,
    private readonly terrain: Terrain,
  ) {
    this.group.add(this.buildPines());
    this.group.add(this.buildRoundTrees());
    this.group.add(this.buildRocks());
    this.group.add(this.buildGrassTufts());
    this.group.add(this.buildBushes());
    this.group.add(this.buildGroundDetail());
  }

  /**
   * Road exclusion: a spot offset from one section of the closed loop
   * can still be inside another section where the road curves back.
   * Validate against the nearest point on the FULL spline: the object
   * (centre + radius) must clear the guardrail line everywhere. If it
   * doesn't, push it directly away from the road until it does.
   */
  private enforceRoadClearance(position: THREE.Vector3, radius: number, kind: string): THREE.Vector3 {
    const required = CONFIG.road.guardrailOffset + radius + 0.6;
    for (let iter = 0; iter < 6; iter++) {
      const near = this.spline.nearestRoadPointXZ(position.x, position.z);
      if (near.distance >= required) break;
      let dx = position.x - near.x;
      let dz = position.z - near.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.001) { dx = position.x; dz = position.z; }
      else { dx /= len; dz /= len; }
      const push = required - near.distance + 0.5;
      position.x += dx * push;
      position.z += dz * push;
    }
    position.y = this.terrain.heightAt(position.x, position.z);
    this.placements.push({ x: position.x, z: position.z, radius, kind });
    return position;
  }

  /** Random spot beside the road; `minOffset`/`maxOffset` are metres from centre. */
  private scatter(minOffset: number, maxOffset: number, radius = 2, kind = 'scatter'): THREE.Vector3 {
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
    return this.enforceRoadClearance(out.position.clone(), radius, kind);
  }

  /**
   * Clustered scatter: most placements gather around forest-cluster
   * centres along the road (dense groves + open meadows between), the
   * rest spread evenly. Reads far more natural than uniform noise.
   */
  private clusteredPlacements(
    count: number,
    minOffset: number,
    maxOffset: number,
    clusterShare = 0.65,
    radius = 2,
    kind = 'clustered',
  ): THREE.Vector3[] {
    const clusters: { distance: number; offset: number }[] = [];
    const clusterCount = Math.max(8, Math.floor(count / 26));
    for (let i = 0; i < clusterCount; i++) {
      clusters.push({
        distance: this.rng.range(0, this.spline.length),
        offset: this.rng.range(minOffset, maxOffset) * (this.rng.next() < 0.5 ? -1 : 1),
      });
    }
    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    const positions: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      if (this.rng.next() < clusterShare) {
        const c = clusters[Math.floor(this.rng.next() * clusters.length)];
        // Gaussian-ish falloff around the cluster centre.
        const spread = () => (this.rng.next() + this.rng.next() - 1) * 55;
        const distance = c.distance + spread();
        let offset = c.offset + (this.rng.next() + this.rng.next() - 1) * 34;
        if (Math.abs(offset) < minOffset) offset = Math.sign(offset || 1) * (minOffset + this.rng.range(0, 6));
        if (Math.abs(offset) > maxOffset + 40) offset = Math.sign(offset) * maxOffset;
        this.spline.sampleAt(distance, offset, out);
        positions.push(this.enforceRoadClearance(out.position.clone(), radius, kind));
      } else {
        positions.push(this.scatter(minOffset, maxOffset, radius, kind));
      }
    }
    return positions;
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
      // Slight random lean so no two trees stand identically.
      euler.set(
        this.rng.range(-0.045, 0.045),
        this.rng.range(0, Math.PI * 2),
        this.rng.range(-0.045, 0.045),
      );
      quaternion.setFromEuler(euler);
      scale.set(
        p.scale * this.rng.range(0.72, 1.3),
        p.scale * this.rng.range(0.82, 1.28),
        p.scale * this.rng.range(0.72, 1.3),
      );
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
      color: 0x1a2e1c,
      transparent: true,
      opacity: 0.22,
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
    // Six pine silhouettes so the forest never reads as copy-paste:
    // classic, tall/slim, short/bushy, sparse alpine, droopy wide,
    // and a young sapling. Each is one merged vertex-coloured geometry.
    const D = PALETTE.pineDark, M = PALETTE.pine, L = PALETTE.pineLight;
    const variantTiers: [number, number, number, number][][] = [
      // classic
      [[1.6,2.4,2.1,D],[1.3,2.2,3.4,D],[0.98,2.0,4.6,M],[0.62,1.7,5.7,L]],
      // tall & slim
      [[1.15,2.2,2.6,D],[0.95,2.1,4.0,M],[0.72,1.9,5.3,M],[0.48,1.6,6.5,L],[0.28,1.1,7.5,L]],
      // short & bushy
      [[1.9,2.0,1.7,D],[1.45,1.9,2.9,M],[0.95,1.7,4.0,L]],
      // sparse alpine (gaps between tiers, long trunk)
      [[1.25,1.5,3.0,D],[1.0,1.4,4.4,M],[0.72,1.3,5.7,M],[0.42,1.2,6.9,L]],
      // droopy wide (flattened tiers)
      [[2.05,1.5,1.9,D],[1.65,1.4,3.0,M],[1.15,1.3,4.05,M],[0.68,1.2,5.0,L]],
      // young sapling
      [[0.95,1.5,1.35,M],[0.68,1.35,2.35,M],[0.4,1.15,3.25,L]],
    ];
    const group = new THREE.Group();
    const positions = this.clusteredPlacements(CONFIG.world.pineCount, 14.5, 168, 0.65, 4.6, 'pine');
    const allPlacements: { position: THREE.Vector3; scale: number }[] = [];
    variantTiers.forEach((tiers, variant) => {
      const trunkH = variant === 3 ? 2.6 : variant === 5 ? 1.0 : 1.6;
      const trunk = paintGeometry(
        new THREE.CylinderGeometry(0.12, 0.24, trunkH, 6).translate(0, trunkH / 2, 0),
        PALETTE.trunk,
      );
      const parts = [trunk];
      for (const [radius, height, y, colour] of tiers) {
        const cone = new THREE.ConeGeometry(radius, height, 7 + (variant % 3));
        // Slight off-axis drift per tier: organic, not a stacked wedding cake.
        cone.translate(this.rng.range(-0.09, 0.09), y, this.rng.range(-0.09, 0.09));
        jitterVertices(cone, 0.11, this.rng);
        parts.push(paintGeometry(cone, colour));
      }
      const geometry = mergePainted(parts);
      const mine = positions.filter((_, i) => i % variantTiers.length === variant);
      const placements = mine.map((position) => {
        position.y -= 0.25;
        // Wide tint spread: deep blue-green through yellow-green.
        const tint = new THREE.Color().setHSL(
          0.35 + this.rng.range(-0.055, 0.045), this.rng.range(0.16, 0.38),
          this.rng.range(0.62, 1.02),
        );
        const scale = this.rng.range(0.7, 1.8);
        allPlacements.push({ position, scale });
        return { position, scale, tint };
      });
      group.add(this.instanced(geometry, placements, true, `pine-trees-${variant}`));
    });
    group.add(this.contactShadows(allPlacements, 1.7));
    return group;
  }

  private buildRoundTrees(): THREE.Group {
    // Faceted "blob" canopy (icosahedron clusters) in greens and teals.
    const trunk = paintGeometry(
      new THREE.CylinderGeometry(0.16, 0.3, 2.0, 6).translate(0, 1.0, 0),
      PALETTE.trunk,
    );
    const canopyColours = [0x38663a, 0x476f3d, PALETTE.tealTree, 0x315c3a];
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
    for (const position of this.clusteredPlacements(CONFIG.world.roundTreeCount, 20, 218, 0.5, 5.4, 'round-tree')) {
      position.y -= 0.25;
      tint.setHSL(0.35 + this.rng.range(-0.06, 0.02), 0.3, this.rng.range(0.74, 0.96));
      placements.push({ position, scale: this.rng.range(0.9, 1.8), tint: tint.clone() });
    }
    const group = new THREE.Group();
    group.add(this.instanced(geometry, placements, true, 'round-trees'));
    group.add(this.contactShadows(placements, 2.1));
    return group;
  }

  private buildRocks(): THREE.Group {
    const group = new THREE.Group();
    const positions = this.clusteredPlacements(CONFIG.world.rockCount, 12.4, 113, 0.45, 4.0, 'rock');
    for (let variant = 0; variant < 2; variant++) {
      const rock = new THREE.IcosahedronGeometry(1, variant === 0 ? 0 : 1);
      jitterVertices(rock, variant === 0 ? 0.24 : 0.16, this.rng);
      rock.scale(1, variant === 0 ? 0.72 : 0.58, 0.88);
      paintGeometry(rock, PALETTE.rock);
      const geometry = mergePainted([rock]);
      const placements = positions
        .filter((_, i) => i % 2 === variant)
        .map((position) => {
          position.y -= 0.18;
          const tint = new THREE.Color().setHSL(
            0.08, this.rng.range(0.02, 0.1), this.rng.range(0.7, 0.94));
          // Mostly small stones, the odd proper boulder.
          const scale = this.rng.next() < 0.12
            ? this.rng.range(1.8, 3.2)
            : this.rng.range(0.35, 1.6);
          return { position, scale, tint };
        });
      group.add(this.instanced(geometry, placements, true, `rocks-${variant}`));
    }
    return group;
  }

  /** Low faceted shrubs filling the roadside and meadow edges. */
  private buildBushes(): THREE.InstancedMesh {
    const parts: THREE.BufferGeometry[] = [];
    const blobs: [number, number, number, number, number][] = [
      [0, 0.55, 0, 0.85, 0x2f5c33],
      [0.65, 0.42, 0.2, 0.6, 0x3a6638],
      [-0.6, 0.45, -0.15, 0.62, 0x2a5230],
      [0.1, 0.85, -0.3, 0.55, 0x426e3e],
    ];
    for (const [x, y, z, r, colour] of blobs) {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      blob.scale(1, 0.75, 1);
      blob.translate(x, y, z);
      jitterVertices(blob, 0.08, this.rng);
      parts.push(paintGeometry(blob, colour));
    }
    const geometry = mergePainted(parts);
    const placements = this.clusteredPlacements(520, 12.6, 83, 0.6, 2.7, 'bush').map((position) => {
      position.y -= 0.12;
      const tint = new THREE.Color().setHSL(
        0.35 + this.rng.range(-0.04, 0.04), 0.32, this.rng.range(0.74, 0.98));
      return { position, scale: this.rng.range(0.7, 1.7), tint };
    });
    return this.instanced(geometry, placements, true, 'bushes');
  }

  /**
   * Subtle ground detail: wildflower specks in the meadows, fallen logs
   * and stumps in the groves. All instanced, a few hundred instances.
   */
  private buildGroundDetail(): THREE.Group {
    const group = new THREE.Group();

    // Wildflowers: tiny faceted heads on thin stems, sparing colour pops.
    const stem = paintGeometry(
      new THREE.CylinderGeometry(0.016, 0.022, 0.42, 4).translate(0, 0.21, 0), 0x3a5c33);
    const head = paintGeometry(
      new THREE.IcosahedronGeometry(0.085, 0).translate(0, 0.47, 0), 0xffffff);
    const flowerGeo = mergePainted([stem, head]);
    const flowerColours = [0xf5eeda, 0xf2c94c, 0xc9a0dc, 0xe88ca0];
    const flowers = this.clusteredPlacements(420, 12.2, 73, 0.55, 0.4, 'flower').map((position) => {
      const tint = new THREE.Color(
        flowerColours[Math.floor(this.rng.next() * flowerColours.length)]);
      return { position, scale: this.rng.range(0.8, 1.5), tint };
    });
    group.add(this.instanced(flowerGeo, flowers, false, 'wildflowers'));

    // Fallen logs: horizontal bark cylinders with pale cut ends.
    const logParts: THREE.BufferGeometry[] = [];
    const logBody = new THREE.CylinderGeometry(0.24, 0.3, 3.4, 7);
    logBody.rotateZ(Math.PI / 2);
    logBody.translate(0, 0.26, 0);
    jitterVertices(logBody, 0.04, this.rng);
    logParts.push(paintGeometry(logBody, 0x5d4030));
    for (const endX of [1.71, -1.71]) {
      const cap = new THREE.CircleGeometry(0.25, 9);
      cap.rotateY(endX > 0 ? Math.PI / 2 : -Math.PI / 2);
      cap.translate(endX, 0.26, 0);
      logParts.push(paintGeometry(cap, 0xc8a878));
    }
    const logs = this.clusteredPlacements(64, 15, 123, 0.7, 3.2, 'log').map((position) => {
      position.y -= 0.08;
      const tint = new THREE.Color().setHSL(0.07, 0.25, this.rng.range(0.75, 1));
      return { position, scale: this.rng.range(0.7, 1.5), tint };
    });
    group.add(this.instanced(mergePainted(logParts), logs, true, 'fallen-logs'));

    // Stumps.
    const stumpParts: THREE.BufferGeometry[] = [];
    const stumpBody = new THREE.CylinderGeometry(0.34, 0.44, 0.55, 8);
    stumpBody.translate(0, 0.27, 0);
    jitterVertices(stumpBody, 0.05, this.rng);
    stumpParts.push(paintGeometry(stumpBody, 0x64452e));
    const stumpTop = new THREE.CircleGeometry(0.33, 9);
    stumpTop.rotateX(-Math.PI / 2);
    stumpTop.translate(0, 0.56, 0);
    stumpParts.push(paintGeometry(stumpTop, 0xc8a878));
    const stumps = this.clusteredPlacements(90, 14, 113, 0.65, 0.9, 'stump').map((position) => {
      position.y -= 0.06;
      const tint = new THREE.Color().setHSL(0.07, 0.22, this.rng.range(0.78, 1));
      return { position, scale: this.rng.range(0.7, 1.6), tint };
    });
    group.add(this.instanced(mergePainted(stumpParts), stumps, true, 'stumps'));
    return group;
  }

  private buildGrassTufts(): THREE.InstancedMesh {
    // Three splayed blades per tuft reads as grass, not a green spike.
    const blades: THREE.BufferGeometry[] = [];
    for (const [ox, oz, tilt] of [[0, 0, 0], [0.16, 0.08, 0.35], [-0.15, -0.06, -0.3]] as const) {
      const blade = new THREE.ConeGeometry(0.17, 0.72, 5);
      blade.translate(0, 0.34, 0);
      blade.rotateZ(tilt);
      blade.translate(ox, 0, oz);
      jitterVertices(blade, 0.05, this.rng);
      blades.push(paintGeometry(blade, 0x42663a));
    }
    const geometry = mergePainted(blades);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.grassTuftCount; i++) {
      const position = this.scatter(11.9, 49, 1.0, 'grass');
      position.y -= 0.05;
      tint.setHSL(0.27 + this.rng.range(-0.06, 0.05), this.rng.range(0.2, 0.42), this.rng.range(0.66, 1.05));
      placements.push({ position, scale: this.rng.range(0.7, 1.6), tint: tint.clone() });
    }
    return this.instanced(geometry, placements, false, 'grass-tufts');
  }
}
