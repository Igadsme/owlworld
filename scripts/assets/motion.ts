/**
 * Turns recorded human motion into poses for the game's own bones.
 *
 *   python scripts/assets/recordings.py <rocketbox folder> && npm run assets:motion
 *
 * The recordings come with the Microsoft Rocketbox avatars (MIT). Two files come out of it:
 * src/game/character/motion.json has the steps everybody needs at once, as angles, and
 * public/assets/motion.bin has everything people do on the spot, which arrives a little later.
 */
import fs from 'node:fs';
import * as THREE from 'three';
import { BONE, BONES, PARENT, type BoneName } from '../../src/game/character/rig';
import { standStraight } from '../../src/game/character/shape';

interface Take {
  seconds: number;
  bones: string[];
  turns: number[][];
  hips: number[][];
}
type Sex = 'f' | 'm';

/** Steps, as [name in the game, recording for women, recording for men]. */
const STEPS: [string, string, string][] = [
  ['walk-0', 'walk_neutral_01', 'walk_neutral_01'],
  ['walk-1', 'walk_neutral_02', 'walk_neutral_02'],
  ['walk-2', 'walk_self-assured', 'walk_neutral'],
  ['walk-3', 'walk_neutral_03', 'walk_cool_01'],
  ['stroll-0', 'walk_stroll_01', 'walk_stroll_01'],
  ['stroll-1', 'walk_slow_01', 'walk_slow_01'],
  ['run-0', 'run_neutral', 'run_neutral'],
  ['run-1', 'run_neutral_01', 'run_neutral_01'],
];
/** What people do on the spot: the kind of moment, the recording, and which seconds of it. */
const ACTS: [string, string, number?, number?][] = [
  ['idle', 'idle_neutral_01'],
  ['idle', 'idle_neutral_02'],
  ['idle', 'idle_neutral_03', 0, 16],
  ['idle', 'idle_waiting_01', 0, 20],
  ['idle', 'idle_look_around_01'],
  ['idle', 'idle_shake_leg_01'],
  ['idle', 'idle_touch_face_01'],
  ['idle', 'idle_scratch_head_01'],
  ['talk', 'gestic_talk_neutral_01', 0, 22],
  ['talk', 'gestic_talk_neutral_02', 0, 22],
  ['talk', 'gestic_talk_excited_01', 0, 20],
  ['talk', 'gestic_talk_relaxed_01', 0, 20],
  ['listen', 'gestic_listen_neutral_01', 0, 18],
  ['listen', 'gestic_listen_relaxed_01', 0, 18],
  ['listen', 'gestic_listen_accept_01'],
  ['listen', 'gestic_listen_accept_02'],
  ['phone', 'cell_phone_textmessage', 1, 20],
  ['call', 'cell_phone_talk_01', 2, 24],
  ['wave', 'wave_01'],
  ['cheer', 'cheer_03'],
  ['cheer', 'cheer_04'],
  ['clap', 'claphands_01', 0.8, 6.5],
  ['laugh', 'gestic_laugh_loud', 0, 10],
  ['shrug', 'gestic_shrug_01'],
  ['dance', 'dancing_neutral', 0.5, 20],
  ['dance', 'dancing_cool', 0.5, 20],
  ['stretch', 'idle_stretch_arms_01'],
  ['stretch', 'idle_yawn_01'],
  ['think', 'gestic_thoughtful_01'],
  ['sit', 'sit_chair_idle_neutral_01', 0, 22],
  ['sit', 'sit_chair_idle_neutral_02', 0, 20],
  ['sit', 'sit_chair_idle_look_around'],
  ['sit', 'sit_chair_idle_scratch_head'],
  ['sit', 'sit_chair_gestic_thoughtful'],
];
const RATE = 12;
const SOURCE = '.cache/recordings';
const WHO: Record<Sex, string> = { f: 'f-adult-01', m: 'm-adult-01' };

const joints = JSON.parse(fs.readFileSync('public/assets/avatars/index.json', 'utf8')) as {
  id: string;
  joints: number[];
}[];
/** The turn from standing straight, where the game's angles start, to how a body was modelled. */
function modelled(sex: Sex): { turns: Map<number, THREE.Quaternion>; joints: Float32Array } {
  const raw = Float32Array.from(joints.find(({ id }) => id === WHO[sex])!.joints);
  const { stance, joints: straight } = standStraight(raw);
  const turns = new Map(
    BONES.map((_, bone) => {
      const r = stance.subarray(bone * 12, bone * 12 + 9);
      const m = new THREE.Matrix4().set(
        r[0],
        r[1],
        r[2],
        0,
        r[3],
        r[4],
        r[5],
        0,
        r[6],
        r[7],
        r[8],
        0,
        0,
        0,
        0,
        1,
      );
      return [bone, new THREE.Quaternion().setFromRotationMatrix(m).invert()];
    }),
  );
  return { turns, joints: straight };
}
const MODELLED = { f: modelled('f'), m: modelled('m') };

const KEPT: BoneName[] = ['hips', 'spine', 'chest', 'neck', 'head'];
for (const side of ['L', 'R'] as const)
  for (const bone of ['clav', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'] as const)
    KEPT.push(`${bone}${side}`);
const CURLS: BoneName[] = ['knuckleL', 'fingerL', 'knuckleR', 'fingerR'];
const kept = KEPT.map((name) => ({ name, i: BONE[name] }));

const down = (q: THREE.Quaternion): THREE.Vector3 => new THREE.Vector3(0, -1, 0).applyQuaternion(q);

/**
 * Knees only fold one way. Turns the upper bone about its own length until the lower one
 * folds straight back, so the fold is a single angle. A limb that is almost straight
 * has no clear plane, and keeps the turn that was recorded.
 */
function hinge(world: Map<number, THREE.Quaternion>, upper: number, lower: number): void {
  const top = world.get(upper)!;
  const low = world.get(lower)!;
  const y = down(top).negate();
  const across = down(low).projectOnPlane(y);
  const bend = Math.asin(Math.min(1, across.length()));
  const sure = THREE.MathUtils.smoothstep(bend, 0.15, 0.6);
  const recorded = new THREE.Vector3(0, 0, 1).applyQuaternion(top);
  const z = across.normalize().negate();
  z.lerp(recorded, 1 - sure)
    .projectOnPlane(y)
    .normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  top.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const swing = new THREE.Quaternion().setFromUnitVectors(down(top), down(low));
  low.copy(swing.multiply(top));
}

const read = (name: string): Take =>
  JSON.parse(fs.readFileSync(`${SOURCE}/${name}.json`, 'utf8')) as Take;

interface Moment {
  /** The turn of each kept bone against the one above it. */
  local: Map<number, THREE.Quaternion>;
  curls: number[];
  hips: THREE.Vector3;
}

/** The body at one moment of a recording. */
function momentOf(take: Take, sex: Sex, second: number): Moment {
  const { turns, joints: at } = MODELLED[sex];
  const last = take.turns.length - 1;
  const place = Math.min(Math.max(second / take.seconds, 0), 1) * last;
  const a = Math.min(Math.floor(place), last - 1);
  const world = new Map<number, THREE.Quaternion>();
  take.bones.forEach((name, n) => {
    const bone = BONE[name as BoneName];
    const [from, to] = [take.turns[a], take.turns[a + 1]].map((row) =>
      new THREE.Quaternion().fromArray(row, n * 4).normalize(),
    );
    world.set(bone, from.slerp(to, place - a).multiply(turns.get(bone)!));
  });
  for (const side of ['L', 'R'] as const) hinge(world, BONE[`thigh${side}`], BONE[`shin${side}`]);
  const local = new Map<number, THREE.Quaternion>();
  for (const [bone, q] of world) {
    const above = PARENT[bone] >= 0 ? world.get(PARENT[bone])!.clone() : new THREE.Quaternion();
    local.set(bone, above.invert().multiply(q).normalize());
  }
  const hips = new THREE.Vector3()
    .fromArray(take.hips[a])
    .lerp(new THREE.Vector3().fromArray(take.hips[a + 1]), place - a);
  const curls = CURLS.map(
    (name) => new THREE.Euler().setFromQuaternion(local.get(BONE[name])!, 'ZYX').z,
  );
  return { local, curls, hips: hips.divideScalar(at[1]) };
}

/** Angles that move smoothly from one moment to the next. */
function anglesOf(turn: THREE.Quaternion, before: number[] | null): number[] {
  const e = new THREE.Euler().setFromQuaternion(turn, 'YXZ');
  const choices = [
    [e.x, e.y, e.z],
    [Math.PI - e.x, e.y + Math.PI, e.z + Math.PI],
  ].map((angles) =>
    angles.map((v, i) => v - Math.round((v - (before?.[i] ?? 0)) / (2 * Math.PI)) * 2 * Math.PI),
  );
  const cost = (angles: number[]): number =>
    angles.reduce((sum, v, i) => sum + Math.abs(v - (before?.[i] ?? 0)) + Math.abs(v) * 0.01, 0);
  return cost(choices[0]) <= cost(choices[1]) ? choices[0] : choices[1];
}

/** Angles per kept bone (three each), then the hips: sideways, up, and ahead, in standing heights. */
function angles(
  take: Take,
  sex: Sex,
  count: number,
  loops: boolean,
  [start, end] = [0, take.seconds],
): number[][] {
  const before = new Map<number, number[]>();
  const from = momentOf(take, sex, 0).hips;
  const travel = momentOf(take, sex, take.seconds).hips.sub(from);
  return Array.from({ length: count }, (_, f) => {
    const share = f / (loops ? count : count - 1);
    const moment = momentOf(take, sex, start + share * (end - start));
    if (loops) moment.hips.addScaledVector(travel, -share);
    const row: number[] = [];
    for (const { i } of kept) {
      before.set(i, anglesOf(moment.local.get(i)!, before.get(i) ?? null));
      row.push(...before.get(i)!);
    }
    return [...row, ...moment.hips.toArray()];
  });
}

const clips: Record<string, unknown> = {};
const base64 = (rows: number[][]): string =>
  Buffer.from(Int16Array.from(rows.flat(), (v) => Math.round(v * 5000)).buffer).toString('base64');
for (const [column, sex] of [
  [1, 'f'],
  [2, 'm'],
] as const) {
  for (const step of STEPS) {
    const take = read(`${sex}_${step[column]}`);
    const rows = angles(take, sex, 32, true);
    // Strides start where the left foot lands: the thigh is furthest forward.
    const thigh = kept.findIndex((it) => it.i === BONE.thighL) * 3;
    const shin = kept.findIndex((it) => it.i === BONE.shinL) * 3;
    const ahead = rows.map((row) => Math.sin(-row[thigh]) + Math.sin(-row[thigh] - row[shin]));
    const start = ahead.indexOf(Math.max(...ahead));
    const [side, , along] = [0, 1, 2].map(
      (axis) => rows.reduce((sum, row) => sum + row.at(axis - 3)!, 0) / rows.length,
    );
    const turned = rows.map((_, i) => {
      const row = [...rows[(i + start) % rows.length]];
      row[row.length - 3] -= side;
      row[row.length - 1] -= along;
      return row;
    });
    clips[`${sex}-${step[0]}`] = { duration: take.seconds, frames: 32, data: base64(turned) };
  }
  const down = read(`${sex}_sit_down_chair_01`);
  // People wait a little before they sit down, and settle in for longer than anybody watches.
  const heights = down.hips.map((at) => at[1]);
  const [high, low] = [heights[0], heights.at(-1)!];
  const second = (frame: number): number => (frame / (heights.length - 1)) * down.seconds;
  const from = Math.max(0, second(heights.findIndex((y) => y < high - 0.03)) - 0.45);
  const to = second(heights.findIndex((y) => y < low + 0.015)) + 0.35;
  clips[`${sex}-sit-down`] = {
    duration: Number((to - from).toFixed(3)),
    frames: 40,
    data: base64(angles(down, sex, 40, false, [from, to])),
  };
  console.log(sex, 'sits down', from, to, low / high);
}
const steps = 'src/game/character/motion.json';
fs.writeFileSync(steps, `${JSON.stringify({ bones: KEPT, clips })}\n`);
console.log(steps, fs.statSync(steps).size);

const cards: { act: string; sex: Sex; frames: number; seconds: number; at: number }[] = [];
const data: number[] = [];
for (const sex of ['f', 'm'] as const)
  for (const [act, name, from = 0, to = Infinity] of ACTS) {
    const take = read(`${sex}_${name}`);
    const end = Math.min(to, take.seconds);
    const frames = Math.round((end - from) * RATE) + 1;
    cards.push({ act, sex, frames, seconds: Number((end - from).toFixed(3)), at: data.length });
    for (let f = 0; f < frames; f += 1) {
      const moment = momentOf(take, sex, from + ((end - from) * f) / (frames - 1));
      for (const { i } of kept) {
        const q = moment.local.get(i)!;
        const sign = q.w < 0 ? -1 : 1;
        data.push(...[q.x, q.y, q.z].map((v) => Math.round(v * sign * 32767)));
      }
      const { hips, curls } = moment;
      data.push(...[hips.x, hips.y - 1, hips.z, ...curls].map((v) => Math.round(v * 10000)));
    }
  }
const header = Buffer.from(JSON.stringify({ bones: KEPT, curls: CURLS, clips: cards }).padEnd(1));
const length = Math.ceil(header.length / 4) * 4;
const file = Buffer.alloc(4 + length + data.length * 2, ' ');
file.writeUInt32LE(length, 0);
header.copy(file, 4);
Buffer.from(Int16Array.from(data).buffer).copy(file, 4 + length);
fs.writeFileSync('public/assets/motion.bin', file);
console.log('public/assets/motion.bin', file.length, cards.length);
