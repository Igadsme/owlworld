import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { emptyProgress } from '../../../shared/activities/quests';
import { getNpcs } from '../../../shared/npc/npcs';
import { INTERIORS, type InteriorId } from '../../../shared/world/interiors';
import { ANIMATIONS } from '../../../shared/protocol/binary';
import { CharacterView, characterGeometry } from '../../../src/game/scene/CharacterView';
import { npcClip, questBadge } from '../../../src/game/scene/People';
import { Stage, weatherOverride } from '../../../src/game/scene/Stage';
import { createMaterials } from '../../../src/game/render/materials';
import { buildInterior } from '../../../src/game/world/interior';
import { useGameStore } from '../../../src/state/store';
import { place, startSolo, stubCanvas, type SoloGame } from './support';

/** Everything the renderer would draw, minus the drawing: geometry, transforms, and lifetimes. */
describe('Stage', () => {
  let game: SoloGame;
  let stage: Stage;
  const layer = document.createElement('div');
  const viewport = { width: 1280, height: 720 };
  const frames = (count: number): void => {
    for (let i = 0; i < count; i += 1) {
      game.run(1 / 60);
      stage.update(game.client, 1 / 60, viewport);
    }
  };
  const visible = (): number => {
    let count = 0;
    stage.scene.traverseVisible((child) => {
      if (child instanceof THREE.Mesh) count += 1;
    });
    return count;
  };

  beforeAll(async () => {
    stubCanvas();
    const file = readFileSync('public/assets/props.glb');
    const model = new ArrayBuffer(file.length);
    new Uint8Array(model).set(file);
    vi.spyOn(THREE.FileLoader.prototype, 'load').mockImplementation(((
      _url: string,
      onLoad: (data: ArrayBuffer) => void,
    ) => {
      onLoad(model);
    }) as never);
    stage = new Stage({ graphicsQuality: 'high', shadows: 'off', textures: 'low' }, layer);
    const steps: number[] = [];
    await stage.load((fraction) => steps.push(fraction));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-14T00:20:00Z'));
    game = startSolo();
  }, 90_000);
  afterAll(() => {
    game.client.dispose();
    stage.dispose();
    stage.dispose();
    expect(stage.scene.children).toHaveLength(0);
    expect(characterGeometry.size).toBe(0);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('flies over the campus behind the menu', () => {
    expect(stage.loaded).toBe(true);
    stage.resize(1600, 900);
    expect(stage.camera.aspect).toBeCloseTo(16 / 9);
    stage.updateMenu(0.5, false);
    const from = stage.camera.position.clone();
    stage.updateMenu(3, false);
    expect(stage.camera.position.distanceTo(from)).toBeGreaterThan(0.1);
    const still = stage.camera.position.clone();
    stage.updateMenu(3, true);
    expect(stage.camera.position.distanceTo(still)).toBe(0);
    expect(stage.stats.npcs).toBe(0);
  });

  it('follows the player with a crowd around and holds still-weather overrides', () => {
    game.client.sceneReady = false;
    frames(40);
    expect(game.client.sceneReady).toBe(true);
    const [x, , z] = game.client.position;
    expect(Math.hypot(stage.camera.position.x - x, stage.camera.position.z - z)).toBeLessThan(12);
    expect(stage.stats.npcs).toBeGreaterThan(0);
    expect(stage.stats.props).toBeGreaterThan(50);
    for (const kind of ['rain', 'cloudy', 'clear'] as const) {
      weatherOverride.value = kind;
      frames(3);
    }
    weatherOverride.value = undefined;
    useGameStore.setState({
      waypoint: { zone: 'campus', x: -30, z: -10, label: 'There', source: 'pin' },
    });
    frames(60);
    expect(game.client.route?.points.length).toBeGreaterThan(1);
  });

  it('sees the player through the outer walls from every side of every interior', () => {
    const ray = new THREE.Raycaster();
    for (const [id, { width, depth }] of Object.entries(INTERIORS)) {
      const room = buildInterior(id as InteriorId, createMaterials('low'), false);
      room.group.updateMatrixWorld(true);
      for (const [x, z] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        // From just outside the wall to just inside it. Partitions meet the wall in places, so try a few.
        const clear = [1.9, 2.4, 3.1].filter((aside) => {
          const from = new THREE.Vector3(
            x * (width / 2 + 1) + (x ? 0 : aside),
            3,
            z * (depth / 2 + 1) + (z ? 0 : aside),
          );
          ray.set(from, new THREE.Vector3(-x, 0, -z));
          ray.far = 1.3;
          if (ray.intersectObject(room.group, true).length > 0) return false;
          // The same wall is solid from the inside.
          ray.set(from.addScaledVector(ray.ray.direction, 1.3), new THREE.Vector3(x, 0, z));
          return ray.intersectObject(room.group, true).length > 0;
        });
        expect(clear.length, `${id} ${x},${z}`).toBeGreaterThan(0);
      }
      room.dispose();
    }
  });

  it('keeps only the interior that is in use', () => {
    const rooms = Object.keys(INTERIORS) as InteriorId[];
    for (const id of rooms) {
      place(game, id, [INTERIORS[id].entry[0], 0, INTERIORS[id].entry[1]]);
      expect(game.client.zone).toBe(id);
      stage.update(game.client, 1 / 60, viewport);
      expect(visible(), id).toBeGreaterThan(5);
      frames(4);
      expect(stage.camera.position.y).toBeLessThan(INTERIORS[id].height);
    }
    place(game, 'campus', [0, 0, 80]);
    frames(4);
    expect(visible()).toBeGreaterThan(20);
    stage.clearLabels();
  });
});

describe('CharacterView', () => {
  it('shares geometry between lookalikes and frees it with the last one', () => {
    const material = new THREE.MeshBasicMaterial();
    const [a, b] = [0, 1].map(
      (seed) => new CharacterView(DEFAULT_APPEARANCE, material, true, seed),
    );
    expect(characterGeometry.size).toBe(1);
    a.setLook({ ...DEFAULT_APPEARANCE, bottom: 'skirt' });
    expect(characterGeometry.size).toBe(2);
    b.setDetail(1);
    b.setLook({ ...DEFAULT_APPEARANCE, bottom: 'shorts' });
    b.setLook({ ...DEFAULT_APPEARANCE, bottom: 'shorts' });
    a.dispose();
    b.dispose();
    expect(characterGeometry.size).toBe(0);
  });

  it('animates every clip with finite poses', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, new THREE.MeshBasicMaterial(), false);
    for (const clip of ANIMATIONS) {
      for (let i = 0; i < 20; i += 1)
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip, speed: 3 }, 0.05, i % 3 === 0);
      view.group.updateMatrixWorld(true);
      view.group.traverse((child) => {
        expect(child.matrixWorld.elements.every(Number.isFinite), clip).toBe(true);
      });
    }
    view.dispose();
  });
});

describe('people', () => {
  it('matches the body to what someone is doing', () => {
    const pose = (motion: string, activity: string) =>
      npcClip({ motion, activity } as Parameters<typeof npcClip>[0]);
    expect(pose('walk', 'walking')).toBe('walking');
    expect(
      ['studying', 'eating', 'chatting', 'sleeping', 'resting'].map((a) => pose('sit', a)),
    ).toEqual(['sit-work', 'sit-eat', 'sit-talk', 'sleep', 'sitting']);
    expect(
      ['teaching', 'stretching', 'performing', 'browsing', 'working out', 'waiting'].map((a) =>
        pose('stand', a),
      ),
    ).toEqual(['talk', 'stretch', 'perform', 'browse', 'jacks', 'idle']);
  });

  it('marks people who have something new to say', () => {
    const named = getNpcs().filter((npc) => npc.named);
    const badges = named.map((npc) => questBadge(npc, emptyProgress()));
    expect(badges).toContain('!');
    expect(
      questBadge(
        getNpcs().find((npc) => !npc.named)!,
        emptyProgress(),
      ),
    ).toBeUndefined();
  });
});
