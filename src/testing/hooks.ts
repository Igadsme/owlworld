import * as THREE from 'three';
import type { Vec3 } from '../../shared/core/movement';
import { termOf, type Term } from '../../shared/env/calendar';
import {
  DAY_MS,
  HOUR_MS,
  weekday,
  worldTime,
  type Season,
  type WeatherKind,
} from '../../shared/env/clock';
import { getCampus, isOutdoors } from '../../shared/world/campus';
import type { Duet } from '../../shared/protocol/binary';
import type { ZoneId } from '../../shared/world/types';
import { clockShift, getClient } from '../game/client/GameClient';
import { eyeOverride, seasonOverride, weatherOverride } from '../game/scene/Stage';
import { getViewport } from '../game/scene/Viewport';
import { getVoice } from '../game/session';
import { OnlineTransport, SOLO_ID, SoloTransport } from '../net/transport';
import { useGameStore } from '../state/store';

/**
 * Controls and readouts for browser tests. This module is only bundled by `vite build --mode e2e`;
 * tests/e2e/release.spec.ts checks that normal builds lack it.
 */
let chasing = 0;
const shown = new Map<string, Set<string>>();
const hooks = {
  store: () => useGameStore.getState(),
  /**
   * Outdoors, heights count from the ground. Online, the request goes to a route that exists only
   * in the end-to-end test server.
   */
  async place(zone: ZoneId, [x, up, z]: Vec3, facing = 0): Promise<void> {
    const y = isOutdoors(zone) ? getCampus(zone).height(x, z) + up : up;
    const position: Vec3 = [x, y, z];
    const client = getClient();
    if (!client) throw new Error('Not on campus.');
    if (client.transport instanceof SoloTransport) {
      client.transport.sim.place(SOLO_ID, zone, position, facing);
      return;
    }
    const id = useGameStore.getState().self?.id;
    const response = await fetch('/__test/place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, zone, position, facing }),
    });
    if (!response.ok) throw new Error(`place failed: ${response.status}`);
  },
  look(yaw: number, pitch?: number): void {
    const client = getClient();
    if (!client) return;
    client.camera.yaw = yaw;
    if (pitch !== undefined) client.camera.pitch = pitch;
  },
  /** Moves the clock to an hour of today, or of the next weekday of some part of the year. */
  hour(hour: number, term?: Term): void {
    const now = (getClient()?.now() ?? Date.now()) - clockShift.value;
    const today = worldTime(now).day;
    let day = today;
    while (term && (termOf(day) !== term || weekday(day) > 4)) day += 1;
    clockShift.value = day * DAY_MS + hour * HOUR_MS - now;
    const transport = getClient()?.transport;
    if (transport instanceof SoloTransport) transport.shift = clockShift.value;
  },
  unchase: (): void => clearTimeout(chasing),
  weather(kind: WeatherKind | undefined): void {
    weatherOverride.value = kind;
  },
  season(value: Season | undefined): void {
    seasonOverride.value = value;
  },
  /** Takes the camera off its player. Heights count from the ground at the target. */
  eye(view: { from: Vec3; to: Vec3 } | undefined): void {
    const zone = getClient()?.zone;
    const base =
      view && zone && isOutdoors(zone) ? getCampus(zone).height(view.to[0], view.to[2]) : 0;
    eyeOverride.value = view && {
      from: [view.from[0], view.from[1] + base, view.from[2]],
      to: [view.to[0], view.to[1] + base, view.to[2]],
    };
  },
  /** Everything on wheels nearby, nearest first. */
  vehicles: () => {
    const client = getClient();
    if (!client) return [];
    return [...client.vehicles.keys()]
      .flatMap((index) => {
        const at = client.vehicleNow(index);
        return at ? [{ ...at, index, kind: client.kindOf(index) }] : [];
      })
      .sort(
        (a, b) =>
          Math.hypot(a.x - client.position[0], a.z - client.position[2]) -
          Math.hypot(b.x - client.position[0], b.z - client.position[2]),
      );
  },
  /** Keeps the camera beside a vehicle: metres right of it, up, and ahead. */
  chase(index: number, from: Vec3, to: Vec3): void {
    clearTimeout(chasing);
    const follow = (): void => {
      const at = getClient()?.vehicleNow(index);
      if (!at) return;
      const [sin, cos] = [Math.sin(at.yaw), Math.cos(at.yaw)];
      const point = ([right, up, ahead]: Vec3): Vec3 => [
        at.x + cos * right - sin * ahead,
        up,
        at.z - sin * right - cos * ahead,
      ];
      hooks.eye({ from: point(from), to: point(to) });
      chasing = window.setTimeout(follow, 0);
    };
    follow();
  },
  /** Boards or leaves without walking up to the door. */
  board(index: number): void {
    getClient()?.send({ t: 'board', vehicle: index });
  },
  gesture(kind: Duet, to: string): void {
    getClient()?.send({ t: 'gesture', kind, to });
  },
  loseContext: (restoreAfterMs: number): void => getViewport()?.loseContext(restoreAfterMs),
  dropConnection(): void {
    const transport = getClient()?.transport;
    if (transport instanceof OnlineTransport) transport.drop();
  },
  /** What the next picture draws, by part of the scene: calls and triangles, in view and in shadow. */
  census: (): Promise<Record<string, { calls: number; triangles: number }>> =>
    new Promise((resolve) => {
      const { renderer } = getViewport() as unknown as { renderer: THREE.WebGLRenderer };
      const usual = renderer.renderBufferDirect;
      const found: Record<string, { calls: number; triangles: number }> = {};
      renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
        const names: string[] = [];
        for (let at: THREE.Object3D | null = object; at; at = at.parent) names.push(at.name);
        const kind = material.type.replace('Material', '');
        const depth = kind === 'MeshDepth' || kind === 'MeshDistance';
        const place = names.reverse().filter(Boolean).slice(0, 2).join(' ').replace(/:\d+/, '');
        const name = `${depth ? 'shadow' : 'view'} ${place} ${depth ? '' : kind}`;
        const entry = (found[name] ??= { calls: 0, triangles: 0 });
        const count = group?.count ?? geometry.index?.count ?? geometry.attributes.position.count;
        entry.calls += 1;
        entry.triangles += (count / 3) * (object instanceof THREE.InstancedMesh ? object.count : 1);
        usual.call(renderer, camera, scene, geometry, material, object, group);
      };
      window.setTimeout(() => {
        const before = getViewport()?.stats.frameMs;
        const wait = (): void => {
          if (getViewport()?.stats.frameMs === before) {
            window.setTimeout(wait, 20);
            return;
          }
          renderer.renderBufferDirect = usual;
          resolve(found);
        };
        wait();
      }, 0);
    }),
  stats: () => ({ ...getViewport()?.stats, ...getViewport()?.stage.stats }),
  voice: () => getVoice(),
  /**
   * Every animation another player has arrived with since the first call. A page that freezes for a
   * moment still receives them all, even those it was too late to draw.
   */
  shownBy(id: string): string[] {
    const known = shown.get(id);
    if (known) return [...known];
    const motion = getClient()?.remotes.get(id)?.motion;
    if (!motion) return [];
    const seen = new Set<string>();
    shown.set(id, seen);
    const push = motion.push.bind(motion);
    motion.push = (time, entity) => {
      seen.add(entity.animation);
      push(time, entity);
    };
    return [];
  },
  remotes: () => {
    const client = getClient();
    if (!client) return [];
    return [...client.remotes.values()]
      .filter((remote) => client.isPresent(remote))
      .map((remote) => {
        const at = remote.motion.sample(client.remoteTime);
        return {
          id: remote.info.id,
          name: remote.info.name,
          x: at?.x,
          y: at?.y,
          z: at?.z,
          animation: at?.animation,
        };
      });
  },
};

export type TestHooks = typeof hooks;

declare global {
  interface Window {
    __owlworld?: TestHooks;
  }
}

/** Publishes the player's live state as attributes, so tests read it without racing the game. */
export function install(): void {
  window.__owlworld = hooks;
  const probe = document.createElement('div');
  probe.dataset.testid = 'player-state';
  probe.hidden = true;
  const ready = document.createElement('div');
  ready.dataset.testid = 'render-ready';
  ready.hidden = true;
  const write = (): void => {
    requestAnimationFrame(write);
    const client = getClient();
    const state = useGameStore.getState();
    const playing = state.phase === 'PLAYING' || state.phase === 'PAUSED';
    if (client && playing && state.graphicsReady && client.sceneReady) {
      ready.dataset.graphicsQuality = state.settings.graphicsQuality;
      if (!ready.isConnected) document.body.append(ready);
    } else ready.remove();
    if (!client || !playing) {
      probe.remove();
      return;
    }
    const { state: body } = client.predictor;
    const [x, y, z] = client.position;
    Object.assign(probe.dataset, {
      playerX: x.toFixed(3),
      playerY: y.toFixed(3),
      playerZ: z.toFixed(3),
      movementState: body.movement,
      grounded: String(body.grounded),
      cameraYaw: client.camera.yaw.toFixed(3),
      frame: String(client.frames),
      velocityY: body.velocity[1].toFixed(3),
      speed: Math.hypot(body.velocity[0], body.velocity[2]).toFixed(3),
      zone: client.zone,
    });
    if (!probe.isConnected) document.body.append(probe);
  };
  write();
}
