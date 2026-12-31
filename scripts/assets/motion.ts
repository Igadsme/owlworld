/**
 * Turns recorded human motion into poses for the game's own bones.
 *
 *   npm run assets:fetch && npm run assets:motion
 *
 * The recordings are from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), as cut
 * and looped by the MIT-licensed `ara3d` package. Only its data is read; none of its code runs.
 * The result, src/game/character/motion.json, holds a few dozen frames per clip.
 */
import fs from 'node:fs';
import * as THREE from 'three';
import { BONE, BONES, PARENT, type BoneName } from '../../src/game/character/rig';

interface Take {
  duration: number;
  loop: boolean;
  travel?: [number, number, number];
  frames: number;
  bones: string[];
  rot: string;
  hips: string;
  dir: Record<string, [number, number, number]>;
  bias: Record<string, [number, number, number, number]>;
}

/** Clip name in the game, the recording it comes from, and how many frames are kept. */
const CLIPS = {
  walk: { from: 'walk', frames: 32 },
  slouch: { from: 'walk_slouch', frames: 32 },
  run: { from: 'run', frames: 32 },
  sit: { from: 'sit_idle', frames: 16 },
  'sit-down': { from: 'sit_down', frames: 30 },
  laugh: { from: 'laugh_hard', frames: 70 },
} as const;

const SOURCE: Partial<Record<BoneName, string>> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
};
for (const [side, word] of [
  ['L', 'Left'],
  ['R', 'Right'],
] as const)
  Object.assign(SOURCE, {
    [`clav${side}`]: `${word}Shoulder`,
    [`arm${side}`]: `${word}Arm`,
    [`fore${side}`]: `${word}ForeArm`,
    [`hand${side}`]: `${word}Hand`,
    [`thigh${side}`]: `${word}UpLeg`,
    [`shin${side}`]: `${word}Leg`,
    [`foot${side}`]: `${word}Foot`,
  });
/** Which way each limb points on our bodies when every angle is zero: see `standStraight`. */
const REST: Partial<Record<string, [number, number, number]>> = {
  arm: [0.13, -1, -0.02],
  fore: [0.06, -1, 0.1],
  hand: [0.06, -1, 0.1],
  thigh: [0.015, -1, 0.01],
  shin: [0.01, -1, -0.03],
};

function readTakes(): Record<string, Take> {
  const code = fs.readFileSync('.cache/assets/ara3d/package/dist/index.js', 'utf8');
  const start = code.indexOf('{walk:{duration:');
  let depth = 0;
  let end = start;
  for (; ; end += 1) {
    if (code[end] === '`') end = code.indexOf('`', end + 1);
    else if (code[end] === '{') depth += 1;
    else if (code[end] === '}' && (depth -= 1) === 0) break;
  }
  const json = code
    .slice(start, end + 1)
    .replaceAll('`', '"')
    .replaceAll('!0', 'true')
    .replaceAll('!1', 'false')
    .replace(/([{,])(\w+):/g, '$1"$2":')
    .replace(/(?<![\w])(-?)\.(\d)/g, '$10.$2');
  return JSON.parse(json) as Record<string, Take>;
}
const shorts = (text: string): Int16Array => {
  const bytes = Buffer.from(text, 'base64');
  return Int16Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2));
};

const kept = BONES.map((name, i) => ({ name, i })).filter(({ name }) => SOURCE[name]);

const down = (q: THREE.Quaternion): THREE.Vector3 => new THREE.Vector3(0, -1, 0).applyQuaternion(q);

/**
 * Knees and elbows only fold one way. Turns the upper bone about its own length until the lower one
 * folds straight forward or back, so the fold is a single angle. A limb that is almost straight
 * has no clear plane, and keeps the turn that was recorded.
 */
function hinge(
  world: Map<number, THREE.Quaternion>,
  upper: number,
  lower: number,
  fold: 1 | -1,
): void {
  const top = world.get(upper)!;
  const low = world.get(lower)!;
  const y = down(top).negate();
  const across = down(low).projectOnPlane(y);
  const bend = Math.asin(Math.min(1, across.length()));
  const sure = THREE.MathUtils.smoothstep(bend, 0.15, 0.6);
  const recorded = new THREE.Vector3(0, 0, 1).applyQuaternion(top);
  const z = across.normalize().multiplyScalar(-fold);
  z.lerp(recorded, 1 - sure)
    .projectOnPlane(y)
    .normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  top.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const swing = new THREE.Quaternion().setFromUnitVectors(down(top), down(low));
  low.copy(swing.multiply(top));
}

/** Angles close to a turn that stay small and move smoothly, even when a limb points forward. */
function fitAngles(turn: THREE.Quaternion, from: Float64Array): number[] {
  let best = [...from];
  const cost = (e: number[]): number => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'YXZ'));
    return (
      q.angleTo(turn) ** 2 +
      0.01 * (e[1] ** 2 + e[2] ** 2) +
      0.004 * e.reduce((sum, v, i) => sum + (v - from[i]) ** 2, 0)
    );
  };
  let least = Infinity;
  for (const start of [-2.2, -1.5, -0.8, 0, 0.8, 1.5]) {
    let at = [start, 0, 0];
    let value = cost(at);
    for (let step = 0.4; step > 0.0005;) {
      let better = false;
      for (let axis = 0; axis < 3; axis += 1)
        for (const way of [step, -step]) {
          const next = at.map((v, i) => (i === axis ? v + way : v));
          const c = cost(next);
          if (c < value) [at, value, better] = [next, c, true];
        }
      if (!better) step /= 2;
    }
    if (value < least) [best, least] = [at, value];
  }
  return best;
}

/** Angles per kept bone (three each), then the hips: sideways, up, and ahead, in leg lengths. */
function bake(take: Take, count: number): number[][] {
  const rot = shorts(take.rot);
  const hips = shorts(take.hips);
  const n = take.bones.length;
  const quaternion = (frame: number, bone: number): THREE.Quaternion => {
    const at = (frame * n + bone) * 4;
    return new THREE.Quaternion(rot[at], rot[at + 1], rot[at + 2], rot[at + 3]).normalize();
  };
  const align = new Map<number, THREE.Quaternion>();
  for (const { name, i } of kept) {
    const source = SOURCE[name]!;
    const q = new THREE.Quaternion();
    const rest = REST[name.slice(0, -1)];
    const dir = take.dir[source];
    if (rest && dir) {
      const [x, y, z] = rest;
      q.setFromUnitVectors(
        new THREE.Vector3(name.endsWith('R') ? -x : x, y, z).normalize(),
        new THREE.Vector3(...dir).normalize(),
      );
    }
    const bias = take.bias[source];
    if (bias) q.premultiply(new THREE.Quaternion(...bias));
    align.set(i, q);
  }
  const out: number[][] = [];
  const before = new Float64Array(BONES.length * 3);
  for (let f = 0; f < count; f += 1) {
    const at = (f / (take.loop ? count : count - 1)) * (take.frames - 1);
    const a = Math.min(Math.floor(at), take.frames - 2);
    const world = new Map<number, THREE.Quaternion>();
    for (const { name, i } of kept) {
      const bone = take.bones.indexOf(SOURCE[name]!);
      const q = quaternion(a, bone).slerp(quaternion(a + 1, bone), at - a);
      world.set(i, q.multiply(align.get(i)!));
    }
    for (const side of ['L', 'R'] as const) {
      hinge(world, BONE[`thigh${side}`], BONE[`shin${side}`], 1);
      hinge(world, BONE[`arm${side}`], BONE[`fore${side}`], -1);
    }
    const row: number[] = [];
    for (const { i } of kept) {
      const above = PARENT[i] >= 0 ? world.get(PARENT[i])! : new THREE.Quaternion();
      const turn = above.clone().invert().multiply(world.get(i)!);
      const angles = fitAngles(turn, before.slice(i * 3, i * 3 + 3));
      before.set(angles, i * 3);
      row.push(...angles);
    }
    for (let axis = 0; axis < 3; axis += 1) {
      const from = hips[a * 3 + axis];
      const drift = take.loop
        ? (hips[(take.frames - 1) * 3 + axis] - hips[axis]) * (at / (take.frames - 1))
        : 0;
      row.push((from + (hips[(a + 1) * 3 + axis] - from) * (at - a) - drift) / 10000);
    }
    out.push(row);
  }
  return out;
}

const takes = readTakes();
const clips: Record<string, unknown> = {};
for (const [name, { from, frames }] of Object.entries(CLIPS)) {
  const take = takes[from];
  let rows = bake(take, frames);
  if (take.travel) {
    // Strides start where the left foot lands: the thigh is furthest forward.
    const thigh = kept.findIndex((it) => it.i === BONE.thighL) * 3;
    const shin = kept.findIndex((it) => it.i === BONE.shinL) * 3;
    const ahead = rows.map((row) => Math.sin(-row[thigh]) + Math.sin(-row[thigh] - row[shin]));
    const start = ahead.indexOf(Math.max(...ahead));
    rows = rows.map((_, i) => rows[(i + start) % rows.length]);
  }
  const data = Int16Array.from(rows.flat(), (v) => Math.round(v * 5000));
  clips[name] = {
    duration: take.duration,
    frames,
    data: Buffer.from(data.buffer).toString('base64'),
  };
  if (process.argv.includes('--show')) {
    const show = ['hips', 'chest', 'head', 'armL', 'foreL', 'thighL', 'shinL', 'footL', 'thighR'];
    for (let i = 0; i < rows.length; i += Math.ceil(rows.length / 8))
      console.log(
        name,
        i,
        show
          .map((bone) => {
            const at = kept.findIndex((it) => it.name === bone) * 3;
            return `${bone} ${rows[i]
              .slice(at, at + 3)
              .map((v) => Math.round((v * 180) / Math.PI))
              .join(',')}`;
          })
          .join(' | '),
        rows[i]
          .slice(-3)
          .map((v) => v.toFixed(2))
          .join(','),
      );
  }
}
const out = 'src/game/character/motion.json';
fs.writeFileSync(out, `${JSON.stringify({ bones: kept.map((it) => it.name), clips })}\n`);
console.log(out, fs.statSync(out).size);
