import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  appearanceSchema,
  BOTTOM_STYLES,
  completeLook,
  DEFAULT_APPEARANCE,
  HAIR_STYLES,
  HEADWEAR,
  WRISTWEAR,
  randomAppearance,
  SHOE_STYLES,
  TOP_STYLES,
  type Appearance,
} from '../../../shared/core/appearance';
import { wrapAngle } from '../../../shared/core/math';
import type { Duet } from '../../../shared/protocol/binary';
import { DUET_GAP } from '../../../shared/sim/WorldSim';
import { getNpcs } from '../../../shared/npc/npcs';
import { buildPerson, LODS } from '../../../src/game/character/build';
import { readPeople } from '../../../src/game/character/library';
import { openPeople, type PeopleKit } from '../../../src/game/character/material';
import type { ClipName } from '../../../src/game/character/poses';
import { BONE, BONES, PARENT } from '../../../src/game/character/rig';
import { CharacterView, type CharacterFrame } from '../../../src/game/scene/CharacterView';
import { serveAssets } from './support';

let kit: PeopleKit;
beforeAll(async () => {
  serveAssets();
  kit = await openPeople({ rich: true });
});
afterAll(() => {
  kit.dispose();
  vi.restoreAllMocks();
});

const dressed = (patch: Partial<Appearance>): Appearance => ({ ...DEFAULT_APPEARANCE, ...patch });

describe('people file', () => {
  it('names the same bones in the same order as the game', () => {
    expect(kit.library.bones.map((bone) => bone.name)).toEqual(BONES);
    PARENT.forEach((parent, bone) => expect(parent).toBeLessThan(bone));
  });

  it('shares every vertex out completely, so skin never creases', () => {
    const { boneWeight } = kit.library;
    for (let i = 0; i < boneWeight.length; i += 4)
      expect(boneWeight[i] + boneWeight[i + 1] + boneWeight[i + 2] + boneWeight[i + 3]).toBe(255);
  });

  it('refuses anything else', async () => {
    await expect(readPeople(new ArrayBuffer(64))).rejects.toThrow('not a people file');
  });
});

describe('buildPerson', () => {
  const check = (look: Appearance): void => {
    const person = buildPerson(kit.library, look);
    expect(person.lods).toHaveLength(LODS);
    const triangles = person.lods.map((geometry) => geometry.index!.count / 3);
    expect(triangles[0]).toBeLessThan(45_000);
    expect(triangles[1]).toBeLessThan(triangles[0] * 0.6);
    expect(triangles[2]).toBeLessThan(triangles[1]);
    const { position, skinWeight, skinIndex } = person.lods[0].attributes;
    let low = Infinity;
    let high = -Infinity;
    for (const at of person.lods[0].index!.array) {
      const y = position.getY(at);
      if (!Number.isFinite(y)) throw new Error('A vertex is nowhere.');
      low = Math.min(low, y);
      high = Math.max(high, y);
      if (skinIndex.getX(at) >= BONES.length) throw new Error('A vertex follows no bone.');
      const sum =
        skinWeight.getX(at) + skinWeight.getY(at) + skinWeight.getZ(at) + skinWeight.getW(at);
      if (Math.abs(sum - 1) > 1e-6) throw new Error(`Weights add up to ${sum}.`);
    }
    // Soles on the ground, and the size of a person.
    expect(Math.abs(low)).toBeLessThan(0.02);
    expect(high).toBeGreaterThan(1.4);
    expect(high).toBeLessThan(2.35);
    for (const geometry of person.lods) geometry.dispose();
  };

  it('dresses people in everything there is', () => {
    for (const hair of HAIR_STYLES) check(dressed({ hair }));
    for (const top of TOP_STYLES) check(dressed({ top, frame: 'feminine' }));
    for (const bottom of BOTTOM_STYLES) check(dressed({ bottom, frame: 'masculine' }));
    for (const shoes of SHOE_STYLES) check(dressed({ shoes, age: 'older' }));
    for (const head of HEADWEAR) check(dressed({ head }));
    for (const wrist of WRISTWEAR) check(dressed({ wrist, top: 'tee' }));
    for (let seed = 0; seed < 12; seed += 1) check(randomAppearance(seed));
  }, 60_000);

  it('gives each face, frame, and age its own shape', () => {
    const shape = (patch: Partial<Appearance>): string => {
      const person = buildPerson(kit.library, dressed(patch));
      const { array } = person.lods[0].attributes.position;
      let sum = 0;
      for (let i = 0; i < array.length; i += 1) sum += array[i] * ((i % 7) + 1);
      return sum.toFixed(3);
    };
    const shapes = [
      {},
      { frame: 'feminine' },
      { frame: 'masculine' },
      { age: 'older' },
      { face: 5 },
      { face: 11 },
      { body: 'broad' },
      { nose: 'broad' },
    ] as Partial<Appearance>[];
    expect(new Set(shapes.map(shape)).size).toBe(shapes.length);
  });
});

describe('movement', () => {
  const FEET = ['footL', 'footR'] as const;
  /** Heights and forward positions of both ankles while someone keeps moving. */
  const walk = (clip: ClipName, speed: number, look = DEFAULT_APPEARANCE) => {
    const view = new CharacterView(look, kit, false);
    const bones: THREE.Object3D[] = [];
    view.group.traverse((child) => {
      if (child instanceof THREE.Bone) bones.push(child);
    });
    const named = FEET.map((name) => bones.find((bone) => bone.name === name)!);
    const at = new THREE.Vector3();
    const samples: { y: number; z: number }[][] = [[], []];
    const dt = 1 / 120;
    let z = 0;
    for (let i = 0; i < 480; i += 1) {
      z -= speed * dt;
      view.update({ x: 0, y: 0, z, facing: 0, clip, speed }, dt);
      if (i < 240) continue;
      view.group.updateMatrixWorld(true);
      named.forEach((foot, side) => {
        foot.getWorldPosition(at);
        samples[side].push({ y: at.y, z: at.z });
      });
    }
    view.dispose();
    return { samples, dt };
  };

  it.each([
    ['walking', 1.5],
    ['walking', 2.4],
    ['running', 5],
  ] as const)('does not slide while %s at %f m/s', (clip, speed) => {
    const { samples, dt } = walk(clip, speed);
    for (const side of samples) {
      const floor = Math.min(...side.map(({ y }) => y));
      expect(floor).toBeGreaterThan(0.03);
      expect(floor).toBeLessThan(0.13);
      // Flat on the ground, a foot stays where it was put.
      const drift: number[] = [];
      for (let i = 1; i < side.length; i += 1)
        if (side[i].y < floor + 0.012 && side[i - 1].y < floor + 0.012)
          drift.push(Math.abs(side[i].z - side[i - 1].z) / dt);
      drift.sort((a, b) => a - b);
      expect(drift.length).toBeGreaterThan(5);
      expect(drift[Math.floor(drift.length / 2)]).toBeLessThan(speed * 0.25);
    }
  });

  it('bends the knee on a step and stands with both feet on the ground', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const ankle = (name: string): number => {
      view.group.updateMatrixWorld(true);
      return view.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).y;
    };
    const stand = (ground: (x: number, z: number) => number): number[] => {
      for (let i = 0; i < 120; i += 1)
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip: 'idle', speed: 0, ground }, 1 / 60);
      return FEET.map(ankle);
    };
    const [left, right] = stand(() => 0);
    expect(Math.abs(left - right)).toBeLessThan(0.02);
    const [up, down] = stand((x) => (x < 0 ? 0.16 : 0));
    expect(Math.abs(Math.abs(up - down) - 0.16)).toBeLessThan(0.03);
    view.dispose();
  });

  it('looks at people in front and ignores what is behind', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const turn = (watch: [number, number, number]): number => {
      for (let i = 0; i < 90; i += 1)
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip: 'idle', speed: 0, watch }, 1 / 60);
      const head = view.group.getObjectByName('head')!;
      const neck = view.group.getObjectByName('neck')!;
      return head.rotation.y + neck.rotation.y;
    };
    const right = turn([2, 1.6, -2]);
    const left = turn([-2, 1.6, -2]);
    expect(Math.abs(right - left)).toBeGreaterThan(0.4);
    expect(Math.abs(turn([0.1, 1.6, 4]))).toBeLessThan(0.35);
    view.dispose();
  });

  it('keeps its feet where they stand while the body turns, then steps after it', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const point = (name: string): THREE.Vector3 => {
      view.group.updateMatrixWorld(true);
      return view.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    };
    const pointing = (side: string): number => {
      const toe = point(`toe${side}`).sub(point(`foot${side}`));
      return Math.atan2(-toe.x, -toe.z);
    };
    let facing = 0;
    const turn = (rate: number, seconds: number): number => {
      let lifted = 0;
      const floor = Math.min(point('footL').y, point('footR').y);
      for (let t = 0; t < seconds; t += 1 / 60) {
        facing += rate / 60;
        view.update({ x: 0, y: 0, z: 0, facing, clip: 'idle', speed: 0 }, 1 / 60);
        lifted = Math.max(lifted, Math.max(point('footL').y, point('footR').y) - floor);
      }
      return lifted;
    };
    turn(0, 1);
    const before = pointing('L');
    turn(0.9, 0.3);
    expect(Math.abs(pointing('L') - before)).toBeLessThan(0.06);
    expect(turn(2, 0.8)).toBeGreaterThan(0.025);
    turn(0, 1.6);
    expect(Math.abs(wrapAngle(pointing('L') - before - facing))).toBeLessThan(0.14);
    view.dispose();
  });

  it('leans into a bend, and into speeding up', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const head = (): THREE.Vector3 =>
      view.group.worldToLocal(
        view.group.getObjectByName('head')!.getWorldPosition(new THREE.Vector3()),
      );
    const run = (spin: number, speed: (t: number) => number, seconds: number): THREE.Vector3 => {
      let [x, z, facing] = [0, 0, 0];
      const sum = new THREE.Vector3();
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps; i += 1) {
        const pace = speed(i / 60);
        facing += spin / 60;
        x -= (Math.sin(facing) * pace) / 60;
        z -= (Math.cos(facing) * pace) / 60;
        view.update({ x, y: 0, z, facing, clip: 'running', speed: pace }, 1 / 60);
        view.group.updateMatrixWorld(true);
        sum.add(head());
      }
      return sum.divideScalar(steps);
    };
    const straight = run(0, () => 5, 1.2);
    // Turning left leans to the left, which is +X for a figure facing +Z.
    expect(run(1.8, () => 5, 1.2).x - straight.x).toBeGreaterThan(0.05);
    expect(run(0, (t) => 1.5 + t * 6, 0.8).z - straight.z).toBeGreaterThan(0.01);
    view.dispose();
  });

  it('smiles, speaks, and raises its brows with the skin, not only the bones', () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    const mesh = view.group.children[0] as THREE.SkinnedMesh;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const shareOf = (bone: number): number => {
      let sum = 0;
      for (let i = 0; i < skinIndex.count; i += 1)
        for (let k = 0; k < 4; k += 1)
          if (skinIndex.getComponent(i, k) === bone) sum += skinWeight.getComponent(i, k);
      return sum;
    };
    for (const bone of ['browL', 'browR', 'cornerL', 'cornerR'] as const)
      expect(shareOf(BONE[bone]), bone).toBeGreaterThan(8);
    const place = (name: string): THREE.Vector3 =>
      view.group.getObjectByName(name)!.position.clone();
    const hold = (frame: Partial<CharacterFrame>): void => {
      for (let i = 0; i < 90; i += 1)
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip: 'idle', speed: 0, ...frame }, 1 / 60);
    };
    hold({});
    const [corner, brow] = [place('cornerL'), place('browL')];
    hold({ feeling: { smile: 1, brows: 1 } });
    expect(place('cornerL').y - corner.y).toBeGreaterThan(0.007);
    expect(place('cornerL').x).toBeGreaterThan(corner.x);
    expect(place('cornerR').x).toBeLessThan(-corner.x + 0.004);
    expect(place('browL').y - brow.y).toBeGreaterThan(0.004);
    const jaw = view.group.getObjectByName('jaw')!;
    hold({ mouth: { open: 1, wide: -1 } });
    expect(jaw.rotation.x).toBeGreaterThan(0.12);
    expect(place('cornerL').x).toBeLessThan(corner.x);
    hold({ mouth: null });
    expect(jaw.rotation.x).toBeLessThan(0.02);
    view.dispose();
  });

  it('joins hands exactly in the middle, whoever the two are', () => {
    const pair = [dressed({ height: 0.94 }), dressed({ height: 1.06, frame: 'masculine' })].map(
      (look) => new CharacterView(look, kit, false),
    );
    const wrists = (kind: Duet, at: number): THREE.Vector3[] => {
      const half = DUET_GAP[kind] / 2;
      for (const view of pair)
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip: 'idle', speed: 0 }, 1);
      for (let t = 0; t < at; t += 1 / 60)
        pair.forEach((view, i) =>
          view.update(
            { x: 0, y: 0, z: i ? -half : half, facing: i ? Math.PI : 0, clip: kind, speed: 0 },
            1 / 60,
          ),
        );
      return pair.map((view) => {
        view.group.updateMatrixWorld(true);
        return view.group.getObjectByName('handR')!.getWorldPosition(new THREE.Vector3());
      });
    };
    for (const [kind, at, gap] of [
      ['handshake', 1.2, 0.2],
      ['high-five', 0.6, 0.1],
      ['fist-bump', 0.65, 0.24],
    ] as const) {
      const [one, two] = wrists(kind, at);
      expect(one.distanceTo(two), kind).toBeLessThan(gap);
      expect(Math.abs(one.y - two.y), kind).toBeLessThan(0.02);
    }
    for (const view of pair) view.dispose();
  });

  it('has a bone for every name', () => {
    expect(BONES.every((name) => BONE[name] >= 0)).toBe(true);
  });
});

describe('appearance', () => {
  it('fills in looks saved by the first release', () => {
    const { frame, age, face, ...old } = DEFAULT_APPEARANCE;
    expect(completeLook(old)).toEqual({ ...old, frame, age, face });
    expect(appearanceSchema.parse(old)).toEqual({ ...old, frame, age, face });
    expect(completeLook({ ...old, face: 9 }).face).toBe(9);
  });

  it('only makes looks the server accepts, and a mixed crowd', () => {
    const looks = Array.from({ length: 300 }, (_, i) => randomAppearance(i));
    for (const look of looks) expect(appearanceSchema.safeParse(look).success).toBe(true);
    const kinds = (key: keyof Appearance): number => new Set(looks.map((look) => look[key])).size;
    expect(kinds('skin')).toBe(10);
    expect(kinds('hair')).toBeGreaterThan(12);
    expect(kinds('face')).toBe(16);
    expect(kinds('frame')).toBe(3);
    expect(kinds('body')).toBe(5);
    for (const npc of getNpcs())
      expect(appearanceSchema.safeParse(npc.appearance).success).toBe(true);
  });
});
