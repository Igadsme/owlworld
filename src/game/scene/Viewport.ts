import * as THREE from 'three';
import { clamp } from '../../../shared/core/math';
import { campusOf } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';
import { useGameStore } from '../../state/store';
import { getAudio } from '../audio/AudioEngine';
import { getClient } from '../client/GameClient';
import { DISTANCE, PITCH } from './CameraRig';
import { FrameLimiter, ResolutionGovernor } from './governor';
import { Stage } from './Stage';

const PIXEL_CAP = { low: 1, medium: 1.5, high: 2, ultra: 2 } as const;
const MENU_FPS = 30;
const PAUSED_FPS = 12;

export interface FrameStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  scale: number;
}

/** True when WebGL runs on the CPU, where the menu should not spend effort on a live backdrop. */
export function isSoftwareRenderer(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return true;
  }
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
  private disposed = false;
  private appliedRatio = 0;
  private drag: { id: number; x: number; y: number } | null = null;
  private framesDrawn = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    labels: HTMLElement,
    private readonly reload: () => void,
  ) {
    const { settings } = useGameStore.getState();
    this.quality = settings.graphicsQuality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = settings.shadows !== 'off';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor('#1d2233');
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
    client.camera.pitch = clamp(
      client.camera.pitch + dy * speed * (settings.invertY ? -1 : 1),
      PITCH.min,
      PITCH.max,
    );
  }

  /** Keyboard camera, for anyone not using a mouse. */
  private keyboardLook(dt: number): void {
    const input = getClient()?.input;
    if (!input?.enabled) return;
    const turn = Number(input.pressed('KeyQ')) - Number(input.pressed('KeyC'));
    const tilt = Number(input.pressed('KeyX')) - Number(input.pressed('KeyZ'));
    if (turn || tilt) this.look(-turn * dt * 430, tilt * dt * 200);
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
    this.appliedRatio = ratio;
    this.stats.scale = scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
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
          }
        : null,
      dt,
    );
    if (this.lost || document.hidden) return;
    try {
      this.applyResolution();
      if (client && store.self) {
        if (!this.stage.update(client, dt, { width: this.width, height: this.height })) return;
      } else if (store.phase !== 'LOADING')
        this.stage.updateMenu(dt, store.settings.reducedMotion, store.campus ?? undefined);
      else return;
      this.renderer.render(this.stage.scene, this.stage.camera);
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
    this.renderer.dispose();
    useGameStore.setState({ graphicsReady: true });
  }
}

let current: Viewport | null = null;
export const getViewport = (): Viewport | null => current;
export const setViewport = (viewport: Viewport | null): void => {
  current = viewport;
};
