import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { SeededRandom } from '../utils/random';
import { isMobileClassDevice } from '../utils/device';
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
  private readonly clouds: THREE.Group;
  private readonly sunDirection = new THREE.Vector3(0.55, 0.72, 0.35).normalize();
  private cloudAngle = 0;

  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.Fog(PALETTE.fog, CONFIG.rendering.fogNear, CONFIG.rendering.fogFar);
    scene.background = new THREE.Color(PALETTE.skyHorizon);

    this.group.add(this.buildDome());

    const hemisphere = new THREE.HemisphereLight(0xc4dcee, 0x4a5a3e, 0.85);
    this.group.add(hemisphere);

    this.sun = new THREE.DirectionalLight(PALETTE.sun, 2.45);
    this.sun.castShadow = true;
    const shadowSize = isMobileClassDevice()
      ? CONFIG.rendering.mobileShadowMapSize
      : CONFIG.rendering.shadowMapSize;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const extent = CONFIG.rendering.shadowExtent;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.00015;
    this.sun.shadow.normalBias = 0.18;
    // Softer, less harsh shadows: partial intensity + wide soft radius,
    // with the hemisphere fill lifting the shaded side naturally.
    this.sun.shadow.intensity = 0.78;
    this.sun.shadow.radius = 6;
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
          float h = clamp(vWorldDirection.y, -0.08, 1.0);
          vec3 colour = mix(horizonColour, topColour, pow(max(h, 0.0), 0.55));
          // Pale warm band hugging the horizon for atmospheric depth.
          colour = mix(vec3(0.96, 0.93, 0.84), colour, smoothstep(-0.02, 0.16, h));
          float sunAmount = max(dot(normalize(vWorldDirection), sunDirection), 0.0);
          colour += sunColour * pow(sunAmount, 650.0) * 2.2;  // sun disc
          colour += sunColour * pow(sunAmount, 90.0) * 0.35;  // inner halo
          colour += sunColour * pow(sunAmount, 6.0) * 0.16;   // warm glow
          gl_FragColor = vec4(colour, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1600, 24, 14), material);
    dome.name = 'sky-dome';
    dome.renderOrder = -1;
    return dome;
  }

  private buildClouds(): THREE.Group {
    // Two fluffy cluster variants (tall cumulus + wide flat-bottomed),
    // instanced around the sky. Lower puffs are painted blue-grey so the
    // clouds have shaded undersides instead of reading as white blobs.
    const rng = new SeededRandom(60606);
    const group = new THREE.Group();
    const variants: [number, number, number, number][][] = [
      // [x, y, z, radius] puffs — tall cumulus
      [[0,0,0,7],[6.5,-1.2,1.5,5.2],[-6.5,-1,-1,5.6],[2.5,2.6,-1.5,4.8],
       [-2.8,2.3,2,4.4],[0.5,4.6,0,3.6],[10.5,-2,-2,3.6],[-10.5,-1.8,1,3.8]],
      // wide, flatter base
      [[0,0,0,6],[7,-0.6,0,5],[-7,-0.5,0.5,5.2],[13,-1.2,-1,3.8],
       [-13,-1,1,4],[3,1.8,-1,4.2],[-3.5,1.6,1.5,3.9]],
    ];
    const material = flatMaterial({
      roughness: 1, emissive: 0x8fa8bc, emissiveIntensity: 0.16,
      transparent: true, opacity: 0.96,
    });
    const total = CONFIG.world.cloudCount;
    variants.forEach((puffs, variantIndex) => {
      const parts: THREE.BufferGeometry[] = [];
      for (const [x, y, z, r] of puffs) {
        const puff = new THREE.IcosahedronGeometry(r, 1);
        puff.scale(1, 0.58, 1);
        puff.translate(x, y, z);
        // Shade by height: bright tops, blue-grey bellies.
        const shade = y > 1.5 ? 0xffffff : y > -0.5 ? 0xf2f6fa : 0xd7e3ee;
        parts.push(paintGeometry(puff, shade));
      }
      const geometry = mergePainted(parts);
      const count = variantIndex === 0 ? Math.ceil(total / 2) : Math.floor(total / 2);
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      const matrix = new THREE.Matrix4();
      const quaternion = new THREE.Quaternion();
      const euler = new THREE.Euler();
      const position = new THREE.Vector3();
      const scale = new THREE.Vector3();
      const tint = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const angle = rng.range(0, Math.PI * 2);
        const radius = rng.range(320, 1050);
        position.set(Math.cos(angle) * radius, rng.range(175, 300), Math.sin(angle) * radius);
        euler.set(0, rng.range(0, Math.PI * 2), 0);
        quaternion.setFromEuler(euler);
        const sc = rng.range(1.5, 3.4);
        scale.set(sc * rng.range(0.9, 1.3), sc * rng.range(0.7, 1), sc);
        matrix.compose(position, quaternion, scale);
        mesh.setMatrixAt(i, matrix);
        tint.setHSL(0.58, rng.range(0.04, 0.12), rng.range(0.88, 1));
        mesh.setColorAt(i, tint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `clouds-${variantIndex}`;
      group.add(mesh);
    });
    return group;
  }

  /**
   * Keep the shadow camera centred on the car (snapped to texel steps to
   * avoid shimmering) and drift the clouds very slowly.
   */
  update(dt: number, focus: THREE.Vector3): void {
    // Snap to one shadow texel so the shadow map doesn't swim/shimmer
    // as the camera moves, without the visible jumps of a coarse grid.
    const snap = (CONFIG.rendering.shadowExtent * 2) / CONFIG.rendering.shadowMapSize;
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
