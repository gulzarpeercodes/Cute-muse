import * as THREE from 'three';
import { CONFIG } from '../game/config';

/**
 * Stylised placeholder sports coupe with realistic proportions, built from
 * extruded side profiles (not a single box): sculpted lower body, glass
 * cabin, painted roof, bumpers, grille, lights, spoiler, mirrors, exhausts
 * and four wheels that spin, with front wheels that steer visually.
 * Front of the car faces +Z; heading yaw rotates the whole group.
 */
export class CarModel {
  readonly group = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly frontSteerGroups: THREE.Group[] = [];
  /**
   * Parts hidden in hood-camera mode: bonnet vents and the headlight
   * cluster. From the bonnet mount they fill the bottom corners as
   * huge black slabs; hiding them leaves a clean bonnet strip.
   */
  private readonly hoodHiddenMeshes: THREE.Mesh[] = [];
  private readonly wheelSpinGroups: THREE.Group[] = [];
  private wheelAngle = 0;
  private readonly wheelRadius = 0.36;

  constructor() {
    this.group.add(this.bodyGroup);
    this.buildBody();
    this.buildDetails();
    this.buildWheels();
    this.group.add(this.buildContactShadow());
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
      }
    });
  }

  /** Hide bonnet vents + headlight cluster while in hood camera. */
  setHoodCameraMode(hood: boolean): void {
    for (const mesh of this.hoodHiddenMeshes) mesh.visible = !hood;
  }

  /** Extrude a side profile (x = length, front +x; y = height) across the width. */
  private extrudedProfile(
    points: [number, number][],
    width: number,
    bevel: number,
    material: THREE.Material,
  ): THREE.Mesh {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel * 0.9,
      bevelSegments: 2,
      steps: 1,
    });
    geometry.rotateY(-Math.PI / 2); // profile +x (front) -> +z
    geometry.translate(width / 2 - bevel, 0, 0);
    return new THREE.Mesh(geometry, material);
  }

  private buildBody(): void {
    const paint = new THREE.MeshPhysicalMaterial({
      color: CONFIG.car.paintColour,
      roughness: 0.52,
      metalness: 0.1,
      clearcoat: 0.35,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.22,
      specularIntensity: 0.3,
      flatShading: false,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x0d1826,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      flatShading: true,
    });

    // Lower body: long bonnet, short deck — classic sports coupe silhouette.
    const lowerBody = this.extrudedProfile(
      [
        [-2.26, 0.22], [-2.3, 0.58], [-2.14, 0.84], [-1.2, 0.9],
        [0.7, 0.84], [1.82, 0.73], [2.26, 0.53], [2.32, 0.28],
        [2.14, 0.15], [-2.04, 0.15],
      ],
      1.9,
      0.12,
      paint,
    );
    // Glass cabin.
    const cabin = this.extrudedProfile(
      [
        [-1.3, 0.84], [-1.0, 1.24], [-0.3, 1.32], [0.44, 1.28],
        [1.12, 0.88], [1.18, 0.82], [-1.18, 0.82],
      ],
      1.4,
      0.09,
      glass,
    );
    // Painted roof panel over the glass (calmer finish: the sloped rear
    // facet otherwise blows out to a white band from the chase camera).
    const roofPaint = paint.clone();
    roofPaint.roughness = 0.62;
    roofPaint.envMapIntensity = 0.08;
    roofPaint.clearcoat = 0.15;
    const roof = this.extrudedProfile(
      [
        [-1.04, 1.26], [-0.3, 1.38], [0.48, 1.34], [0.6, 1.26], [-0.92, 1.21],
      ],
      1.32,
      0.06,
      roofPaint,
    );
    this.bodyGroup.add(lowerBody, cabin, roof);
  }

  private buildDetails(): void {
    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x1b1e24, roughness: 0.7, metalness: 0.2, flatShading: true,
    });
    const paint = new THREE.MeshPhysicalMaterial({
      color: CONFIG.car.paintColour, roughness: 0.52, metalness: 0.1,
      clearcoat: 0.35, clearcoatRoughness: 0.22, envMapIntensity: 0.22,
      specularIntensity: 0.3, flatShading: true,
    });
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xd7dde3, roughness: 0.25, metalness: 0.85,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff6d8, emissive: 0xffedb5, emissiveIntensity: 1.6, roughness: 0.3,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      color: 0xff2a2a, emissive: 0xd40000, emissiveIntensity: 1.4, roughness: 0.3,
    });

    const addBox = (
      size: [number, number, number],
      pos: [number, number, number],
      material: THREE.Material,
      rotationX = 0,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...pos);
      mesh.rotation.x = rotationX;
      this.bodyGroup.add(mesh);
      return mesh;
    };

    // Bumpers: painted upper section wrapping the corners, dark lower
    // valance beneath — shaped, not slabs.
    addBox([1.86, 0.24, 0.34], [0, 0.46, 2.14], paint);
    addBox([1.78, 0.2, 0.3], [0, 0.27, 2.18], darkTrim);
    for (const x of [0.84, -0.84]) {
      const cornerF = addBox([0.26, 0.24, 0.44], [x, 0.46, 1.98], paint);
      cornerF.rotation.y = x > 0 ? -0.42 : 0.42;
      const cornerR = addBox([0.26, 0.26, 0.44], [x, 0.48, -2.0], paint);
      cornerR.rotation.y = x > 0 ? 0.42 : -0.42;
    }
    addBox([1.86, 0.26, 0.34], [0, 0.48, -2.16], paint);
    addBox([1.78, 0.22, 0.3], [0, 0.28, -2.2], darkTrim);
    // Front bumper corner intakes + rear reflector strips
    for (const x of [0.72, -0.72]) {
      addBox([0.36, 0.14, 0.06], [x, 0.3, 2.32], darkTrim);
      addBox([0.4, 0.05, 0.04], [x, 0.42, -2.34], taillightMat);
    }
    addBox([1.05, 0.17, 0.08], [0, 0.58, 2.29], darkTrim);
    addBox([0.08, 0.16, 2.5], [0.9, 0.24, 0], darkTrim);
    addBox([0.08, 0.16, 2.5], [-0.9, 0.24, 0], darkTrim);

    // Lights in dark swept housings
    for (const x of [0.62, -0.62]) {
      const housing = addBox([0.56, 0.2, 0.16], [x, 0.66, 2.2], darkTrim, -0.18);
      housing.rotation.y = x > 0 ? -0.22 : 0.22;
      const lens = addBox([0.48, 0.13, 0.06], [x, 0.68, 2.28], headlightMat, -0.18);
      lens.rotation.y = x > 0 ? -0.22 : 0.22;
      this.hoodHiddenMeshes.push(housing, lens);
      // Twin projector dots inside each lens
      for (const dx of [-0.12, 0.12]) {
        const proj = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10), chrome);
        proj.rotation.x = Math.PI / 2 - 0.18;
        proj.position.set(x + dx, 0.68, 2.32);
        this.bodyGroup.add(proj);
        this.hoodHiddenMeshes.push(proj);
      }
    }
    addBox([1.52, 0.13, 0.07], [0, 0.74, -2.3], taillightMat);

    // Rear spoiler on two struts
    addBox([0.07, 0.24, 0.2], [0.55, 0.98, -2.08], darkTrim);
    addBox([0.07, 0.24, 0.2], [-0.55, 0.98, -2.08], darkTrim);
    addBox([1.66, 0.06, 0.36], [0, 1.12, -2.1], paint, 0.1);

    // Mirrors
    addBox([0.2, 0.11, 0.09], [0.96, 1.02, 0.72], paint);
    addBox([0.2, 0.11, 0.09], [-0.96, 1.02, 0.72], paint);

    // Front splitter, rear diffuser, side stripes, door handles
    addBox([1.86, 0.09, 0.42], [0, 0.16, 2.22], darkTrim);
    addBox([1.7, 0.16, 0.3], [0, 0.2, -2.28], darkTrim);
    for (const x of [0.94, -0.94]) {
      addBox([0.03, 0.1, 2.9], [x, 0.62, -0.1], chrome);
      addBox([0.03, 0.05, 0.34], [x, 0.82, -0.55], darkTrim);
    }
    // Bonnet vents (hidden in hood-camera mode, see hoodHiddenMeshes)
    this.hoodHiddenMeshes.push(
      addBox([0.34, 0.04, 0.7], [0.42, 0.84, 1.45], darkTrim, -0.06),
      addBox([0.34, 0.04, 0.7], [-0.42, 0.84, 1.45], darkTrim, -0.06),
    );

    // Exhaust tips
    for (const x of [0.55, -0.55]) {
      const exhaust = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10),
        chrome,
      );
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(x, 0.24, -2.34);
      this.bodyGroup.add(exhaust);
    }

    // --- Milestone 01.5 detail pass ---
    const glassTrim = new THREE.MeshStandardMaterial({
      color: 0x0d1826, roughness: 0.15, metalness: 0.3, flatShading: true,
    });
    // A/B/C pillars + window divider so the glasshouse reads as windows.
    for (const x of [0.74, -0.74]) {
      addBox([0.05, 0.52, 0.09], [x, 1.1, 0.86], paint, 0.62);   // A-pillar
      addBox([0.05, 0.46, 0.08], [x, 1.12, -0.28], glassTrim);  // B-pillar
      addBox([0.05, 0.5, 0.12], [x, 1.08, -1.02], paint, -0.55); // C-pillar
      // Door shut-line + lower character crease
      addBox([0.02, 0.52, 0.03], [x * 1.24, 0.58, 0.62], darkTrim);
      addBox([0.02, 0.52, 0.03], [x * 1.24, 0.58, -0.78], darkTrim);
    }
    // Windshield header + rear window frame
    addBox([1.3, 0.07, 0.1], [0, 1.31, 0.54], paint, 0.5);
    // Dark tint band across the top of the windshield
    addBox([1.24, 0.16, 0.03], [0, 1.2, 0.72], glassTrim, 0.62);
    // Chrome window surround along the beltline
    for (const x of [0.72, -0.72]) {
      addBox([0.03, 0.035, 2.05], [x, 0.88, -0.08], chrome);
    }
    // Front intake mesh + DRL strips inside the headlights
    addBox([1.5, 0.2, 0.06], [0, 0.34, 2.3], glassTrim);
    for (const x of [0.6, -0.6]) {
      this.hoodHiddenMeshes.push(
        addBox([0.42, 0.045, 0.03], [x, 0.72, 2.31], headlightMat, -0.18),
        addBox([0.3, 0.09, 0.03], [x, 0.62, 2.31], glassTrim, -0.18),
      );
    }
    // Segmented taillights over a dark rear panel + number plates
    addBox([1.66, 0.24, 0.05], [0, 0.72, -2.29], glassTrim);
    for (const x of [-0.58, 0, 0.58]) {
      addBox([0.48, 0.11, 0.04], [x, 0.74, -2.32], taillightMat);
    }
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.5 });
    addBox([0.52, 0.14, 0.03], [0, 0.44, -2.34], plateMat);
    addBox([0.52, 0.14, 0.03], [0, 0.42, 2.34], plateMat);
    // Mirror glass + stalks
    for (const x of [1.0, -1.0]) {
      addBox([0.14, 0.04, 0.05], [x * 0.9, 0.98, 0.72], darkTrim);
      addBox([0.03, 0.09, 0.07], [x, 1.02, 0.68], glassTrim);
    }
    // Wheel-arch trim rings
    const archTrimMat = new THREE.MeshStandardMaterial({
      color: 0x14161a, roughness: 0.8, flatShading: true,
    });
    for (const x of [0.94, -0.94]) {
      for (const z of [1.42, -1.42]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.045, 6, 14, Math.PI), archTrimMat);
        ring.position.set(x, 0.38, z);
        ring.rotation.y = Math.PI / 2;
        this.bodyGroup.add(ring);
      }
    }

    // Dark wheel-arch discs behind the wheels
    const archMaterial = new THREE.MeshBasicMaterial({ color: 0x0d0f12 });
    for (const x of [0.93, -0.93]) {
      for (const z of [1.42, -1.42]) {
        const arch = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), archMaterial);
        arch.position.set(x, 0.38, z);
        arch.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
        this.bodyGroup.add(arch);
      }
    }
  }

  private buildWheels(): void {
    const tyre = new THREE.MeshStandardMaterial({
      color: 0x141519, roughness: 0.96, flatShading: true,
    });
    const rim = new THREE.MeshStandardMaterial({
      color: 0x8b939c, roughness: 0.32, metalness: 0.9, flatShading: true,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x3a3f46, roughness: 0.45, metalness: 0.7, flatShading: true,
    });
    const caliper = new THREE.MeshStandardMaterial({
      color: 0xc1271f, roughness: 0.5, flatShading: true,
    });

    const positions: [number, number, boolean][] = [
      [0.88, 1.42, true],
      [-0.88, 1.42, true],
      [0.88, -1.42, false],
      [-0.88, -1.42, false],
    ];

    for (const [x, z, isFront] of positions) {
      const side = Math.sign(x);
      const steerGroup = new THREE.Group();
      steerGroup.position.set(x, this.wheelRadius, z);
      const spinGroup = new THREE.Group();

      const tyreMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(this.wheelRadius, this.wheelRadius, 0.31, 26),
        tyre,
      );
      tyreMesh.rotation.z = Math.PI / 2;
      spinGroup.add(tyreMesh);
      // Tread blocks around the circumference.
      for (let t = 0; t < 16; t++) {
        const a = (t / 16) * Math.PI * 2;
        const block = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.11), tyre);
        block.position.set(0, Math.sin(a) * this.wheelRadius, Math.cos(a) * this.wheelRadius);
        block.rotation.x = -a;
        spinGroup.add(block);
      }
      // Rounded sidewall shoulders.
      for (const off of [0.145, -0.145]) {
        const shoulder = new THREE.Mesh(
          new THREE.TorusGeometry(this.wheelRadius - 0.045, 0.05, 7, 22), tyre);
        shoulder.rotation.y = Math.PI / 2;
        shoulder.position.x = off;
        spinGroup.add(shoulder);
      }
      // Brake disc + caliper behind the spokes.
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.05, 18), darkMetal);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * 0.06;
      spinGroup.add(disc);
      const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.1), caliper);
      cal.position.set(side * 0.1, 0.05, -0.13);
      spinGroup.add(cal);
      // Rim lip + five split spokes + hub, on the outer face.
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.032, 7, 22), rim);
      lip.rotation.y = Math.PI / 2;
      lip.position.x = side * 0.14;
      spinGroup.add(lip);
      for (let i = 0; i < 5; i++) {
        const spokeGroup = new THREE.Group();
        spokeGroup.rotation.x = (i * Math.PI * 2) / 5;
        for (const split of [-0.055, 0.055]) {
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.21, 0.045), rim);
          spoke.position.set(side * 0.135, 0.115, split);
          spoke.rotation.x = split * 2.2;
          spokeGroup.add(spoke);
        }
        spinGroup.add(spokeGroup);
      }
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.06, 12), darkMetal);
      hub.rotation.z = Math.PI / 2;
      hub.position.x = side * 0.14;
      spinGroup.add(hub);

      steerGroup.add(spinGroup);
      this.bodyGroup.add(steerGroup);
      this.wheelSpinGroups.push(spinGroup);
      if (isFront) this.frontSteerGroups.push(steerGroup);
    }
  }

  /** Soft blob shadow that grounds the car even where the sun shadow is soft. */
  private buildContactShadow(): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(8,14,8,0.46)');
    gradient.addColorStop(0.7, 'rgba(10,20,10,0.28)');
    gradient.addColorStop(1, 'rgba(10,20,10,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 5.4),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.03;
    mesh.renderOrder = 2;
    mesh.castShadow = false;
    return mesh;
  }

  /** Spin/steer wheels and apply subtle body roll & pitch. Called per frame. */
  update(dt: number, speedMs: number, steering: number, roll: number, pitch: number, bodyY = 0): void {
    this.wheelAngle += (speedMs / this.wheelRadius) * dt;
    for (const spin of this.wheelSpinGroups) spin.rotation.x = this.wheelAngle;
    for (const steer of this.frontSteerGroups) steer.rotation.y = steering;
    this.bodyGroup.rotation.z = roll;
    this.bodyGroup.rotation.x = pitch;
    this.bodyGroup.position.y = bodyY;
  }
}
