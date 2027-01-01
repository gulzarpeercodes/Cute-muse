import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { SeededRandom } from '../utils/random';
import { flatMaterial, mergePainted, paintGeometry } from '../utils/geometry';

/**
 * Bright daylight look from reference image 2: gradient sky dome with a warm
 * sun glow, fluffy faceted low-poly clouds drifting slowly, directional
 * sunlight with soft shadows that follow the car, hemisphere fill light and
 * distance fog for depth.
 */
export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private readonly clouds: THREE.InstancedMesh;
  private readonly sunDirection = new THREE.Vector3(0.55, 0.72, 0.35).normalize();
  private cloudAngle = 0;

  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.Fog(PALETTE.fog, CONFIG.rendering.fogNear, CONFIG.rendering.fogFar);
    scene.background = new THREE.Color(PALETTE.skyHorizon);

    this.group.add(this.buildDome());

    const hemisphere = new THREE.HemisphereLight(0xcfe6f7, 0x6d8a5a, 0.85);
    this.group.add(hemisphere);

    this.sun = new THREE.DirectionalLight(PALETTE.sun, 2.35);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(CONFIG.rendering.shadowMapSize, CONFIG.rendering.shadowMapSize);
    const extent = CONFIG.rendering.shadowExtent;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.group.add(this.sun, this.sun.target);

    this.clouds = this.buildClouds();
    this.group.add(this.clouds);
  }

  private buildDome(): THREE.Mesh {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColour: { value: new THREE.Color(PALETTE.skyZenith) },
        horizonColour: { value: new THREE.Color(PALETTE.skyHorizon) },
        sunDirection: { value: this.sunDirection },
        sunColour: { value: new THREE.Color(0xffe9b0) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDirection;
        void main() {
          vWorldDirection = normalize((modelMatrix * vec4(position, 1.0)).xyz);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topColour;
        uniform vec3 horizonColour;
        uniform vec3 sunDirection;
        uniform vec3 sunColour;
        varying vec3 vWorldDirection;
        void main() {
          float h = clamp(vWorldDirection.y, 0.0, 1.0);
          vec3 colour = mix(horizonColour, topColour, pow(h, 0.62));
          float sunAmount = max(dot(normalize(vWorldDirection), sunDirection), 0.0);
          colour += sunColour * pow(sunAmount, 220.0) * 1.4;  // sun disc
          colour += sunColour * pow(sunAmount, 8.0) * 0.22;   // warm glow
          gl_FragColor = vec4(colour, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1600, 24, 14), material);
    dome.name = 'sky-dome';
    dome.renderOrder = -1;
    return dome;
  }

  private buildClouds(): THREE.InstancedMesh {
    // One fluffy cluster of flattened faceted spheres, instanced around the sky.
    const rng = new SeededRandom(60606);
    const parts: THREE.BufferGeometry[] = [];
    const puffs: [number, number, number, number][] = [
      [0, 0, 0, 7],
      [6.5, -0.8, 1.5, 5.2],
      [-6.5, -0.6, -1, 5.6],
      [2.5, 2.2, -1.5, 4.6],
      [-2.8, 1.9, 2, 4.2],
      [10.5, -1.6, -2, 3.6],
      [-10.5, -1.4, 1, 3.8],
    ];
    for (const [x, y, z, r] of puffs) {
      const puff = new THREE.IcosahedronGeometry(r, 1);
      puff.scale(1, 0.55, 1);
      puff.translate(x, y, z);
      parts.push(paintGeometry(puff, 0xffffff));
    }
    const geometry = mergePainted(parts);
    const material = flatMaterial({ roughness: 1, emissive: 0x9fb4c4, emissiveIntensity: 0.22 });
    const count = CONFIG.world.cloudCount;
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const angle = rng.range(0, Math.PI * 2);
      const radius = rng.range(360, 1100);
      position.set(
        Math.cos(angle) * radius,
        rng.range(210, 330),
        Math.sin(angle) * radius,
      );
      euler.set(0, rng.range(0, Math.PI * 2), 0);
      quaternion.setFromEuler(euler);
      const s = rng.range(1.1, 2.6);
      scale.set(s, s * rng.range(0.75, 1), s);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = 'clouds';
    return mesh;
  }

  /**
   * Keep the shadow camera centred on the car (snapped to texel steps to
   * avoid shimmering) and drift the clouds very slowly.
   */
  update(dt: number, focus: THREE.Vector3): void {
    const snap = 2;
    const fx = Math.round(focus.x / snap) * snap;
    const fz = Math.round(focus.z / snap) * snap;
    this.sun.position.set(
      fx + this.sunDirection.x * 220,
      focus.y + this.sunDirection.y * 220,
      fz + this.sunDirection.z * 220,
    );
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.target.updateMatrixWorld();

    this.cloudAngle += dt * 0.0016;
    this.clouds.rotation.y = this.cloudAngle;
  }
}
