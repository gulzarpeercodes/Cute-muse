import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { RoadSpline } from './RoadSpline';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { buildRibbon, flatMaterial, paintGeometry } from '../utils/geometry';

/**
 * Everything that makes the spline look and behave like a highway:
 * asphalt ribbon, shoulder apron, painted markings (yellow centre line,
 * white edge lines + lane dashes — as in reference image 2), metal
 * guardrails with posts and reflectors, chevron signs, and the static
 * Rapier colliders for the road surface and guardrails.
 */
export class Highway {
  readonly group = new THREE.Group();

  constructor(private readonly spline: RoadSpline) {
    this.group.add(this.buildShoulder());
    this.group.add(this.buildAsphalt());
    this.group.add(this.buildMarkings());
    this.group.add(this.buildLaneDashes());
    this.group.add(this.buildGuardrails());
    this.group.add(this.buildSigns());
  }

  // ------------------------------------------------------------------ meshes

  private buildShoulder(): THREE.Mesh {
    // Wide gravel/grass apron under the asphalt hides the terrain seam.
    const half = CONFIG.road.width / 2 + 2.6;
    const geometry = buildRibbon(this.spline.samples, [-half, half], -0.07);
    paintGeometry(geometry, 0x9aa578);
    const mesh = new THREE.Mesh(geometry, flatMaterial({ roughness: 1 }));
    mesh.receiveShadow = true;
    mesh.name = 'shoulder';
    return mesh;
  }

  private buildAsphalt(): THREE.Mesh {
    const half = CONFIG.road.width / 2;
    // Slight crown: centre a touch higher than the edges.
    const geometry = buildRibbon(
      this.spline.samples,
      [-half, -half / 2, 0, half / 2, half],
      (col) => (col === 2 ? 0.035 : col === 1 || col === 3 ? 0.02 : 0),
    );
    const material = new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(),
      roughness: 0.96,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'asphalt';
    return mesh;
  }

  private buildMarkings(): THREE.Group {
    const group = new THREE.Group();
    const half = CONFIG.road.width / 2;
    const markingMaterial = flatMaterial({
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const strips: { offsets: [number, number]; colour: number }[] = [
      // White edge lines
      { offsets: [half - 0.42, half - 0.22], colour: PALETTE.lineWhite },
      { offsets: [-(half - 0.22), -(half - 0.42)], colour: PALETTE.lineWhite },
      // Double yellow centre line (reference image 2)
      { offsets: [0.1, 0.28], colour: PALETTE.lineYellow },
      { offsets: [-0.28, -0.1], colour: PALETTE.lineYellow },
    ];
    for (const strip of strips) {
      const geometry = buildRibbon(this.spline.samples, strip.offsets, 0.045);
      paintGeometry(geometry, strip.colour);
      const mesh = new THREE.Mesh(geometry, markingMaterial);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private buildLaneDashes(): THREE.InstancedMesh {
    const dashGeometry = new THREE.BoxGeometry(0.16, 0.02, 3);
    paintGeometry(dashGeometry, PALETTE.lineWhite);
    const spacing = 9;
    const perSide = Math.floor(this.spline.length / spacing);
    const mesh = new THREE.InstancedMesh(
      dashGeometry,
      flatMaterial({ roughness: 0.7 }),
      perSide * 2,
    );
    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    let index = 0;
    for (const side of [1, -1]) {
      for (let i = 0; i < perSide; i++) {
        this.spline.sampleAt(i * spacing, side * CONFIG.road.laneDashOffset, out);
        out.position.y += 0.045;
        quaternion.setFromAxisAngle(up, out.yaw);
        matrix.compose(out.position, quaternion, scale);
        mesh.setMatrixAt(index++, matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.name = 'lane-dashes';
    return mesh;
  }

  private buildGuardrails(): THREE.Group {
    const group = new THREE.Group();
    const offset = CONFIG.road.guardrailOffset;
    const railMaterial = flatMaterial({
      roughness: 0.35,
      metalness: 0.65,
      side: THREE.DoubleSide,
    });

    for (const side of [1, -1]) {
      // Two horizontal steel bands following the curve.
      for (const [low, high] of [
        [0.32, 0.52],
        [0.58, 0.78],
      ] as const) {
        const geometry = buildRibbon(
          this.spline.samples,
          [side * offset, side * offset],
          (col) => (col === 0 ? low : high),
        );
        paintGeometry(geometry, PALETTE.guardrail);
        const band = new THREE.Mesh(geometry, railMaterial);
        band.castShadow = true;
        band.receiveShadow = true;
        group.add(band);
      }
    }

    // Posts + reflectors, instanced.
    const postSpacing = 6;
    const postsPerSide = Math.floor(this.spline.length / postSpacing);
    const postGeometry = new THREE.BoxGeometry(0.15, 0.8, 0.15);
    paintGeometry(postGeometry, PALETTE.guardrailPost);
    const posts = new THREE.InstancedMesh(
      postGeometry,
      flatMaterial({ roughness: 0.6, metalness: 0.4 }),
      postsPerSide * 2,
    );
    const reflectorGeometry = new THREE.BoxGeometry(0.05, 0.12, 0.18);
    paintGeometry(reflectorGeometry, 0xffffff);
    const reflectors = new THREE.InstancedMesh(
      reflectorGeometry,
      flatMaterial({ roughness: 0.3, emissive: 0x222222 }),
      postsPerSide * 2,
    );

    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    const red = new THREE.Color(0xe33b2e);
    const white = new THREE.Color(0xf5f5f5);
    let index = 0;
    for (const side of [1, -1]) {
      for (let i = 0; i < postsPerSide; i++) {
        this.spline.sampleAt(i * postSpacing, side * (offset + 0.16), out);
        quaternion.setFromAxisAngle(up, out.yaw);
        const postPos = out.position.clone();
        postPos.y += 0.4;
        matrix.compose(postPos, quaternion, scale);
        posts.setMatrixAt(index, matrix);

        // Reflector on the traffic-facing side of the rail.
        this.spline.sampleAt(i * postSpacing, side * (offset - 0.04), out);
        const reflPos = out.position.clone();
        reflPos.y += 0.68;
        matrix.compose(reflPos, quaternion, scale);
        reflectors.setMatrixAt(index, matrix);
        reflectors.setColorAt(index, i % 2 === 0 ? red : white);
        index++;
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    reflectors.instanceMatrix.needsUpdate = true;
    if (reflectors.instanceColor) reflectors.instanceColor.needsUpdate = true;
    posts.castShadow = true;
    posts.name = 'guardrail-posts';
    reflectors.name = 'guardrail-reflectors';
    group.add(posts, reflectors);
    return group;
  }

  private buildSigns(): THREE.Group {
    const group = new THREE.Group();
    const chevronTexture = makeChevronTexture();
    const speedTexture = makeSpeedLimitTexture(80);
    const postGeometry = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6);
    paintGeometry(postGeometry, PALETTE.guardrailPost);
    const postMaterial = flatMaterial({ roughness: 0.6, metalness: 0.4 });

    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };

    const addSign = (distance: number, side: number, texture: THREE.Texture, w: number, h: number) => {
      this.spline.sampleAt(distance, side * 8.4, out);
      const sign = new THREE.Group();
      const post = new THREE.Mesh(postGeometry, postMaterial);
      post.position.y = 1.1;
      post.castShadow = true;
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.06),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55 }),
      );
      board.position.y = 2.2 + h / 2 - 0.3;
      board.castShadow = true;
      sign.add(post, board);
      sign.position.copy(out.position);
      // Face oncoming traffic (drivers travel along +tangent on the right,
      // -tangent on the left in this two-way layout; face the nearer lane).
      sign.rotation.y = out.yaw + (side < 0 ? Math.PI : 0);
      group.add(sign);
    };

    const chevronSpacing = 230;
    for (let d = 90, i = 0; d < this.spline.length; d += chevronSpacing, i++) {
      addSign(d, i % 2 === 0 ? -1 : 1, chevronTexture, 1.5, 0.75);
    }
    for (let d = 320; d < this.spline.length; d += 640) {
      addSign(d, -1, speedTexture, 0.85, 1.05);
    }
    return group;
  }

  // ---------------------------------------------------------------- colliders

  /**
   * Static Rapier colliders: road surface segments the car rests on, and
   * guardrail segments that keep it on the highway. Segment boxes overlap
   * slightly so there are no gaps at joints.
   */
  registerColliders(physics: PhysicsWorld): void {
    const samples = this.spline.samples;
    const step = 4; // every 4th sample ≈ every 7–8 m
    const segLength = (this.spline.length / samples.length) * step;
    const basis = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3();
    const centre = new THREE.Vector3();

    for (let i = 0; i < samples.length; i += step) {
      const s = samples[i];
      up.crossVectors(s.tangent, s.left).normalize();
      basis.makeBasis(s.left, up, s.tangent);
      quaternion.setFromRotationMatrix(basis);

      // Road deck (a little wider than the asphalt, top at road height).
      centre.copy(s.position);
      centre.y -= 0.25;
      physics.addStaticBox(
        centre,
        quaternion,
        new THREE.Vector3(CONFIG.road.width / 2 + 1.2, 0.25, segLength / 2 + 0.7),
        1,
      );

      // Guardrails: low friction so the car slides along instead of sticking.
      for (const side of [1, -1]) {
        centre
          .copy(s.position)
          .addScaledVector(s.left, side * CONFIG.road.guardrailOffset);
        centre.y += 0.45;
        physics.addStaticBox(
          centre,
          quaternion,
          new THREE.Vector3(0.18, 0.5, segLength / 2 + 0.7),
          0.05,
        );
      }
    }
  }
}

// ------------------------------------------------------------------- textures

function makeAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3c4046';
  ctx.fillRect(0, 0, size, size);
  // Speckled aggregate so the surface doesn't look like flat plastic.
  for (let i = 0; i < 5200; i++) {
    const shade = 46 + Math.random() * 42;
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 8})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.6, 1.6);
  }
  // Faint darker tyre-polish bands where wheels run.
  for (const x of [0.2, 0.34, 0.66, 0.8]) {
    const gradient = ctx.createLinearGradient(size * (x - 0.05), 0, size * (x + 0.05), 0);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(0.5, 'rgba(0,0,0,0.16)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(size * (x - 0.05), 0, size * 0.1, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffc21c';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1c1c1c';
  ctx.lineWidth = 16;
  ctx.lineCap = 'square';
  for (const x of [52, 118, 184]) {
    ctx.beginPath();
    ctx.moveTo(x - 24, 24);
    ctx.lineTo(x + 18, 64);
    ctx.lineTo(x - 24, 104);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSpeedLimitTexture(limit: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 200;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f7f7f2';
  ctx.fillRect(0, 0, 160, 200);
  ctx.strokeStyle = '#d92323';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(80, 92, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1c1c1c';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(limit), 80, 96);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
