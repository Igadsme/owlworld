import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import { emptyProgress } from '../../../shared/activities/quests';
import { DAY_MS, HOUR_MS, SEASONS, WEATHER_KINDS } from '../../../shared/env/clock';
import { getNpcs } from '../../../shared/npc/npcs';
import { CAMPUS_IDS, getCampus } from '../../../shared/world/campus';
import { getInterior } from '../../../shared/world/interiors';
import type { BuildingProgram } from '../../../shared/world/manifest';
import type { ZoneId } from '../../../shared/world/types';
import { getFleet } from '../../../shared/traffic/fleet';
import { VEHICLES } from '../../../shared/traffic/kinds';
import { getZone } from '../../../shared/world/zones';
import { ANIMATIONS } from '../../../shared/protocol/binary';
import { CharacterView, characterModels } from '../../../src/game/scene/CharacterView';
import { openPeople, type PeopleKit } from '../../../src/game/character/material';
import { npcClip, questBadge } from '../../../src/game/scene/People';
import { PHOTO_REACH } from '../../../src/game/scene/PhotoRig';
import { Stage, seasonOverride, weatherOverride } from '../../../src/game/scene/Stage';
import { createMaterials } from '../../../src/game/render/materials';
import { ceilingAt, InteriorScene } from '../../../src/game/world/interior';
import { useGameStore } from '../../../src/state/store';
import { COMMONS, LIBRARY, onGround, UNION } from '../../support/places';
import { place, serveAssets, startSolo, stubCanvas, type SoloGame } from './support';

/** Everything the renderer would draw, minus the drawing: geometry, transforms, and lifetimes. */
const store = () => useGameStore.getState();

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
  /** Draws until the zone stands, letting the build's timers run. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4000 && !stage.update(game.client, 1 / 60, viewport); i += 1)
      await vi.advanceTimersByTimeAsync(5);
    frames(4);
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
    serveAssets();
    stage = new Stage({ graphicsQuality: 'high', shadows: 'off', textures: 'low' }, layer);
    const steps: number[] = [];
    await stage.load('kennesaw', (fraction) => steps.push(fraction));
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
    expect(characterModels.size).toBe(0);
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
    for (const kind of WEATHER_KINDS) {
      weatherOverride.value = kind;
      for (const season of SEASONS) {
        seasonOverride.value = season;
        frames(1);
      }
    }
    seasonOverride.value = undefined;
    weatherOverride.value = undefined;
    useGameStore.setState({
      waypoint: { zone: 'kennesaw', x: 62, z: -8, floor: 0, label: 'There', source: 'pin' },
    });
    frames(60);
    expect(game.client.route?.points.length).toBeGreaterThan(1);
  });

  it('draws vehicles that roll, and sits the player on one', () => {
    const { client } = game;
    const wheels = getFleet('kennesaw').vehicles.filter((it) => it.home);
    seasonOverride.value = 'winter';
    for (const kind of ['bike', 'cart', 'scooter', 'sedan'] as const) {
      const it = wheels.find((one) => one.kind === kind)!;
      const { x, z, yaw } = it.home!;
      const spec = VEHICLES[kind];
      const out = spec.width / 2 + 0.6;
      place(
        game,
        'kennesaw',
        onGround('kennesaw', x - Math.cos(yaw) * out, z + Math.sin(yaw) * out),
      );
      const hour = kind === 'cart' ? 22 : 12;
      vi.setSystemTime(Math.ceil(Date.now() / DAY_MS) * DAY_MS + hour * HOUR_MS);
      frames(20);
      client.send({ t: 'board', vehicle: it.index });
      frames(20);
      expect(client.ride, kind).toMatchObject({ vehicle: it.index });
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
      frames(40);
      for (const code of ['KeyW', 'KeyD'])
        window.dispatchEvent(new KeyboardEvent('keyup', { code }));
      const at = client.vehicleNow(it.index)!;
      const [px, , pz] = client.position;
      expect(Math.hypot(at.x - px, at.z - pz), kind).toBeLessThan(1.2);
      const drawn = stage.scene.getObjectByName(`vehicle:${it.index}`)!;
      expect(drawn.position.distanceTo(new THREE.Vector3(at.x, at.y, at.z))).toBeLessThan(0.6);
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
      frames(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
      client.send({ t: 'stand' });
      frames(20);
      expect(client.ride, kind).toBeNull();
    }
    seasonOverride.value = undefined;
  });

  it('opens umbrellas in the rain and closes them again', () => {
    const open = (): number => {
      let count = 0;
      stage.scene.traverseVisible((child) => {
        if (child.name === 'umbrella') count += 1;
      });
      return count;
    };
    weatherOverride.value = 'rain';
    // Long enough to have climbed out of the car first; hands are needed for that.
    frames(150);
    expect(open()).toBeGreaterThan(0);
    weatherOverride.value = 'clear';
    frames(10);
    expect(open()).toBe(0);
    weatherOverride.value = undefined;
  });

  it('looks past a shoulder, through the eyes, and flies for a photo', () => {
    const { client } = game;
    const set = store().updateSettings;
    client.camera.pitch = 0.1;
    const spot = (): THREE.Vector3 => stage.camera.position.clone();
    frames(30);
    const behind = spot();
    set({ cameraSide: 'right' });
    frames(60);
    expect(spot().distanceTo(behind)).toBeGreaterThan(0.2);
    set({ cameraSide: 'centre', cameraView: 'first', fieldOfView: 70 });
    frames(60);
    const [x, y, z] = client.position;
    expect(Math.hypot(spot().x - x, spot().z - z)).toBeLessThan(0.05);
    expect(spot().y - y).toBeGreaterThan(1.3);
    expect(stage.camera.fov).toBeCloseTo(70, 0);
    set({ cameraView: 'third', fieldOfView: 55 });
    frames(30);

    store().set({ photo: { drift: false, fov: 30 } });
    expect(client.canMove).toBe(false);
    const from = spot();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    frames(60);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    expect(spot().y).toBeGreaterThan(from.y + 1);
    expect(stage.camera.fov).toBe(30);
    // The character stays where it was, and the camera stays near it.
    expect(Math.hypot(client.position[0] - x, client.position[2] - z)).toBeLessThan(0.1);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
    frames(900);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
    expect(spot().distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(PHOTO_REACH + 2);
    store().set({ photo: { drift: true, fov: 30 } });
    const still = spot();
    frames(60);
    expect(spot().distanceTo(still)).toBeGreaterThan(0.1);
    // A selfie looks back at the player from the end of their arm, whichever way it is dragged.
    store().set({ photo: { drift: false, fov: 50, selfie: true } });
    frames(60);
    const face = new THREE.Vector3(x, y + 1.58, z);
    const ahead = new THREE.Vector3(-Math.sin(client.facing), 0, -Math.cos(client.facing));
    expect(spot().distanceTo(face)).toBeLessThan(1.1);
    expect(spot().sub(face).normalize().dot(ahead)).toBeGreaterThan(0.9);
    client.camera.yaw += 3;
    frames(60);
    expect(spot().sub(face).normalize().dot(ahead)).toBeGreaterThan(0.5);
    store().set({ photo: null });
    frames(5);
    expect(client.canMove).toBe(true);
    expect(spot().distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(8);
  });

  it('keeps only the interior that is in use, with the camera under its ceiling', () => {
    for (const zone of [LIBRARY, UNION, COMMONS] as ZoneId[]) {
      const { spawn } = getZone(zone);
      place(game, zone, [...spawn]);
      expect(game.client.zone).toBe(zone);
      stage.update(game.client, 1 / 60, viewport);
      frames(4);
      expect(visible(), zone).toBeGreaterThan(5);
      expect(stage.camera.position.y).toBeLessThan(ceilingAt(zone, ...spawn));
      const rooms = stage.scene.children.filter((child) => child.name.includes('/'));
      expect(rooms.map((child) => child.name)).toEqual([zone]);
    }
    place(game, 'kennesaw', onGround('kennesaw', 62, -8));
    frames(4);
    expect(visible()).toBeGreaterThan(20);
    stage.clearLabels();
  });

  it('builds the other campus on arrival and takes the first one down', async () => {
    const { spawn } = getCampus('marietta').anchors;
    place(game, 'marietta', onGround('marietta', spawn[0], spawn[1]));
    expect(stage.update(game.client, 1 / 60, viewport)).toBe(false);
    game.client.sceneReady = false;
    await settle();
    expect(game.client.sceneReady).toBe(true);
    const standing = stage.scene.children.filter((child) =>
      /^(kennesaw|marietta)$/.test(child.name),
    );
    expect(standing.map((child) => child.name)).toEqual(['marietta']);
    expect(stage.stats.props).toBeGreaterThan(20);
  }, 60_000);
});

describe('InteriorScene', () => {
  it('draws every storey of each kind of building with sound geometry', () => {
    stubCanvas();
    const materials = createMaterials({ rich: false, detail: false });
    const seen = new Set<BuildingProgram>();
    for (const id of CAMPUS_IDS)
      for (const building of getCampus(id).buildings) {
        if (!building.interior || seen.has(building.program)) continue;
        seen.add(building.program);
        const zone = building.interior;
        const room = new InteriorScene(
          zone,
          { materials, furniture: new Map(), view: materials.main },
          { graphicsQuality: 'low', shadows: false },
        );
        const { floors, floorHeight } = getInterior(zone);
        for (let floor = 0; floor < floors; floor += 1) {
          room.update(0, floor * floorHeight, -2, new Set(), 1 / 60);
          expect(room.shows(floor * floorHeight), `${zone} ${floor}`).toBe(true);
        }
        let triangles = 0;
        room.group.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          const { position } = (child.geometry as THREE.BufferGeometry).attributes;
          triangles += position.count / 3;
          child.geometry.computeBoundingSphere();
          expect(child.geometry.boundingSphere?.radius, zone).not.toBeNaN();
        });
        expect(triangles, zone).toBeGreaterThan(500);
        room.dispose();
      }
    expect(seen.size).toBeGreaterThan(6);
    materials.dispose();
  }, 60_000);

  it('swings a door that opens', () => {
    const materials = createMaterials({ rich: true, detail: false });
    const room = new InteriorScene(
      COMMONS,
      { materials, furniture: new Map(), view: materials.main },
      { graphicsQuality: 'high', shadows: true },
    );
    const door = getInterior(COMMONS).doors.find((one) => one.floor === 0)!;
    const matrices = (): number[] => {
      const all: number[] = [];
      room.group.traverse((child) => {
        if (child instanceof THREE.InstancedMesh) all.push(...child.instanceMatrix.array);
      });
      return all;
    };
    room.update(0, 0, -2, new Set(), 1 / 60);
    const shut = matrices();
    for (let i = 0; i < 60; i += 1) room.update(0, 0, -2, new Set([door.id]), 1 / 60);
    expect(matrices()).not.toEqual(shut);
    room.dispose();
    materials.dispose();
  });
});

describe('CharacterView', () => {
  let kit: PeopleKit;
  beforeAll(async () => {
    serveAssets();
    kit = await openPeople({ rich: true });
  });
  afterAll(() => {
    kit.dispose();
    vi.restoreAllMocks();
  });

  it('shares geometry between lookalikes and frees it with the last one', async () => {
    const [a, b] = [0, 1].map((seed) => new CharacterView(DEFAULT_APPEARANCE, kit, true, seed));
    expect(characterModels.size).toBe(1);
    a.setLook({ ...DEFAULT_APPEARANCE, bottom: 'skirt' });
    expect(characterModels.size).toBe(2);
    b.setDetail(1);
    b.setLook({ ...DEFAULT_APPEARANCE, bottom: 'shorts' });
    b.setLook({ ...DEFAULT_APPEARANCE, bottom: 'shorts' });
    a.dispose();
    b.dispose();
    // Clothes that were still on their way are let go once they arrive.
    await vi.waitFor(() => expect(characterModels.size).toBe(0));
  });

  it('animates every clip with finite poses', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const local = [
      'landing',
      'sit-work',
      'sit-talk',
      'talk',
      'stretch',
      'browse',
      'jacks',
    ] as const;
    const more = ['perform', 'phone', 'sit-phone', 'sleep'] as const;
    for (const clip of [...ANIMATIONS, ...local, ...more]) {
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
    const resting = (motion: string) =>
      [0, 1, 2, 3, 4].map((seed) =>
        npcClip({ motion, activity: 'relaxing' } as Parameters<typeof npcClip>[0], seed),
      );
    expect(resting('stand').filter((clip) => clip === 'phone' || clip === 'call')).toHaveLength(2);
    expect(resting('sit').filter((clip) => clip === 'sit-phone')).toHaveLength(2);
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
