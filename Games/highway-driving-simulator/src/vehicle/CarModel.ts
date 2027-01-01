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
    const paint = new THREE.MeshStandardMaterial({
      color: CONFIG.car.paintColour,
      roughness: 0.32,
      metalness: 0.25,
      flatShading: true,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x101a26,
      roughness: 0.12,
      metalness: 0.6,
      flatShading: true,
    });

    // Lower body: long bonnet, short deck — classic sports coupe silhouette.
    const lowerBody = this.extrudedProfile(
      [
        [-2.24, 0.24], [-2.28, 0.6], [-2.12, 0.86], [-1.2, 0.92],
        [0.7, 0.86], [1.8, 0.76], [2.24, 0.56], [2.3, 0.3],
        [2.12, 0.17], [-2.02, 0.17],
      ],
      1.84,
      0.09,
      paint,
    );
    // Glass cabin.
    const cabin = this.extrudedProfile(
      [
        [-1.28, 0.86], [-0.98, 1.28], [-0.3, 1.37], [0.42, 1.33],
        [1.08, 0.9], [1.16, 0.84], [-1.16, 0.84],
      ],
      1.5,
      0.08,
      glass,
    );
    // Painted roof panel over the glass.
    const roof = this.extrudedProfile(
      [
        [-1.02, 1.3], [-0.3, 1.43], [0.46, 1.39], [0.58, 1.3], [-0.9, 1.25],
      ],
      1.56,
      0.05,
      paint,
    );
    this.bodyGroup.add(lowerBody, cabin, roof);
  }

  private buildDetails(): void {
    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x1b1e24, roughness: 0.7, metalness: 0.2, flatShading: true,
    });
    const paint = new THREE.MeshStandardMaterial({
      color: CONFIG.car.paintColour, roughness: 0.32, metalness: 0.25, flatShading: true,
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

    // Bumpers, grille, side skirts
    addBox([1.8, 0.3, 0.3], [0, 0.36, 2.16], darkTrim);
    addBox([1.8, 0.32, 0.3], [0, 0.38, -2.18], darkTrim);
    addBox([1.05, 0.17, 0.08], [0, 0.58, 2.29], darkTrim);
    addBox([0.08, 0.16, 2.5], [0.9, 0.24, 0], darkTrim);
    addBox([0.08, 0.16, 2.5], [-0.9, 0.24, 0], darkTrim);

    // Lights
    addBox([0.46, 0.14, 0.07], [0.6, 0.68, 2.26], headlightMat, -0.18);
    addBox([0.46, 0.14, 0.07], [-0.6, 0.68, 2.26], headlightMat, -0.18);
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
    // Bonnet vents
    addBox([0.34, 0.04, 0.7], [0.42, 0.84, 1.45], darkTrim, -0.06);
    addBox([0.34, 0.04, 0.7], [-0.42, 0.84, 1.45], darkTrim, -0.06);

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
      color: 0x17181c, roughness: 0.95, flatShading: true,
    });
    const rim = new THREE.MeshStandardMaterial({
      color: 0xd7dde3, roughness: 0.3, metalness: 0.8, flatShading: true,
    });
    const spoke = new THREE.MeshStandardMaterial({
      color: 0x8f979f, roughness: 0.35, metalness: 0.8, flatShading: true,
    });

    const positions: [number, number, boolean][] = [
      [0.88, 1.42, true],
      [-0.88, 1.42, true],
      [0.88, -1.42, false],
      [-0.88, -1.42, false],
    ];

    for (const [x, z, isFront] of positions) {
      const steerGroup = new THREE.Group();
      steerGroup.position.set(x, this.wheelRadius, z);
      const spinGroup = new THREE.Group();

      const tyreMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(this.wheelRadius, this.wheelRadius, 0.27, 18),
        tyre,
      );
      tyreMesh.rotation.z = Math.PI / 2;
      const rimMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.21, 0.21, 0.29, 12),
        rim,
      );
      rimMesh.rotation.z = Math.PI / 2;
      spinGroup.add(tyreMesh, rimMesh);
      for (let i = 0; i < 3; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.09), spoke);
        bar.rotation.x = (i * Math.PI) / 3;
        spinGroup.add(bar);
      }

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
    gradient.addColorStop(0, 'rgba(10,20,10,0.5)');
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
  update(dt: number, speedMs: number, steering: number, roll: number, pitch: number): void {
    this.wheelAngle += (speedMs / this.wheelRadius) * dt;
    for (const spin of this.wheelSpinGroups) spin.rotation.x = this.wheelAngle;
    for (const steer of this.frontSteerGroups) steer.rotation.y = steering;
    this.bodyGroup.rotation.z = roll;
    this.bodyGroup.rotation.x = pitch;
  }
}
