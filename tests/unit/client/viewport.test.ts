import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { CAMPUS_IDS } from '../../../shared/world/campus';
import { EVENTS } from '../../../shared/env/events';
import { createMaterials } from '../../../src/game/render/materials';
import { SURFACE_NAMES, TextureLibrary } from '../../../src/game/render/textures';
import { DISTANCE, PITCH } from '../../../src/game/scene/CameraRig';
import { loadPeople } from '../../../src/game/character/library';
import { Preview } from '../../../src/game/scene/Preview';
import { weatherOverride } from '../../../src/game/scene/Stage';
import {
  getViewport,
  isSoftwareRenderer,
  setViewport,
  Viewport,
} from '../../../src/game/scene/Viewport';
import { EventDecor } from '../../../src/game/world/events';
import { useGameStore } from '../../../src/state/store';
import { install } from '../../../src/testing/hooks';
import { serveAssets, startSolo, stubCanvas, type SoloGame } from './support';

const gpu = vi.hoisted(() => ({
  drawn: [] as { scene: unknown; camera: unknown }[],
  sizes: [] as number[][],
  ratio: 0,
  disposed: 0,
  broken: false,
  lost: 0,
  restored: 0,
}));

/** Everything but the graphics card: records what it is asked to draw and at what size. */
vi.mock('three', async (original) => {
  class FakeRenderer {
    shadowMap = {};
    info = {
      render: { calls: 12, triangles: 3400 },
      memory: { geometries: 5, textures: 6 },
      autoReset: true,
      reset: () => undefined,
    };
    setClearColor(): void {}
    setPixelRatio(ratio: number): void {
      gpu.ratio = ratio;
    }
    setSize(...size: number[]): void {
      gpu.sizes.push(size);
    }
    render(scene: unknown, camera: unknown): void {
      if (gpu.broken) throw new Error('shader failed');
      if (!this.target) gpu.drawn.push({ scene, camera });
    }
    getContext(): unknown {
      return {
        getExtension: () => ({
          loseContext: () => (gpu.lost += 1),
          restoreContext: () => (gpu.restored += 1),
        }),
      };
    }
    capabilities = { getMaxAnisotropy: () => 16 };
    autoClear = true;
    clear(): void {}
    getClearAlpha(): number {
      return 1;
    }
    getClearColor(into: object): object {
      return into;
    }
    setRenderTarget(target: unknown): void {
      this.target = target;
    }
    private target: unknown = null;
    dispose(): void {
      gpu.disposed += 1;
    }
  }
  const three = await original<typeof THREE>();
  /** Light from the sky and rooms needs real shaders; an empty target stands in. */
  class FakePmrem {
    fromScene = (): THREE.WebGLRenderTarget => new three.WebGLRenderTarget(1, 1);
    dispose(): void {}
  }
  return { ...three, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePmrem };
});

const store = () => useGameStore.getState();
const pointer = (target: HTMLElement, type: string, x = 0, y = 0, id = 1): void => {
  target.dispatchEvent(
    Object.assign(new MouseEvent(type, { clientX: x, clientY: y, cancelable: true }), {
      pointerId: id,
    }),
  );
};
const resized: (() => void)[] = [];

beforeAll(() => {
  stubCanvas();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  HTMLElement.prototype.setPointerCapture = () => undefined;
  serveAssets();
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Viewport', () => {
  let game: SoloGame;
  let view: Viewport;
  let canvas: HTMLCanvasElement;
  const box = { width: 800, height: 600 };
  const reload = vi.fn();
  const wait = (ms: number): void => {
    vi.advanceTimersByTime(ms);
  };
  /** Frames drawn while the given time passes. */
  const drawn = (ms: number): number => {
    const before = gpu.drawn.length;
    wait(ms);
    return gpu.drawn.length - before;
  };

  beforeAll(async () => {
    const parent = document.createElement('div');
    parent.getBoundingClientRect = () => box as DOMRect;
    canvas = document.createElement('canvas');
    parent.append(canvas);
    store().updateSettings({
      graphicsQuality: 'low',
      shadows: 'off',
      textures: 'low',
      frameLimit: 60,
      dynamicResolution: false,
      resolutionScale: 1,
    });
    view = new Viewport(canvas, document.createElement('div'), reload);
    setViewport(view);
    useGameStore.setState({ phase: 'MAIN_MENU', graphicsReady: false });
    // Loading the model needs real time; the frame loop it starts is held back for the fake clock.
    let first: FrameRequestCallback = () => undefined;
    const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      first = callback;
      return 0;
    });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    await view.load();
    expect(store().graphicsReady).toBe(true);
    frames.mockRestore();
    clock.mockRestore();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-14T14:20:00Z'));
    requestAnimationFrame(first);
  }, 90_000);
  afterAll(() => {
    game.client.dispose();
    vi.useRealTimers();
  });

  it('draws the menu backdrop at a relaxed rate', () => {
    const count = drawn(1000);
    expect(count).toBeGreaterThan(20);
    expect(count).toBeLessThan(35);
    expect(canvas).toHaveClass('is-drawn');
    expect(view.stats).toMatchObject({ drawCalls: 12, triangles: 3400, geometries: 5 });
  });

  it('starts play once the campus is on screen, at the chosen frame rate', () => {
    game = startSolo();
    useGameStore.setState({ phase: 'LOADING' });
    wait(500);
    expect(store().phase).toBe('PLAYING');
    expect(drawn(1000)).toBeGreaterThan(50);
    expect(view.stats.fps).toBeGreaterThan(45);
    store().updateSettings({ frameLimit: 30 });
    expect(drawn(1000)).toBeLessThan(35);
    store().updateSettings({ frameLimit: 60 });
    useGameStore.setState({ phase: 'PAUSED' });
    expect(drawn(1000)).toBeLessThan(15);
    useGameStore.setState({ phase: 'PLAYING' });
  });

  it('follows the window size and the resolution setting', () => {
    Object.assign(box, { width: 1200, height: 500 });
    resized.forEach((run) => run());
    wait(100);
    expect(gpu.sizes.at(-1)).toEqual([1200, 500, false]);
    expect(view.stage.camera.aspect).toBeCloseTo(2.4);
    expect(gpu.ratio).toBe(1);
    store().updateSettings({ resolutionScale: 0.5 });
    wait(100);
    expect(gpu.ratio).toBe(0.5);
    store().updateSettings({ resolutionScale: 1 });
  });

  it('looks around by dragging with one pointer, within limits', () => {
    const { camera } = game.client;
    const { yaw, pitch } = camera;
    pointer(canvas, 'pointermove', 500, 500);
    expect(camera.yaw).toBe(yaw);
    pointer(canvas, 'pointerdown', 100, 100);
    pointer(canvas, 'pointerdown', 0, 0, 2);
    pointer(canvas, 'pointermove', 400, 400, 2);
    expect(camera.yaw).toBe(yaw);
    pointer(canvas, 'pointermove', 150, 120);
    expect(camera.yaw).toBeLessThan(yaw);
    expect(camera.pitch).toBeGreaterThan(pitch);
    pointer(canvas, 'pointermove', 150, 90_000);
    expect(camera.pitch).toBe(PITCH.max);
    store().updateSettings({ invertY: true });
    pointer(canvas, 'pointermove', 150, 180_000);
    expect(camera.pitch).toBe(PITCH.min);
    store().updateSettings({ invertY: false });
    pointer(canvas, 'pointerup', 150, 120, 2);
    pointer(canvas, 'pointercancel', 150, 120);
    const rest = camera.yaw;
    pointer(canvas, 'pointermove', 700, 120);
    expect(camera.yaw).toBe(rest);
    const menu = new MouseEvent('contextmenu', { cancelable: true });
    canvas.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it('turns with the keyboard and zooms with the wheel, but not on the menu', () => {
    const { camera } = game.client;
    const before = camera.yaw;
    game.key('keydown', 'KeyQ');
    wait(300);
    game.key('keyup', 'KeyQ');
    expect(camera.yaw).toBeGreaterThan(before);
    const wheel = (deltaY: number): void => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
    };
    for (let i = 0; i < 40; i += 1) wheel(500);
    expect(store().settings.cameraDistance).toBe(DISTANCE.max);
    for (let i = 0; i < 40; i += 1) wheel(-500);
    expect(store().settings.cameraDistance).toBe(DISTANCE.min);
    useGameStore.setState({ phase: 'PAUSED' });
    wheel(500);
    expect(store().settings.cameraDistance).toBe(DISTANCE.min);
    useGameStore.setState({ phase: 'PLAYING' });
  });

  it('offers browser tests a view of the game and controls over it', async () => {
    install();
    const hooks = window.__owlworld!;
    wait(100);
    const probe = document.querySelector<HTMLElement>('[data-testid=player-state]');
    expect(probe?.dataset).toMatchObject({ zone: 'kennesaw', grounded: 'true' });
    expect(document.querySelector('[data-testid=render-ready]')).toBeInTheDocument();
    await hooks.place('kennesaw', [62, 0, -8], 1);
    game.run(0.4);
    wait(50);
    expect(Number(probe?.dataset.playerX)).toBeCloseTo(62, 0);
    hooks.look(1.25, 0.4);
    expect(game.client.camera).toMatchObject({ yaw: 1.25, pitch: 0.4 });
    hooks.hour(23.5);
    expect(new Date(game.client.now()).getTime() % (48 * 60_000)).toBeCloseTo(
      (23.5 / 24) * 48 * 60_000,
      -3,
    );
    hooks.weather('rain');
    wait(100);
    expect(weatherOverride.value).toBe('rain');
    hooks.weather(undefined);
    expect(hooks.stats()).toMatchObject({ drawCalls: 12, npcs: expect.any(Number) });
    expect(hooks.remotes()).toEqual([]);
    expect(hooks.voice()).toBeNull();
    hooks.dropConnection();
    expect(hooks.store().phase).toBe('PLAYING');
    hooks.loseContext(200);
    expect(gpu.lost).toBe(1);
    wait(250);
    expect(gpu.restored).toBe(1);
    useGameStore.setState({ phase: 'MAIN_MENU' });
    wait(50);
    expect(probe).not.toBeInTheDocument();
    useGameStore.setState({ phase: 'PLAYING' });
  });

  it('waits for a lost graphics context, and starts over if it never returns', () => {
    const lose = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lose);
    expect(lose.defaultPrevented).toBe(true);
    expect(store().graphicsReady).toBe(false);
    expect(drawn(500)).toBe(0);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(store().graphicsReady).toBe(true);
    expect(drawn(500)).toBeGreaterThan(10);
    wait(7000);
    expect(reload).not.toHaveBeenCalled();
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    wait(6100);
    expect(reload).toHaveBeenCalledOnce();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
  });

  it('explains itself when drawing fails, then lets go of everything', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gpu.broken = true;
    wait(100);
    expect(log).toHaveBeenCalledOnce();
    expect(store().phase).toBe('ERROR');
    expect(store().error?.title).toBe('The campus stopped drawing');
    gpu.broken = false;
    expect(drawn(500)).toBe(0);
    view.dispose();
    view.dispose();
    expect(gpu.disposed).toBe(1);
    expect(view.stage.scene.children).toHaveLength(0);
    expect(getViewport()).toBe(view);
    setViewport(null);
    log.mockRestore();
  });
});

describe('Preview', () => {
  afterEach(() => vi.useRealTimers());

  it('turns, poses, moves in on the face, and cleans up', async () => {
    serveAssets();
    await loadPeople();
    vi.useFakeTimers();
    const canvas = document.createElement('canvas');
    const preview = new Preview(canvas, DEFAULT_APPEARANCE, true);
    await vi.advanceTimersByTimeAsync(50);
    expect(canvas.dataset.ready).toBe('true');
    const shot = () => gpu.drawn.at(-1) as { scene: THREE.Scene; camera: THREE.Camera };
    const facing = (): number => shot().scene.children.at(-1)!.rotation.y;
    vi.advanceTimersByTime(500);
    const [start, distance] = [facing(), shot().camera.position.z];
    preview.turn(0.7);
    vi.advanceTimersByTime(1500);
    expect(Math.abs(facing() - start)).toBeCloseTo(0.7, 1);
    pointer(canvas, 'pointermove', 90);
    pointer(canvas, 'pointerdown', 100);
    pointer(canvas, 'pointermove', 200);
    pointer(canvas, 'pointerup', 200);
    pointer(canvas, 'pointermove', 900);
    vi.advanceTimersByTime(1500);
    expect(Math.abs(facing() - start)).toBeCloseTo(0.7 + 1.1, 1);
    preview.setFocus('face');
    preview.setLook({ ...DEFAULT_APPEARANCE, hair: 'buzz' });
    for (const clip of ['walking', 'running', 'wave'] as const) {
      preview.play(clip);
      vi.advanceTimersByTime(3000);
    }
    expect(shot().camera.position.z).toBeLessThan(distance - 1);
    const disposed = gpu.disposed;
    preview.dispose();
    const count = gpu.drawn.length;
    vi.advanceTimersByTime(500);
    expect(gpu.drawn).toHaveLength(count);
    expect(gpu.disposed).toBe(disposed + 1);
  });
});

describe('graphics capability', () => {
  const answer = (gl: unknown) =>
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => gl) as never);
  afterEach(() => stubCanvas());

  it('recognises drawing on the processor', () => {
    const named = (name: string, info: unknown = { UNMASKED_RENDERER_WEBGL: 1 }) => ({
      RENDERER: 2,
      getExtension: (extension: string) =>
        extension === 'WEBGL_debug_renderer_info' ? info : { loseContext: () => undefined },
      getParameter: () => name,
    });
    answer(named('ANGLE (Google, Vulkan, SwiftShader Device)'));
    expect(isSoftwareRenderer()).toBe(true);
    answer(named('ANGLE (NVIDIA GeForce RTX 3060)'));
    expect(isSoftwareRenderer()).toBe(false);
    answer(named('Apple GPU', null));
    expect(isSoftwareRenderer()).toBe(false);
    answer(null);
    expect(isSoftwareRenderer()).toBe(true);
    answer({
      getExtension: () => {
        throw new Error('blocked');
      },
    });
    expect(isSoftwareRenderer()).toBe(true);
  });
});

describe('materials', () => {
  it('edits shader code that the installed Three.js still contains', () => {
    const high = createMaterials({ rich: true, detail: true });
    const low = createMaterials({ rich: false, detail: false });
    expect(high.surface('brick').map).toBeInstanceOf(THREE.Texture);
    expect(high.surface('brick')).toBe(high.surface('brick'));
    const patched = [
      [high.pane, 'physical', 'uNight'],
      [low.pane, 'phong', 'uNight'],
      [high.glow, 'physical', 'uNight'],
      [low.glow, 'lambert', 'uNight'],
      [high.leaf('leaf-oak'), 'physical', 'uWind'],
      [low.leaf('leaf-oak'), 'lambert', 'uWind'],
      [high.water, 'physical', 'uTime'],
      [low.water, 'phong', 'uTime'],
    ] as const;
    for (const [material, base, uniform] of patched) {
      const { vertexShader, fragmentShader } = THREE.ShaderLib[base];
      const shader = { uniforms: {}, vertexShader, fragmentShader };
      material.onBeforeCompile(shader as never, null as never);
      expect(shader.uniforms).toHaveProperty(uniform);
      // Declared once and used at least once: a renamed chunk would leave the edit out silently.
      const uses = (shader.vertexShader + shader.fragmentShader).split(uniform).length - 1;
      expect(uses, material.customProgramCacheKey()).toBeGreaterThan(1);
    }
    high.dispose();
    low.dispose();
  });
});

describe('TextureLibrary', () => {
  it('only asks for pictures that ship with the game', () => {
    const asked: string[] = [];
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(((
      url: string,
    ) => {
      asked.push(url);
      return new THREE.Texture();
    }) as never);
    const textures = new TextureLibrary(true);
    for (const name of SURFACE_NAMES) {
      textures.colour(name);
      textures.relief(name);
    }
    for (const name of ['leaf-oak', 'leaf-ash', 'leaf-pine'] as const) textures.leaf(name);
    textures.waves();
    load.mockRestore();
    serveAssets();
    expect(asked.length).toBeGreaterThan(40);
    expect(asked.filter((url) => !existsSync(`public${url}`))).toEqual([]);
  });
});

describe('EventDecor', () => {
  it('dresses every event above head height or flat on the ground, once', () => {
    const materials = createMaterials({ rich: false, detail: false });
    const ids = EVENTS.map((event) => event.id);
    let dressed = 0;
    for (const campus of CAMPUS_IDS) {
      const decor = new EventDecor(materials, campus);
      decor.update([...ids, 'no-such-event']);
      const { children } = decor.group;
      dressed += children.length;
      decor.update(ids);
      expect(decor.group.children).toHaveLength(children.length);
      const box = new THREE.Box3().setFromObject(decor.group);
      expect(box.isEmpty()).toBe(false);
      expect(box.min.y).toBeGreaterThan(-0.2);
      const [first] = EVENTS.filter((event) => event.campus === campus);
      decor.update([first.id]);
      expect(children.filter((set) => set.visible)).toHaveLength(1);
      decor.dispose();
      expect(decor.group.parent).toBeNull();
    }
    expect(dressed).toBeGreaterThanOrEqual(5);
  });
});
