import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { emptyProgress } from '../../../shared/activities/quests';
import { GameClient, setClient } from '../../../src/game/client/GameClient';
import { SoloTransport, SOLO_ID, type SoloSave } from '../../../src/net/transport';
import { freshSession, useGameStore } from '../../../src/state/store';

/** jsdom has no canvas. Drawing calls are accepted and ignored; pixel reads return blank images. */
export function stubCanvas(): void {
  const make = (canvas: HTMLCanvasElement): unknown => {
    const values: Record<string | symbol, unknown> = { canvas };
    return new Proxy(values, {
      get: (target, key) => {
        if (key in target) return target[key];
        if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
        if (key === 'getImageData' || key === 'createImageData')
          return (...args: number[]) => {
            const [width, height] = args.slice(-2);
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          };
        if (/^create.*(Gradient|Pattern)$/.test(String(key)))
          return () => ({ addColorStop: () => undefined, setTransform: () => undefined });
        return () => undefined;
      },
      set: (target, key, value) => {
        target[key] = value;
        return true;
      },
    });
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
  ) {
    return (kind === '2d' ? make(this) : null) as never;
  } as never);
}

/** Serves models from `public/` and lets pictures finish at once, as jsdom loads neither. */
export function serveAssets(): void {
  vi.spyOn(THREE.FileLoader.prototype, 'load').mockImplementation(((
    url: string,
    onLoad: (data: ArrayBuffer | string) => void,
  ) => {
    const file = readFileSync(`public${url}`);
    if (url.endsWith('.json')) return onLoad(file.toString());
    const data = new ArrayBuffer(file.length);
    new Uint8Array(data).set(file);
    onLoad(data);
  }) as never);
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(((
    _url: string,
    onLoad?: (texture: THREE.Texture) => void,
  ) => {
    const texture = new THREE.Texture();
    queueMicrotask(() => onLoad?.(texture));
    return texture;
  }) as never);
}

export interface SoloGame {
  client: GameClient;
  transport: SoloTransport;
  /** Advances both the game and the simulation, frame by frame. */
  run: (seconds: number) => void;
  press: (code: string) => void;
  key: (type: 'keydown' | 'keyup', code: string) => void;
}

/** The real client talking to the real simulation, on a fake clock. Call with fake timers on. */
export function startSolo(patch: Partial<SoloSave> = {}): SoloGame {
  useGameStore.setState({ ...freshSession(), phase: 'PLAYING', error: null, toasts: [] });
  const transport = new SoloTransport({
    name: 'Robin',
    appearance: DEFAULT_APPEARANCE,
    progress: emptyProgress(),
    inventory: {},
    save: null,
    ...patch,
  });
  const client = new GameClient(transport);
  setClient(client);
  client.start();
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      // Stands in for the renderer reporting that the zone is on screen.
      client.sceneReady = true;
      if (useGameStore.getState().transitioning) useGameStore.setState({ transitioning: false });
      vi.advanceTimersByTime(1000 / 60);
      client.update(1 / 60);
    }
  };
  const key = (type: 'keydown' | 'keyup', code: string): void => {
    window.dispatchEvent(new KeyboardEvent(type, { code }));
  };
  const press = (code: string): void => {
    key('keydown', code);
    run(0.05);
    key('keyup', code);
  };
  run(0.3);
  return { client, transport, run, press, key };
}

export const place = (
  game: SoloGame,
  ...[zone, position, facing]: [
    Parameters<SoloTransport['sim']['place']>[1],
    [number, number, number],
    number?,
  ]
): void => {
  game.transport.sim.place(SOLO_ID, zone, position, facing);
  game.run(0.4);
};

export interface FakeNode {
  kind: string;
  outputs: unknown[];
  connect: (to: unknown) => unknown;
  [key: string]: unknown;
}

/** Records the audio graph that code builds. Parameters settle at once instead of ramping. */
export class FakeAudioContext {
  static last: FakeAudioContext;
  state = 'running';
  currentTime = 0;
  sampleRate = 800;
  destination = { kind: 'destination' };
  nodes: FakeNode[] = [];
  /** 0 to 127; how loud every analyser says it is. */
  loudness = 0;
  setSinkId = vi.fn(async () => undefined);
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });

  constructor() {
    FakeAudioContext.last = this;
  }

  private param(value = 0): Record<string, unknown> {
    const param: Record<string, unknown> = { value };
    param.setTargetAtTime = (to: number) => (param.value = to);
    param.setValueAtTime = param.setTargetAtTime;
    param.exponentialRampToValueAtTime = param.setTargetAtTime;
    return param;
  }

  private node(kind: string, extra: Record<string, unknown> = {}): FakeNode {
    const node: FakeNode = {
      kind,
      outputs: [],
      connect: (to) => {
        node.outputs.push(to);
        return to;
      },
      disconnect: vi.fn(() => (node.outputs = [])),
      start: vi.fn(),
      stop: vi.fn(),
      ...extra,
    };
    this.nodes.push(node);
    return node;
  }

  createGain = () => this.node('gain', { gain: this.param(1) });
  createPanner = () =>
    this.node('spot', {
      positionX: this.param(),
      positionY: this.param(),
      positionZ: this.param(),
    });
  createStereoPanner = () => this.node('panner', { pan: this.param() });
  createOscillator = () => this.node('oscillator', { frequency: this.param() });
  createBiquadFilter = () =>
    this.node('filter', { frequency: this.param(), Q: this.param(), gain: this.param() });
  createDelay = () => this.node('delay', { delayTime: this.param() });
  createConvolver = () => this.node('convolver');
  createDynamicsCompressor = () => this.node('limiter', { threshold: this.param() });
  createBufferSource = () => this.node('noise', { playbackRate: this.param(1) });
  createMediaStreamSource = (stream: unknown) => this.node('stream', { stream });
  createAnalyser = () =>
    this.node('analyser', {
      context: { sampleRate: 48_000 },
      getByteTimeDomainData: (into: Uint8Array) => into.fill(128 + this.loudness),
    });
  decodeAudioData = async () => this.createBuffer(1, 8);
  createBuffer = (channels: number, length: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (channel: number) => data[channel] };
  };

  /** Sounds started since `from`. */
  started(from = 0): number {
    return this.nodes
      .slice(from)
      .filter((node) => (node.start as ReturnType<typeof vi.fn>).mock.calls.length > 0).length;
  }
}
