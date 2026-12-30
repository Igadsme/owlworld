import { FACES, SKIN_TONES, type Appearance } from '../../../shared/core/appearance';
import { createRng } from '../../../shared/core/math';
import type { PeopleLibrary } from './library';
import { BONE, BONES, PARENT } from './rig';

/** How strongly each named shape applies to a person. */
export type ShapeMix = Record<string, number>;

const WOMANLY: Record<Appearance['frame'], number> = { feminine: 1, neutral: 0.5, masculine: 0 };

/** Ancestry of a face, leaning on the skin tone but never fixed by it. */
function ancestry(look: Appearance, rng: () => number): [number, number, number] {
  const depth = look.skin / (SKIN_TONES.length - 1);
  const african = Math.max(0, depth * 1.5 - 0.45) + rng() * 0.25;
  const asian = Math.max(0, 0.75 - Math.abs(depth - 0.3) * 2.2) * rng() * 1.6;
  const caucasian = Math.max(0, 1 - depth * 1.35) + rng() * 0.25;
  const total = african + asian + caucasian;
  return [african / total, asian / total, caucasian / total];
}

const EITHER_WAY: readonly (readonly [string, string, number])[] = [
  ['nose-scale-horiz-incr', 'nose-scale-horiz-decr', 0.5],
  ['nose-scale-vert-incr', 'nose-scale-vert-decr', 0.5],
  ['nose-point-up', 'nose-point-down', 0.5],
  ['nose-hump-incr', 'nose-curve-concave', 0.5],
  ['mouth-scale-horiz-incr', 'mouth-scale-horiz-decr', 0.5],
  ['mouth-lowerlip-volume-incr', 'mouth-lowerlip-volume-decr', 0.6],
  ['chin-width-incr', 'chin-width-decr', 0.6],
  ['chin-prominent-incr', 'chin-prominent-decr', 0.5],
  ['cheek-volume-incr', 'cheek-volume-decr', 0.6],
  ['eye-scale-incr', 'eye-scale-decr', 0.4],
  ['eye-trans-in', 'eye-trans-out', 0.4],
  ['eye-corner2-up', 'eye-corner2-down', 0.5],
  ['forehead-scale-vert-incr', 'forehead-scale-vert-decr', 0.4],
];
const HEADS = [
  'head-oval',
  'head-round',
  'head-square',
  'head-rectangular',
  'head-diamond',
  'head-triangular',
  'head-invertedtriangular',
];

/** Turns the choices in the editor into amounts of each shape in the people file. */
export function mixShapes(look: Appearance): ShapeMix {
  const mix: ShapeMix = {};
  const add = (name: string, amount: number): void => {
    if (amount !== 0) mix[name] = (mix[name] ?? 0) + amount;
  };
  const f = WOMANLY[look.frame];
  const both = (name: string, amount: number): void => {
    add(`${name}-f`, amount * f);
    add(`${name}-m`, amount * (1 - f));
  };
  const rng = createRng(7919 * (look.face % FACES) + 13);
  const age = look.age === 'older' ? 0.75 : 0;
  const [african, asian, caucasian] = ancestry(look, rng);
  both('african', african * (1 - age));
  both('asian', asian * (1 - age));
  both('caucasian', caucasian * (1 - age));
  both('old', age);
  if (look.body === 'slim') both('slim', 0.75);
  if (look.body === 'athletic') both('strong', 0.55);
  if (look.body === 'curvy') both('heavy', 0.38);
  if (look.body === 'broad') {
    both('heavy', 0.55);
    both('strong', 0.35);
  }
  for (const [more, less, most] of EITHER_WAY) {
    const amount = (rng() * 2 - 1) * most;
    add(amount > 0 ? more : less, Math.abs(amount));
  }
  add(HEADS[Math.floor(rng() * HEADS.length)], 0.35 + rng() * 0.35);
  add('cheek-bones-incr', rng() * 0.6);
  add('ear-wing-incr', rng() * 0.4);
  if (look.body === 'broad' || look.body === 'curvy') add('head-fat-incr', 0.35);
  if (look.body === 'slim') add('cheek-volume-decr', 0.3);

  if (look.eyes === 'round') add('eye-height2-incr', 0.45);
  if (look.eyes === 'almond') add('eye-corner2-up', 0.7);
  if (look.eyes === 'wide') add('eye-scale-incr', 0.6);
  if (look.eyes === 'sleepy') add('eye-height2-decr', 0.6);
  if (look.nose === 'button') {
    add('nose-point-up', 0.5);
    add('nose-scale-vert-decr', 0.35);
  }
  if (look.nose === 'straight') add('nose-width2-decr', 0.35);
  if (look.nose === 'broad') {
    add('nose-scale-horiz-incr', 0.6);
    add('nose-flaring-incr', 0.5);
  }
  if (look.mouth === 'smile') add('smile', 0.5);
  if (look.mouth === 'grin') add('grin', 0.5);
  if (look.mouth === 'smirk') add('mouth-angles-up', 0.7);
  return mix;
}

/** Morphed body vertices, still in decimetres and in the source's arms-out pose. */
export function morphBody(library: PeopleLibrary, mix: ShapeMix): Float32Array {
  const out = library.rest.slice();
  for (const [name, amount] of Object.entries(mix)) {
    const shape = library.shapes.get(name);
    if (!shape) throw new Error(`People file has no shape called ${name}.`);
    const { at, by } = shape;
    for (let i = 0, j = 0; i < at.length; i += 1, j += 3) {
      out[at[i]] += by[j] * amount;
      out[at[i] + 1] += by[j + 1] * amount;
      out[at[i] + 2] += by[j + 2] * amount;
    }
  }
  return out;
}

export function findJoints(library: PeopleLibrary, body: Float32Array): Float32Array {
  const joints = new Float32Array(BONES.length * 3);
  library.bones.forEach(({ joint }, i) => {
    for (const vertex of joint)
      for (let axis = 0; axis < 3; axis += 1)
        joints[i * 3 + axis] += body[vertex * 3 + axis] / joint.length;
  });
  return joints;
}

/** For each bone a rotation (nine numbers, by rows) followed by the joint's new place. */
export type Stance = Float32Array;

type Vec = [number, number, number];
const unit = ([x, y, z]: Vec): Vec => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** The shortest turn that takes one direction to another. */
function turnTo(from: Vec, to: Vec): number[] {
  const [ax, ay, az] = unit(from);
  const [bx, by, bz] = unit(to);
  const x = ay * bz - az * by;
  const y = az * bx - ax * bz;
  const z = ax * by - ay * bx;
  const c = ax * bx + ay * by + az * bz;
  const k = 1 / (1 + c);
  return [
    x * x * k + c,
    x * y * k - z,
    x * z * k + y,
    x * y * k + z,
    y * y * k + c,
    y * z * k - x,
    x * z * k - y,
    y * z * k + x,
    z * z * k + c,
  ];
}
const FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * The source model stands with its arms and legs apart. Poses are written for a body standing
 * straight with its arms down, so every person is turned that way before their bones are bound.
 */
export function standStraight(joints: Float32Array): { stance: Stance; joints: Float32Array } {
  const stance = new Float32Array(BONES.length * 12);
  const placed = new Float32Array(joints.length);
  const at = (bone: number): Vec => [joints[bone * 3], joints[bone * 3 + 1], joints[bone * 3 + 2]];
  const toward = (from: number, to: number): Vec => {
    const a = at(from);
    const b = at(to);
    return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  };
  const aim = new Map<number, number[]>();
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const [clav, arm, fore, hand, thigh, shin, foot] = (
      ['clav', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'] as const
    ).map((bone) => BONE[`${bone}${side}`]);
    const lower = turnTo([sign, 0, 0], [sign, -0.12, 0]);
    aim.set(clav, lower);
    aim.set(arm, turnTo(toward(arm, fore), [sign * 0.13, -1, -0.02]));
    const down = turnTo(toward(fore, hand), [sign * 0.06, -1, 0.1]);
    aim.set(fore, down);
    aim.set(hand, down);
    aim.set(thigh, turnTo(toward(thigh, shin), [sign * 0.015, -1, 0.01]));
    aim.set(shin, turnTo(toward(shin, foot), [sign * 0.01, -1, -0.03]));
    aim.set(foot, FLAT);
  }
  BONES.forEach((_, bone) => {
    const parent = PARENT[bone];
    const inherited = parent < 0 ? FLAT : stance.subarray(parent * 12, parent * 12 + 9);
    const turn = aim.get(bone) ?? inherited;
    stance.set(turn, bone * 12);
    const place = parent < 0 ? at(bone) : placed.slice(parent * 3, parent * 3 + 3);
    if (parent >= 0) {
      const v = toward(parent, bone);
      for (let r = 0; r < 3; r += 1)
        place[r] +=
          inherited[r * 3] * v[0] + inherited[r * 3 + 1] * v[1] + inherited[r * 3 + 2] * v[2];
    }
    placed.set(place, bone * 3);
    stance.set(place, bone * 12 + 9);
  });
  return { stance, joints: placed };
}

/** Applies the stance to one point with up to four bones. */
export function settlePoint(
  stance: Stance,
  joints: Float32Array,
  bones: Uint8Array,
  weights: Uint8Array,
  at: number,
  point: Float32Array,
  into: Float32Array,
  to: number,
): void {
  const px = point[0];
  const py = point[1];
  const pz = point[2];
  let x = 0;
  let y = 0;
  let z = 0;
  for (let k = 0; k < 4; k += 1) {
    const w = weights[at + k] / 255;
    if (w === 0) continue;
    const bone = bones[at + k];
    const vx = px - joints[bone * 3];
    const vy = py - joints[bone * 3 + 1];
    const vz = pz - joints[bone * 3 + 2];
    const m = bone * 12;
    x += w * (stance[m] * vx + stance[m + 1] * vy + stance[m + 2] * vz + stance[m + 9]);
    y += w * (stance[m + 3] * vx + stance[m + 4] * vy + stance[m + 5] * vz + stance[m + 10]);
    z += w * (stance[m + 6] * vx + stance[m + 7] * vy + stance[m + 8] * vz + stance[m + 11]);
  }
  into[to] = x;
  into[to + 1] = y;
  into[to + 2] = z;
}
