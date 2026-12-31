import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Appearance } from '../../../shared/core/appearance';
import { damp, lerp } from '../../../shared/core/math';
import type { ClipName } from '../character/poses';
import { openPeople, type PeopleKit } from '../character/material';
import { GeoBuilder } from '../render/geo';
import { ResolutionGovernor } from './governor';
import { CharacterView } from './CharacterView';

/** How the figure is lit: evenly, or as at an hour on campus. */
export type PreviewLight = 'studio' | 'noon' | 'evening' | 'night';
const LIGHTS: Record<
  PreviewLight,
  {
    sun: string;
    power: number;
    from: [number, number, number];
    rim: string;
    rimPower: number;
    room: number;
  }
> = {
  studio: {
    sun: '#fff2e2',
    power: 2.6,
    from: [2.2, 4, 3.2],
    rim: '#a9c8ff',
    rimPower: 0.9,
    room: 0.55,
  },
  noon: {
    sun: '#fff8ea',
    power: 3.6,
    from: [1, 5, 1.6],
    rim: '#bfd6ff',
    rimPower: 0.7,
    room: 0.45,
  },
  evening: {
    sun: '#ffb06a',
    power: 3,
    from: [4, 1.5, 1.8],
    rim: '#7d92d6',
    rimPower: 1,
    room: 0.28,
  },
  night: {
    sun: '#ffd9a0',
    power: 1.1,
    from: [0.6, 4, 1.2],
    rim: '#5f7fd0',
    rimPower: 0.8,
    room: 0.1,
  },
};

/** The live figure in the character editor: drag to turn, zooms in while editing the face. */
export class Preview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  private readonly material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
  });
  private readonly plinth: THREE.BufferGeometry;
  private view: CharacterView | null = null;
  private kit: PeopleKit | null = null;
  private readonly room: THREE.WebGLRenderTarget;
  private look: Appearance;
  private gone = false;
  private readonly sun: THREE.DirectionalLight;
  private readonly rim = new THREE.DirectionalLight('#a9c8ff', 0.9);
  private readonly observer: ResizeObserver;
  private yaw = 0.35;
  private shownYaw = 0.35;
  private close = 0;
  private closeTarget = 0;
  private clip: ClipName = 'idle';
  private revertAt = 0;
  private raf = 0;
  private last = 0;
  /** Fewer pixels, then fewer pictures, when drawing takes so long that the page stops answering. */
  private readonly governor = new ResolutionGovernor(0.4);
  private drew = false;
  private rest = 0;
  private idle = 0;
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
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.look = look;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.room = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.room.texture;
    this.scene.environmentIntensity = 0.55;
    openPeople({ rich: shadows, direct: true, renderer: this.renderer })
      .then((kit) => {
        if (this.gone) {
          kit.dispose();
          return;
        }
        this.kit = kit;
        this.view = new CharacterView(this.look, kit, shadows);
        this.scene.add(this.view.group);
        void this.view.ready.then(() => (this.canvas.dataset.ready = 'true'));
      })
      .catch((error: unknown) => {
        if (!this.gone) console.error(error);
      });
    this.plinth = new GeoBuilder()
      .cylinder(0.62, 0.64, 0.05, '#b9b4a9', { y: -0.05 }, 64)
      .cylinder(0.64, 0.66, 0.05, '#8d887d', { y: -0.1 }, 64)
      .build();
    const plinth = new THREE.Mesh(this.plinth, this.material);
    plinth.receiveShadow = true;
    this.sun = new THREE.DirectionalLight('#fff2e2', 2.6);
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
    const { rim } = this;
    rim.position.set(-3, 2.5, -3);
    this.scene.add(plinth, this.sun, rim, new THREE.HemisphereLight('#eef3ff', '#a08a68', 0.35));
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
    this.look = look;
    this.view?.setLook(look);
  }

  setLight(light: PreviewLight): void {
    const { sun, power, from, rim, rimPower, room } = LIGHTS[light];
    this.sun.color.set(sun);
    this.sun.intensity = power;
    this.sun.position.set(...from);
    this.rim.color.set(rim);
    this.rim.intensity = rimPower;
    this.scene.environmentIntensity = room;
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.governor.scale);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    // What passed since a picture was drawn is what it cost, up to the next refresh of the screen.
    const cost = now - (this.last || now);
    if (this.drew) {
      if (this.governor.observe(cost, 34)) this.resize();
      this.rest = cost > 90 ? 4 : 0;
    }
    this.drew = this.rest <= 0;
    if (!this.drew) {
      this.rest -= 1;
      this.last = now;
      this.idle += cost;
      return;
    }
    const dt = Math.min(0.1, (cost + this.idle) / 1000);
    this.idle = 0;
    this.last = now;
    if (this.clip !== 'idle' && now > this.revertAt) this.clip = 'idle';
    this.shownYaw = lerp(this.shownYaw, this.yaw, damp(14, dt));
    this.close = lerp(this.close, this.closeTarget, damp(5, dt));
    const moving = this.clip === 'walking' ? 1.6 : this.clip === 'running' ? 5 : 0;
    this.view?.update(
      { x: 0, y: 0, z: 0, facing: Math.PI + this.shownYaw, clip: this.clip, speed: moving },
      dt,
    );
    // Narrow columns need more distance to fit the arms.
    const fit = Math.max(1, 0.62 / Math.max(0.2, this.camera.aspect));
    const face = (this.view?.height ?? 1.75) - 0.11;
    this.camera.position.set(
      0,
      lerp(1.15, face + 0.02, this.close),
      lerp(4.6, 1.05, this.close) * fit,
    );
    this.camera.lookAt(0, lerp(0.92, face, this.close), 0);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.stopDrag);
    this.canvas.removeEventListener('pointercancel', this.stopDrag);
    this.gone = true;
    this.view?.dispose();
    this.kit?.dispose();
    this.room.dispose();
    this.plinth.dispose();
    this.material.dispose();
    this.sun.dispose();
    this.renderer.dispose();
  }
}
