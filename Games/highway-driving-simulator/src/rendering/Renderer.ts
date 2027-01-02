import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isMobileClassDevice } from '../utils/device';

/**
 * Owns the WebGL renderer and camera. Quality choices for smooth browser
 * performance: capped pixel ratio, ACES filmic tone mapping for the warm
 * saturated look, soft shadows, and a far plane matched to the fog.
 */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelRatioCap());
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Image-based lighting from a tiny procedural room: gives car paint,
    // glass and guardrail metal real reflections instead of flat grey,
    // at negligible runtime cost (generated once, no HDR download).
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      CONFIG.camera.baseFov,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      3400,
    );
    this.camera.position.set(0, 4, -10);

    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
  }

  /** Desktop keeps full quality; mobile caps DPR for a stable frame rate. */
  private pixelRatioCap(): number {
    const cap = isMobileClassDevice()
      ? CONFIG.rendering.mobileMaxPixelRatio
      : CONFIG.rendering.maxPixelRatio;
    return Math.min(window.devicePixelRatio || 1, cap);
  }

  private onResize = (): void => {
    const width = this.container.clientWidth;
    const height = Math.max(this.container.clientHeight, 1);
    this.renderer.setPixelRatio(this.pixelRatioCap());
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
