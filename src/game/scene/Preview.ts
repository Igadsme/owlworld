import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import { damp, lerp } from '../../../shared/core/math';
import type { ClipName } from '../character/poses';
import { GeoBuilder } from '../render/geo';
import { CharacterView } from './CharacterView';

/** The live figure in the character editor: drag to turn, zooms in while editing the face. */
export class Preview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly plinth: THREE.BufferGeometry;
  private readonly view: CharacterView;
  private readonly sun: THREE.DirectionalLight;
  private readonly observer: ResizeObserver;
  private yaw = 0.35;
  private shownYaw = 0.35;
  private close = 0;
  private closeTarget = 0;
  private clip: ClipName = 'idle';
  private revertAt = 0;
  private raf = 0;
  private last = 0;
  private dragX: number | null = null;
  private readonly stopDrag = (): void => {
    this.dragX = null;
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    look: Appearance,
    shadows: boolean,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.view = new CharacterView(look, this.material, shadows);
    this.view.setDetail(1);
    this.plinth = new GeoBuilder()
      .cylinder(0.72, 0.76, 0.1, '#e9dcc0', { y: -0.1 }, 48)
      .cylinder(0.76, 0.78, 0.05, '#e9a72f', { y: -0.15 }, 48)
      .build();
    const plinth = new THREE.Mesh(this.plinth, this.material);
    plinth.receiveShadow = true;
    this.sun = new THREE.DirectionalLight('#fff2da', 2.7);
    this.sun.position.set(2.2, 4, 3.2);
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.02;
    Object.assign(this.sun.shadow.camera, {
      left: -1.4,
      right: 1.4,
      top: 2.4,
      bottom: -1,
      near: 0.5,
      far: 12,
    });
    const rim = new THREE.DirectionalLight('#a9c8ff', 0.9);
    rim.position.set(-3, 2.5, -3);
    this.scene.add(
      this.view.group,
      plinth,
      this.sun,
      rim,
      new THREE.HemisphereLight('#eef3ff', '#a08a68', 1.9),
    );
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement ?? canvas);
    this.resize();
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.stopDrag);
    canvas.addEventListener('pointercancel', this.stopDrag);
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly onDown = (event: PointerEvent): void => {
    this.dragX = event.clientX;
    this.canvas.setPointerCapture(event.pointerId);
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (this.dragX === null) return;
    this.yaw += (event.clientX - this.dragX) * 0.011;
    this.dragX = event.clientX;
  };

  turn(by: number): void {
    this.yaw += by;
  }

  setLook(look: Appearance): void {
    this.view.setLook(look);
  }

  /** Moves the camera to the face for head and hair, back out for clothes. */
  setFocus(focus: 'face' | 'body'): void {
    this.closeTarget = focus === 'face' ? 1 : 0;
  }

  play(clip: ClipName, seconds = 2.4): void {
    this.clip = clip;
    this.revertAt = performance.now() + seconds * 1000;
  }

  private resize(): void {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    const width = Math.max(1, box.width);
    const height = Math.max(1, box.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.clip !== 'idle' && now > this.revertAt) this.clip = 'idle';
    this.shownYaw = lerp(this.shownYaw, this.yaw, damp(14, dt));
    this.close = lerp(this.close, this.closeTarget, damp(5, dt));
    const moving = this.clip === 'walking' ? 1.6 : this.clip === 'running' ? 5 : 0;
    this.view.update(
      { x: 0, y: 0, z: 0, facing: Math.PI + this.shownYaw, clip: this.clip, speed: moving },
      dt,
    );
    // Narrow columns need more distance to fit the arms.
    const fit = Math.max(1, 0.62 / Math.max(0.2, this.camera.aspect));
    this.camera.position.set(0, lerp(1.05, 1.62, this.close), lerp(4.7, 1.75, this.close) * fit);
    this.camera.lookAt(0, lerp(0.87, 1.5, this.close), 0);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.stopDrag);
    this.canvas.removeEventListener('pointercancel', this.stopDrag);
    this.view.dispose();
    this.plinth.dispose();
    this.material.dispose();
    this.sun.dispose();
    this.renderer.dispose();
  }
}
