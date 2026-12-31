import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AGES,
  appearanceSchema,
  BACKWEAR,
  completeLook,
  DEFAULT_APPEARANCE,
  EYEWEAR,
  FRAMES,
  HEADWEAR,
  KEEPS,
  WRISTWEAR,
  randomAppearance,
  type Appearance,
} from '../../../shared/core/appearance';
import {
  likeness,
  PEOPLE,
  PERSON_IDS,
  personCard,
  type PersonId,
} from '../../../shared/core/people';
import { wrapAngle } from '../../../shared/core/math';
import type { Duet } from '../../../shared/protocol/binary';
import { DUET_GAP } from '../../../shared/sim/WorldSim';
import { getNpcs } from '../../../shared/npc/npcs';
import { repertoire, teachActs, writeTurn } from '../../../src/game/character/acts';
import { paintOf } from '../../../src/game/character/avatars';
import { openPeople, type PeopleKit } from '../../../src/game/character/material';
import { Animator, createPose, type ClipName } from '../../../src/game/character/poses';
import { BONE, BONES, PARENT } from '../../../src/game/character/rig';
import { CharacterView, SHAPES, type CharacterFrame } from '../../../src/game/scene/CharacterView';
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

describe('the people', () => {
  interface Card {
    id: string;
    triangles: number[];
  }
  const cards = JSON.parse(readFileSync('public/assets/avatars/index.json', 'utf8')) as Card[];

  it('are the same in the list and in the files, and few enough triangles for a crowd', () => {
    expect(cards.map(({ id }) => id).sort()).toEqual([...PERSON_IDS].sort());
    expect(PEOPLE.map(({ id }) => id)).toEqual(PERSON_IDS);
    for (const { id, triangles } of cards) {
      expect(triangles[0], id).toBeLessThan(16_000);
      expect(triangles[1], id).toBeLessThan(triangles[0] * 0.6);
      expect(triangles[2], id).toBeLessThan(triangles[1] * 0.6);
    }
    PARENT.forEach((parent, bone) => expect(parent).toBeLessThan(bone));
  });

  /** Everything drawn on somebody, as they stand. */
  const measure = async (look: Appearance) => {
    const view = new CharacterView(look, kit, false);
    await view.ready;
    await Promise.resolve();
    view.group.updateMatrixWorld(true);
    let low = Infinity;
    let high = -Infinity;
    let sum = 0;
    const at = new THREE.Vector3();
    const meshes = view.group.children.filter((child) => child instanceof THREE.SkinnedMesh);
    for (const mesh of meshes) {
      const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
      mesh.skeleton.update();
      for (let i = 0; i < position.count; i += 3) {
        let weight = 0;
        for (let k = 0; k < 4; k += 1) {
          weight += skinWeight.getComponent(i, k);
          if (skinIndex.getComponent(i, k) >= BONES.length)
            throw new Error('A vertex follows no bone.');
        }
        if (Math.abs(weight - 1) > 1e-3) throw new Error(`Weights add up to ${weight}.`);
        mesh.getVertexPosition(i, at);
        if (!Number.isFinite(at.y)) throw new Error('A vertex is nowhere.');
        low = Math.min(low, at.y);
        high = Math.max(high, at.y);
        sum += Math.abs(at.x) + Math.abs(at.z);
      }
    }
    view.dispose();
    return { low, high, sum, meshes: meshes.length };
  };

  it('all stand on the ground in their own clothes and in those of others', async () => {
    for (const [i, person] of PERSON_IDS.entries()) {
      const { cut } = personCard(person);
      const others = PERSON_IDS.filter((id) => personCard(id).cut === cut);
      for (const outfit of [person, others[(i * 5 + 3) % others.length]]) {
        const { low, high, meshes } = await measure(dressed({ person, outfit, back: 'none' }));
        expect(meshes, person).toBe(2);
        expect(Math.abs(low), `${person} in ${outfit}`).toBeLessThan(0.04);
        expect(high, person).toBeGreaterThan(1.5);
        expect(high, person).toBeLessThan(2.1);
      }
    }
  }, 60_000);

  it('wear every hat, bag, and watch there is', async () => {
    const plain = { head: 'none', eyewear: 'none', back: 'none', wrist: 'none' } as const;
    const wear = async (patch: Partial<Appearance>): Promise<void> => {
      for (const person of ['f-adult-14', 'm-adult-04'] as const) {
        const { meshes, high } = await measure(
          dressed({ person, outfit: person, ...plain, ...patch }),
        );
        expect(meshes, JSON.stringify(patch)).toBe(3);
        expect(high).toBeLessThan(2.35);
      }
    };
    for (const head of HEADWEAR.slice(1)) await wear({ head });
    for (const eyewear of EYEWEAR.slice(1)) await wear({ eyewear });
    for (const back of BACKWEAR.slice(1)) await wear({ back });
    for (const wrist of WRISTWEAR.slice(1)) await wear({ wrist });
  }, 60_000);

  it('come in the build that was asked for', async () => {
    const sizes: number[] = [];
    for (const body of ['slim', 'average', 'broad'] as const)
      sizes.push((await measure(dressed({ body, back: 'none' }))).sum);
    expect(sizes[0]).toBeLessThan(sizes[1]);
    expect(sizes[1]).toBeLessThan(sizes[2]);
    expect((await measure(dressed({ height: 1.08 }))).high).toBeGreaterThan(
      (await measure(dressed({ height: 0.92 }))).high + 0.2,
    );
  });

  it('dye what was asked for and leave the rest as it was photographed', () => {
    const { wardrobe } = kit;
    const own = paintOf(wardrobe, dressed({ keep: [...KEEPS] }));
    for (const part of [own.head, own.body]) {
      part.skin.forEach((v) => expect(v).toBeCloseTo(part === own.head ? 1 : v, 1));
      expect([part.hair, part.eyes, part.top, part.bottom, part.shoes]).toEqual(
        Array(5).fill(null),
      );
    }
    const dyed = paintOf(
      wardrobe,
      dressed({ keep: ['bottom'], skin: 9, topColor: 8, head: 'cap' }),
    );
    expect(dyed.body.top).not.toBeNull();
    expect(dyed.body.bottom).toBeNull();
    expect(dyed.head.hair).not.toBeNull();
    expect(dyed.head.hat).not.toBeNull();
    expect(dyed.head.skin[0]).toBeLessThan(0.7);
  });

  it('hang long hair from its own bone, and leave short hair on the head', async () => {
    const { wardrobe } = kit;
    const loose = async (id: PersonId): Promise<number> => {
      const { lods } = await wardrobe.borrow(id, 'head');
      const { skinIndex, skinWeight } = lods[0].attributes;
      let most = 0;
      for (let i = 0; i < skinIndex.count; i += 1) {
        let whole = 0;
        for (let k = 0; k < 4; k += 1) {
          whole += skinWeight.getComponent(i, k);
          if (skinIndex.getComponent(i, k) === BONE.mane)
            most = Math.max(most, skinWeight.getComponent(i, k));
        }
        expect(whole).toBeCloseTo(1, 1);
      }
      wardrobe.giveBack(id, 'head');
      return most;
    };
    expect(await loose('f-adult-14')).toBeGreaterThan(0.6);
    expect(await loose('m-adult-20')).toBeLessThan(0.05);
  });

  it('share their files and let go of them after a while', async () => {
    const views = PERSON_IDS.slice(0, 14).map(
      (person) => new CharacterView(dressed({ person, outfit: person }), kit, false),
    );
    await Promise.all(views.map((view) => view.ready));
    const twin = new CharacterView(
      dressed({ person: PERSON_IDS[0], outfit: PERSON_IDS[0] }),
      kit,
      false,
    );
    await twin.ready;
    expect(kit.wardrobe.size).toBeGreaterThanOrEqual(28);
    for (const view of [...views, twin]) view.dispose();
    expect(kit.wardrobe.size).toBeLessThanOrEqual(10);
  });

  it('find a likeness for every look saved before they existed', () => {
    for (const skin of [0, 4, 9])
      for (const frame of FRAMES)
        for (const age of AGES) {
          const look = { ...dressed({ skin, frame, age }), person: undefined, outfit: undefined };
          const { person, outfit } = likeness(look);
          expect(personCard(person).cut).toBe(personCard(outfit).cut);
          expect(personCard(person).age).toBe(age);
          if (age === 'young')
            expect(Math.abs(personCard(person).skin - skin)).toBeLessThanOrEqual(4);
        }
  });
});

describe('recorded motion', () => {
  const pose = () => createPose();

  it('reads turns back as the smallest angles that make them', () => {
    const out = pose();
    const q = new THREE.Quaternion();
    for (const [x, y, z] of [
      [0.3, -0.4, 0.2],
      [-2.2, 0.1, -0.1],
      [1.9, 0.2, 0.3],
    ]) {
      writeTurn(out, 7, q.setFromEuler(new THREE.Euler(x, y, z, 'YXZ')));
      [x, y, z].forEach((v, i) => expect(out[21 + i]).toBeCloseTo(v, 4));
    }
  });

  it('knows something to do for every moment, and moves no joint further than it goes', () => {
    const known = repertoire()!;
    for (const sex of ['f', 'm'] as const)
      for (const kind of ['idle', 'talk', 'listen', 'phone', 'call', 'wave', 'sit'] as const) {
        const acts = known.of(kind, sex);
        expect(acts.length, kind).toBeGreaterThan(0);
        for (const act of acts)
          for (let t = 0; t < act.seconds; t += 0.7) {
            const out = pose();
            known.write(out, act, t);
            // Knees and elbows bend one way only.
            expect(out[BONE.shinL * 3]).toBeGreaterThan(-0.15);
            expect(out[BONE.shinR * 3]).toBeGreaterThan(-0.15);
            expect(Math.abs(out[BONE.head * 3 + 1])).toBeLessThan(1.4);
          }
      }
  });

  it('goes on without a jolt from one thing to the next, for minutes', () => {
    for (const clip of ['idle', 'talk', 'sitting', 'sit-talk'] as const) {
      const animator = new Animator(4.2, null, 'f');
      const turn = (out: Float32Array, bone: number): THREE.Quaternion =>
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(out[bone * 3], out[bone * 3 + 1], out[bone * 3 + 2], 'YXZ'),
        );
      animator.play(clip);
      for (let i = 0; i < 30; i += 1) animator.update(1 / 30);
      const bones = [BONE.chest, BONE.armL, BONE.armR, BONE.foreR, BONE.thighL];
      let before = bones.map((bone) => turn(animator.update(1 / 30), bone));
      let still = 0;
      for (let i = 0; i < 30 * 100; i += 1) {
        const now = animator.update(1 / 30);
        const next = bones.map((bone) => turn(now, bone));
        const most = Math.max(...next.map((q, k) => q.angleTo(before[k])));
        expect(most, clip).toBeLessThan(0.5);
        if (most < 1e-5) still += 1;
        before = next;
      }
      expect(still).toBeLessThan(30);
    }
  });

  it('still moves people when the recordings did not arrive', () => {
    const file = readFileSync('public/assets/motion.bin');
    teachActs(null);
    const animator = new Animator(1);
    animator.play('wave');
    const first = animator.update(0.5).slice();
    expect(animator.update(0.3)).not.toEqual(first);
    teachActs(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
    expect(repertoire()).not.toBeNull();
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
    // Whatever they were recorded doing, they do not turn round for somebody behind them.
    expect(Math.abs(turn([0.1, 1.6, 4]))).toBeLessThan(0.8);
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

  it('smiles, speaks, and blinks with the shapes the artist made', async () => {
    const view = new CharacterView(DEFAULT_APPEARANCE, kit, false);
    await view.ready;
    await Promise.resolve();
    const mesh = view.group.children.find(
      (child): child is THREE.SkinnedMesh =>
        child instanceof THREE.SkinnedMesh && Boolean(child.geometry.morphAttributes.position),
    )!;
    expect(mesh.geometry.morphAttributes.position).toHaveLength(SHAPES.length);
    const shows = (shape: (typeof SHAPES)[number]): number =>
      mesh.morphTargetInfluences![SHAPES.indexOf(shape)];
    let blinked = 0;
    const hold = (frame: Partial<CharacterFrame>, seconds = 1.5): void => {
      for (let i = 0; i < seconds * 60; i += 1) {
        view.update({ x: 0, y: 0, z: 0, facing: 0, clip: 'idle', speed: 0, ...frame }, 1 / 60);
        blinked = Math.max(blinked, shows('blink'));
      }
    };
    hold({}, 8);
    expect(blinked).toBeGreaterThan(0.8);
    expect(shows('smile')).toBeLessThan(0.05);
    hold({ feeling: { smile: 1, brows: 1 } });
    expect(shows('smile')).toBeGreaterThan(0.6);
    expect(shows('raise-left')).toBeGreaterThan(0.4);
    hold({ mouth: { open: 1, wide: -1 } });
    expect(shows('oh')).toBeGreaterThan(0.5);
    hold({ mouth: { open: 1, wide: 0 } });
    expect(shows('aa')).toBeGreaterThan(0.6);
    hold({ mouth: null });
    expect(shows('aa')).toBeLessThan(0.05);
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
    expect(kinds('person')).toBeGreaterThan(28);
    expect(kinds('outfit')).toBeGreaterThan(26);
    expect(kinds('body')).toBe(5);
    for (const npc of getNpcs())
      expect(appearanceSchema.safeParse(npc.appearance).success).toBe(true);
  });
});
