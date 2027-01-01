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
    this.group.add(this.buildBushes());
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
        out.position.y = this.terrain.heightAt(out.position.x, out.position.z);
        positions.push(out.position.clone());
      } else {
        positions.push(this.scatter(minOffset, maxOffset));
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
    // Three pine variants — classic, tall/slim, short/bushy — each one
    // merged vertex-coloured geometry, instanced separately.
    const variantTiers: [number, number, number, number][][] = [
      // classic: radius, height, centreY, colour
      [[1.6,2.4,2.1,PALETTE.pineDark],[1.3,2.2,3.4,PALETTE.pineDark],
       [0.98,2.0,4.6,PALETTE.pine],[0.62,1.7,5.7,PALETTE.pineLight]],
      // tall & slim
      [[1.15,2.2,2.6,PALETTE.pineDark],[0.95,2.1,4.0,PALETTE.pine],
       [0.72,1.9,5.3,PALETTE.pine],[0.48,1.6,6.5,PALETTE.pineLight],
       [0.28,1.1,7.5,PALETTE.pineLight]],
      // short & bushy
      [[1.9,2.0,1.7,PALETTE.pineDark],[1.45,1.9,2.9,PALETTE.pine],
       [0.95,1.7,4.0,PALETTE.pineLight]],
    ];
    const group = new THREE.Group();
    const positions = this.clusteredPlacements(CONFIG.world.pineCount, 11.5, 165);
    const allPlacements: { position: THREE.Vector3; scale: number }[] = [];
    variantTiers.forEach((tiers, variant) => {
      const trunk = paintGeometry(
        new THREE.CylinderGeometry(0.13, 0.23, 1.6, 6).translate(0, 0.8, 0),
        PALETTE.trunk,
      );
      const parts = [trunk];
      for (const [radius, height, y, colour] of tiers) {
        const cone = new THREE.ConeGeometry(radius, height, 8);
        cone.translate(0, y, 0);
        jitterVertices(cone, 0.09, this.rng);
        parts.push(paintGeometry(cone, colour));
      }
      const geometry = mergePainted(parts);
      const mine = positions.filter((_, i) => i % 3 === variant);
      const placements = mine.map((position) => {
        position.y -= 0.25;
        const tint = new THREE.Color().setHSL(
          0.36 + this.rng.range(-0.035, 0.035), this.rng.range(0.22, 0.4),
          this.rng.range(0.72, 0.98),
        );
        const scale = this.rng.range(0.8, 1.65);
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
    const canopyColours = [0x2f7d40, 0x418c46, PALETTE.tealTree, 0x277a52];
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
    for (const position of this.clusteredPlacements(CONFIG.world.roundTreeCount, 17, 215, 0.5)) {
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
    const positions = this.clusteredPlacements(CONFIG.world.rockCount, 9.4, 110, 0.45);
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
      [0, 0.55, 0, 0.85, 0x2e6e38],
      [0.65, 0.42, 0.2, 0.6, 0x387a40],
      [-0.6, 0.45, -0.15, 0.62, 0x2a6334],
      [0.1, 0.85, -0.3, 0.55, 0x41854a],
    ];
    for (const [x, y, z, r, colour] of blobs) {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      blob.scale(1, 0.75, 1);
      blob.translate(x, y, z);
      jitterVertices(blob, 0.08, this.rng);
      parts.push(paintGeometry(blob, colour));
    }
    const geometry = mergePainted(parts);
    const placements = this.clusteredPlacements(520, 9.6, 80, 0.6).map((position) => {
      position.y -= 0.12;
      const tint = new THREE.Color().setHSL(
        0.35 + this.rng.range(-0.04, 0.04), 0.32, this.rng.range(0.74, 0.98));
      return { position, scale: this.rng.range(0.7, 1.7), tint };
    });
    return this.instanced(geometry, placements, true, 'bushes');
  }

  private buildGrassTufts(): THREE.InstancedMesh {
    const tuft = new THREE.ConeGeometry(0.32, 0.65, 5);
    tuft.translate(0, 0.3, 0);
    jitterVertices(tuft, 0.06, this.rng);
    paintGeometry(tuft, 0x3f8438);
    const geometry = mergePainted([tuft]);

    const placements = [];
    const tint = new THREE.Color();
    for (let i = 0; i < CONFIG.world.grassTuftCount; i++) {
      const position = this.scatter(8.9, 46);
      position.y -= 0.05;
      tint.setHSL(0.3 + this.rng.range(-0.04, 0.04), 0.35, this.rng.range(0.8, 1.0));
      placements.push({ position, scale: this.rng.range(0.7, 1.6), tint: tint.clone() });
    }
    return this.instanced(geometry, placements, false, 'grass-tufts');
  }
}
