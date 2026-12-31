import * as THREE from 'three';
import { clamp } from '../../../shared/core/math';
import { campusOf } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';
import { type PhotoMark, useGameStore } from '../../state/store';
import { getAudio } from '../audio/AudioEngine';
import { getClient } from '../client/GameClient';
import { Controller, PAD_BACK, PAD_CONFIRM, PAD_START } from '../input/Controller';
import { Pipeline } from '../render/pipeline';
import { DISTANCE, EYE_PITCH, PITCH } from './CameraRig';
import { FrameLimiter, ResolutionGovernor } from './governor';
import { Stage } from './Stage';

const PIXEL_CAP = { low: 1, medium: 1.5, high: 2, ultra: 2 } as const;
const MENU_FPS = 30;
const PAUSED_FPS = 12;
/** Milliseconds. */
const SLOW_FRAME = 60;
const MENU_REST = 1200;

export interface FrameStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  scale: number;
}

/** What the browser says it draws with, or an empty text when it cannot draw in 3D at all. */
export function rendererName(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return '';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

/** True when WebGL runs on the CPU, where the menu should not spend effort on a live backdrop. */
export function isSoftwareRenderer(): boolean {
  const name = rendererName();
  return name === '' || /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

/** The campus the visit is on, or the one picked in the menu. */
function startingCampus(): CampusId {
  const client = getClient();
  const { campus, self } = useGameStore.getState();
  return client && self ? campusOf(client.zone) : (campus ?? 'kennesaw');
}

/**
 * The WebGL surface: renderer, frame loop, camera controls, adaptive resolution, and recovery when
 * the browser takes the graphics context away.
 */
export class Viewport {
  readonly stage: Stage;
  readonly stats: FrameStats = {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    scale: 1,
  };
  private readonly renderer: THREE.WebGLRenderer;
  /** Null when light effects are off: the scene then goes straight to the screen. */
  private readonly pipeline: Pipeline | null;
  private readonly governor = new ResolutionGovernor();
  private readonly limiter = new FrameLimiter();
  private readonly observer: ResizeObserver;
  private readonly cleanups: (() => void)[] = [];
  private readonly quality;
  private width = 1;
  private height = 1;
  private raf = 0;
  private last = 0;
  private lost = false;
  /** Milliseconds before the view behind the menu is drawn again, and the last frame that set it. */
  private rest = 0;
  private menuFrame = 0;
  private disposed = false;
  private appliedRatio = 0;
  private shooting = false;
  private drag: { id: number; x: number; y: number } | null = null;
  private framesDrawn = 0;
  private readonly controller = new Controller();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    labels: HTMLElement,
    private readonly reload: () => void,
  ) {
    const { settings } = useGameStore.getState();
    this.quality = settings.graphicsQuality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // With light effects on, edges are smoothed in the buffer those work on.
      antialias: this.quality !== 'low' && settings.effects === 'off',
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = settings.shadows !== 'off';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor('#1d2233');
    this.pipeline =
      settings.effects === 'off' ? null : new Pipeline(this.quality, settings.effects);
    this.stage = new Stage(settings, labels, this.renderer);
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(canvas.parentElement ?? canvas);
    this.measure();
    this.bind();
  }

  async load(): Promise<void> {
    if (useGameStore.getState().phase === 'PLAYING')
      useGameStore.setState({ graphicsReady: false });
    await this.stage.load(startingCampus(), (fraction, label) => {
      if (!this.disposed) useGameStore.setState({ loading: { fraction, label } });
    });
    if (this.disposed) return;
    this.last = performance.now();
    useGameStore.setState({ graphicsReady: true });
    this.raf = requestAnimationFrame(this.frame);
  }

  private listen<K extends keyof HTMLElementEventMap>(
    type: K | 'webglcontextlost' | 'webglcontextrestored',
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void {
    this.canvas.addEventListener(type, handler as EventListener, options);
    this.cleanups.push(() => this.canvas.removeEventListener(type, handler as EventListener));
  }

  private bind(): void {
    let giveUp = 0;
    this.cleanups.push(() => window.clearTimeout(giveUp));
    this.listen('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
      useGameStore.setState({ graphicsReady: false });
      // Browsers usually hand the context back within a second. If not, start over with a new one.
      giveUp = window.setTimeout(this.reload, 6000);
    });
    this.listen('webglcontextrestored', () => {
      window.clearTimeout(giveUp);
      this.lost = false;
      this.appliedRatio = 0;
      this.renderer.shadowMap.needsUpdate = true;
      this.last = performance.now();
      useGameStore.setState({ graphicsReady: true });
    });
    this.listen('pointerdown', (event) => {
      if (this.drag) return;
      this.canvas.focus({ preventScroll: true });
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.listen('pointermove', (event) => {
      if (this.drag?.id !== event.pointerId) return;
      this.look(event.clientX - this.drag.x, event.clientY - this.drag.y);
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
    });
    const release = (event: PointerEvent): void => {
      if (this.drag?.id === event.pointerId) this.drag = null;
    };
    this.listen('pointerup', release);
    this.listen('pointercancel', release);
    this.listen('contextmenu', (event) => event.preventDefault());
    this.listen(
      'wheel',
      (event) => {
        event.preventDefault();
        const store = useGameStore.getState();
        if (store.phase !== 'PLAYING') return;
        if (store.photo) {
          const fov = clamp(store.photo.fov + clamp(event.deltaY, -120, 120) * 0.03, 15, 90);
          store.set({ photo: { ...store.photo, fov } });
          return;
        }
        const step = clamp(event.deltaY, -120, 120) * 0.005;
        store.updateSettings({
          cameraDistance: clamp(store.settings.cameraDistance + step, DISTANCE.min, DISTANCE.max),
        });
      },
      { passive: false },
    );
  }

  private look(dx: number, dy: number): void {
    const client = getClient();
    const { phase, settings } = useGameStore.getState();
    if (!client || phase !== 'PLAYING') return;
    const speed = settings.mouseSensitivity * 0.0052;
    client.camera.yaw -= dx * speed;
    const free = settings.cameraView === 'first' || useGameStore.getState().photo !== null;
    const limit = free ? EYE_PITCH : PITCH;
    client.camera.pitch = clamp(
      client.camera.pitch + dy * speed * (settings.invertY ? -1 : 1),
      limit.min,
      limit.max,
    );
  }

  /** Keyboard camera, for anyone not using a mouse. */
  private keyboardLook(dt: number): void {
    const input = getClient()?.input;
    if (!input?.enabled) return;
    const turn = Number(input.held('turnLeft')) - Number(input.held('turnRight'));
    const tilt = Number(input.held('tiltUp')) - Number(input.held('tiltDown'));
    if (turn || tilt) this.look(-turn * dt * 430, tilt * dt * 200);
  }

  /** Sticks and buttons. In a window they move the focus and press things, like Tab and Enter. */
  private useController(dt: number): void {
    const { settings } = useGameStore.getState();
    const input = getClient()?.input;
    if (!input || !settings.controller) return;
    const { look, pressed } = this.controller.update(input, input.enabled);
    if (look[0] || look[1]) {
      // Squared, so small pushes aim finely and full pushes turn fast.
      const speed = settings.controllerSpeed * dt * 620;
      this.look(look[0] * Math.abs(look[0]) * speed, look[1] * Math.abs(look[1]) * speed * 0.6);
    }
    getClient()?.onPadTalk(input.pad.held.has('talk'));
    if (pressed.has(PAD_START) || pressed.has(PAD_BACK)) {
      if (pressed.has(PAD_START) || !input.enabled || useGameStore.getState().photo)
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true }),
        );
    } else if (!input.enabled) driveInterface(pressed);
  }

  private measure(): void {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    this.width = Math.max(1, Math.round(box.width));
    this.height = Math.max(1, Math.round(box.height));
    this.appliedRatio = 0;
    this.stage.resize(this.width, this.height);
  }

  private applyResolution(): void {
    const { settings } = useGameStore.getState();
    const scale = settings.resolutionScale * (settings.dynamicResolution ? this.governor.scale : 1);
    const ratio = Math.min(window.devicePixelRatio || 1, PIXEL_CAP[this.quality]) * scale;
    if (Math.abs(ratio - this.appliedRatio) < 0.001) return;
    this.stats.scale = scale;
    this.resolve(ratio);
  }

  private resolve(ratio: number): void {
    this.appliedRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.pipeline?.resize(
      Math.max(1, Math.floor(this.width * ratio)),
      Math.max(1, Math.floor(this.height * ratio)),
    );
  }

  private readonly frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const store = useGameStore.getState();
    const playing = store.phase === 'PLAYING' || store.phase === 'LOADING';
    const limit = playing
      ? store.settings.frameLimit
      : store.phase === 'PAUSED'
        ? PAUSED_FPS
        : MENU_FPS;
    if (!this.limiter.allow(now, limit)) return;
    const elapsed = now - this.last;
    this.last = now;
    const dt = Math.min(elapsed / 1000, 0.25);
    const client = getClient();
    this.useController(dt);
    if (client && playing) this.keyboardLook(dt);
    client?.update(dt);
    getAudio().update(
      client && store.self
        ? {
            zone: client.zone,
            x: client.position[0],
            y: client.position[1],
            z: client.position[2],
            now: client.now(),
            crowd: this.stage.stats.npcs + client.remotes.size,
            ...this.stage.heard(client),
          }
        : null,
      dt,
    );
    if (this.lost || document.hidden || this.shooting) return;
    try {
      this.renderer.info.reset();
      this.applyResolution();
      if (client && store.self) {
        if (!this.stage.update(client, dt, { width: this.width, height: this.height })) return;
      } else if (store.phase !== 'LOADING') {
        // A slow machine draws the view behind the menu less often, so that the menu answers at once.
        if (this.framesDrawn > this.menuFrame) {
          this.menuFrame = this.framesDrawn;
          this.rest = elapsed > SLOW_FRAME ? Math.min(MENU_REST, elapsed * 2) : 0;
        }
        this.rest -= elapsed;
        if (this.rest > 0) return;
        this.stage.updateMenu(dt, store.settings.reducedMotion, store.campus ?? undefined);
      } else return;
      this.draw();
    } catch (error) {
      this.stop();
      console.error(error);
      store.failScene(
        'The campus stopped drawing',
        'Something went wrong while drawing the scene. Your progress is saved. Try again, or lower the graphics quality in Settings.',
      );
      return;
    }
    this.framesDrawn += 1;
    if (this.framesDrawn === 1) this.canvas.classList.add('is-drawn');
    const { info } = this.renderer;
    this.stats.frameMs += (elapsed - this.stats.frameMs) * 0.1;
    this.stats.fps = 1000 / Math.max(1, this.stats.frameMs);
    this.stats.drawCalls = info.render.calls;
    this.stats.triangles = info.render.triangles;
    this.stats.geometries = info.memory.geometries;
    this.stats.textures = info.memory.textures;
    if (store.phase === 'PLAYING' && store.settings.dynamicResolution)
      this.governor.observe(elapsed, 1000 / (store.settings.frameLimit || 60));
    // The first frames compile shaders; the loading screen covers them.
    if (store.phase === 'LOADING' && client?.sceneReady && this.framesDrawn > 2)
      store.setPhase('PLAYING');
  };

  private draw(): void {
    const { renderer, stage, pipeline } = this;
    if (pipeline) pipeline.render(renderer, stage.scene, stage.camera, stage.finish());
    else renderer.render(stage.scene, stage.camera);
  }

  /** Draws one frame and hands it over as a picture, `across` pixels wide if that is more. */
  async photograph(across = 0): Promise<Blob | null> {
    const { width, height } = this;
    const limit = this.renderer.capabilities.maxTextureSize;
    const ratio = Math.min(across / width, limit / Math.max(width, height));
    const larger = ratio > this.appliedRatio;
    // Frames wait while the canvas has another size.
    this.shooting = larger;
    try {
      if (larger) this.resolve(ratio);
      // A new size starts from nothing, so the picture is given time to settle.
      for (let i = larger ? (this.pipeline?.settling ?? 1) : 1; i > 0; i -= 1) this.draw();
      return await new Promise((done) => this.canvas.toBlob(done, 'image/png'));
    } finally {
      this.shooting = false;
      this.applyResolution();
    }
  }

  /** The view of photo mode's camera, to come back to. */
  mark(): PhotoMark | null {
    const client = getClient();
    return client && this.stage.photoMark(client);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Debug and test seam: makes the browser drop and later restore the graphics context. */
  loseContext(restoreAfterMs: number): void {
    const extension = this.renderer.getContext().getExtension('WEBGL_lose_context');
    extension?.loseContext();
    if (restoreAfterMs >= 0) window.setTimeout(() => extension?.restoreContext(), restoreAfterMs);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.observer.disconnect();
    this.cleanups.forEach((run) => run());
    this.stage.dispose();
    this.pipeline?.dispose();
    this.renderer.dispose();
    useGameStore.setState({ graphicsReady: true });
  }
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, a[href], [tabindex="0"]';

/** Lets a controller work the window on top: the direction pad moves, A presses. */
export function driveInterface(pressed: ReadonlySet<number>): void {
  if (pressed.size === 0) return;
  const top =
    [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ??
    document.querySelector<HTMLElement>('.dialogue');
  if (!top) return;
  const items = [...top.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) => item.offsetParent !== null || item === document.activeElement,
  );
  if (items.length === 0) return;
  const at = items.findIndex((item) => item === document.activeElement);
  const step =
    Number(pressed.has(13) || pressed.has(15)) - Number(pressed.has(12) || pressed.has(14));
  if (step) items[(at + step + items.length) % items.length].focus();
  else if (pressed.has(PAD_CONFIRM)) (at < 0 ? items[0] : items[at]).click();
}

let current: Viewport | null = null;
export const getViewport = (): Viewport | null => current;
export const setViewport = (viewport: Viewport | null): void => {
  current = viewport;
};
