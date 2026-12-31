import { clamp, TAU } from '../../../shared/core/math';
import type { AnimationName } from '../../../shared/protocol/binary';
import * as THREE from 'three';
import { calm, writeFace, type Expression, type Mouth } from './face';
import { repertoire, writeTurn, type Act, type ActKind } from './acts';
import { addRecording, lengthOf, type Recording, type Sex } from './motion';
import { BONE, BONES, type BoneName, type SidedBone } from './rig';

/** Networked animations plus local-only ones for landings, NPC routines, and the preview. */
export type ClipName =
  | AnimationName
  | 'landing'
  | 'sit-work'
  | 'sit-talk'
  | 'talk'
  | 'stretch'
  | 'browse'
  | 'jacks'
  | 'perform'
  | 'phone'
  | 'sit-phone'
  | 'call'
  | 'sip'
  | 'sit-sip'
  | 'sit-read'
  | 'sit-write'
  | 'sleep';

/**
 * Euler angles for every bone, then hip offsets x, y, z, then how high the lower foot is off the
 * ground, how firmly the feet belong on the ground (0 lets them hang, 1 plants them), and how much
 * of the weight is on a seat. The last number says how far a recorded height of the hips is to be
 * trusted over one worked out from the legs.
 */
export const POSE_SIZE = BONES.length * 3 + 9;
export type Pose = Float32Array;
export const createPose = (): Pose => new Float32Array(POSE_SIZE);
export const HIP = BONES.length * 3;
export const AIR = HIP + 3;
export const PLANTED = HIP + 4;
export const SEATED = HIP + 5;
/** How firmly the feet are on bicycle pedals, and how far round the cranks are, in turns. */
export const PEDALS = HIP + 6;
export const CRANK = HIP + 7;
export const TRUST = HIP + 8;

const { sin, cos, abs, max } = Math;

/** Small authoring vocabulary: rotate a bone, move the hips, leave the ground. */
class PoseWriter {
  constructor(readonly out: Pose) {
    out.fill(0);
    out[PLANTED] = 1;
    // Nobody holds their hands flat: fingers rest half curled.
    this.both('knuckle', 0, 0, -0.38).both('finger', 0, 0, -0.55).both('thumb', 0.1, 0, -0.12);
  }
  turn(bone: BoneName, x: number, y = 0, z = 0): this {
    const i = BONE[bone] * 3;
    this.out[i] += x;
    this.out[i + 1] += y;
    this.out[i + 2] += z;
    return this;
  }
  hips(y: number, z = 0, x = 0): this {
    this.out[HIP] += x;
    this.out[HIP + 1] += y;
    this.out[HIP + 2] += z;
    return this;
  }
  /** Lets the feet leave the ground by this much, or hang freely with `planted` at 0. */
  air(height: number, planted = 1): this {
    this.out[AIR] = height;
    this.out[PLANTED] = planted;
    return this;
  }
  /** Same joint on both sides, mirrored. */
  both(joint: SidedBone, x: number, y = 0, z = 0): this {
    this.turn(`${joint}L`, x, y, z);
    return this.turn(`${joint}R`, x, -y, -z);
  }
}

function breathe(p: PoseWriter, t: number, amount = 1): void {
  const b = sin(t * 1.7) * amount;
  p.turn('chest', 0.018 * b)
    .turn('head', -0.012 * b, sin(t * 0.41) * 0.1 * amount)
    .both('arm', 0, 0, 0.04 + 0.012 * b);
}

/** A smooth loop through evenly spaced samples, in degrees, returned in radians. */
function loop(samples: readonly number[]): (phase: number) => number {
  const n = samples.length;
  return (phase) => {
    const t = (phase - Math.floor(phase)) * n;
    const i = Math.floor(t);
    const f = t - i;
    const a = samples[(i + n - 1) % n];
    const b = samples[i % n];
    const c = samples[(i + 1) % n];
    const d = samples[(i + 2) % n];
    const v = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    return (v * Math.PI) / 180;
  };
}

/** Toes were not recorded: these are the usual figures from gait studies, every 10% of a stride. */
const TOES = {
  walk: loop([0, 0, 0, 0, 6, 26, 24, 0, 0, 0]),
  run: loop([0, 0, 4, 18, 26, 0, 0, 0, 0, 0]),
} as const;

/** How somebody gets along. */
export interface Gait {
  /** Length of a step: 1 is a long one. */
  reach: number;
  /** 0 walks, 1 runs, and between the two is a jog. */
  jog: number;
  /** 0 walks briskly, 1 strolls. */
  stroll: number;
  /** Whose steps, out of those that were recorded. */
  sex: Sex;
  walk: 0 | 1 | 2 | 3;
  slow: 0 | 1;
  run: 0 | 1;
}
const STROLL: Gait = { reach: 1, jog: 0, stroll: 0, sex: 'm', walk: 0, slow: 0, run: 0 };

/** Nobody walks at the speed of a run: a fast walk turns into a jog on the way. */
export function jogging(speed: number, run: boolean): number {
  const t = clamp((speed - (run ? 1.6 : 2.4)) / (run ? 2 : 2.2), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Steps get longer with speed, up to a point; past that they get quicker. */
export function strideReach(speed: number, run: boolean): number {
  return run ? clamp(0.55 + speed * 0.085, 0.6, 1.15) : clamp(0.45 + speed * 0.29, 0.5, 1.22);
}

/** Reach of the steps that were recorded. */
const RECORDED = { walk: 0.88, stroll: 0.72, run: 0.82 } as const;

/** `cycle` is measured in strides, so feet stay planted at any speed. */
function stride(p: PoseWriter, cycle: number, gait: Gait): void {
  const { reach, jog, stroll, sex } = gait;
  const { out } = p;
  const walk = 1 - jog;
  const size = (name: keyof typeof RECORDED): number => clamp(reach / RECORDED[name], 0.55, 1.2);
  let sway = 0;
  const add = (name: Recording, share: number, scale: number): void => {
    if (share > 0) sway += addRecording(out, name, cycle, share, scale)[0] * share;
  };
  add(`${sex}-stroll-${gait.slow}`, walk * stroll, size('stroll'));
  add(`${sex}-walk-${gait.walk}`, walk * (1 - stroll), size('walk'));
  add(`${sex}-run-${gait.run}`, jog, size('run'));
  for (const [side, phase] of [
    ['L', 0],
    ['R', 0.5],
  ] as const) {
    const at = cycle + phase;
    p.turn(`toe${side}`, -(TOES.walk(at) * walk + TOES.run(at) * jog) * reach);
  }
  p.hips(0, 0, sway * 0.9)
    .both('knuckle', 0, 0, -0.35 * jog)
    .both('finger', 0, 0, -0.35 * jog);
  // Between push-off and landing a runner touches nothing.
  if (jog > 0) p.air(max(0, cos(TAU * (cycle * 2 - 0.88)) - 0.2) * 0.06 * reach * jog);
}

/** Pedals of the campus bicycle, relative to its rider. Metres. */
export const BIKE = {
  bracket: 0.29,
  crank: 0.165,
  base: 0.48,
  ahead: 0.24,
  metresPerTurn: 5.2,
} as const;

/** Sitting on something 45 cm high. Hip height comes from the seat, not from the legs. */
export const SEAT_HIPS = 0.565;
/** Reading a phone held in the right hand, with the thumb at work. */
function scroll(p: PoseWriter, t: number): void {
  const flick = max(0, sin(t * 2.6)) ** 6;
  p.turn('head', 0.3 + sin(t * 0.4) * 0.03)
    .turn('armR', -0.62, 0, -0.04)
    .turn('foreR', -1.35, 0.5, 0.05)
    .turn('handR', -0.2, 0.55, 0)
    .turn('thumbR', 0, 0, flick * 0.35);
}

/** 0 with the cup at chest height, 1 with it at the lips. */
export function drinking(t: number): number {
  const up = clamp(sin(t * 0.8) * 4 - 2.6, 0, 1);
  return up * up * (3 - 2 * up);
}

/** A warm cup at chest height, and now and then a drink from it. */
function sip(p: PoseWriter, t: number): void {
  const k = drinking(t);
  p.turn('armR', -0.42 - 0.42 * k, 0, 0.06)
    .turn('foreR', -1.32 - 0.72 * k, 0, 0.22)
    .turn('handR', 0.12 - 0.3 * k)
    .turn('knuckleR', 0, 0, -0.35)
    .turn('fingerR', 0, 0, -0.35)
    .turn('head', -0.1 * k);
}

function seated(p: PoseWriter): void {
  p.out[SEATED] = 1;
  p.air(0, 0)
    .hips(0, -0.02)
    .both('thigh', -1.52, 0.06, 0.05)
    .both('shin', 1.5)
    .turn('spine', -0.04)
    .turn('chest', 0.06)
    .both('foot', 0.02);
}

/** When palms and fists meet, in seconds after the gesture starts. */
export const HIT = { palm: 0.55, fist: 0.6 } as const;

/** Rises from 0 to 1 by `up`, stays until `down`, and is gone after `fade` more seconds. */
export function ramp(t: number, up: number, down: number, fade: number): number {
  const k = Math.min(clamp(t / up, 0, 1), clamp(1 - (t - down) / fade, 0, 1));
  return k * k * (3 - 2 * k);
}

type Author = (p: PoseWriter, t: number, cycle: number, gait: Gait) => void;

const CLIPS: Record<ClipName, Author> = {
  idle: (p, t) => {
    breathe(p, t);
    const shift = sin(t * 0.55);
    p.hips(-0.006, 0, shift * 0.012)
      .turn('hips', 0, 0, shift * 0.018)
      .turn('spine', 0, 0, -shift * 0.02)
      .both('fore', -0.14)
      .both('thigh', 0, 0, 0.025)
      .turn('thighL', -0.03)
      .turn('shinL', 0.06);
  },
  walking: (p, _t, cycle, gait) => stride(p, cycle, gait),
  running: (p, _t, cycle, gait) => stride(p, cycle, gait),
  jumping: (p, t) => {
    const k = clamp(t * 5, 0, 1);
    p.air(0, 0)
      .hips(0.02)
      .turn('spine', -0.05)
      .turn('thighL', -0.95 * k)
      .turn('shinL', 1.15 * k)
      .turn('thighR', 0.12)
      .turn('shinR', 0.55 * k)
      .both('foot', 0.4 * k)
      .turn('armL', 0.35, 0, 0.6 * k)
      .turn('armR', -1.5 * k, 0, -0.35 * k)
      .both('fore', -0.7);
  },
  falling: (p, t) => {
    const flutter = sin(t * 14) * 0.06;
    p.air(0, 0)
      .both('thigh', -0.45, 0, 0.1)
      .both('shin', 0.75)
      .both('foot', 0.35)
      .both('arm', -0.3, 0, 1.25 + flutter)
      .both('fore', -0.45)
      .turn('chest', 0.12)
      .turn('head', 0.18);
  },
  landing: (p, t) => {
    const k = sin(clamp(t / 0.28, 0, 1) * Math.PI);
    p.hips(-0.17 * k)
      .both('thigh', -0.85 * k, 0, 0.08 * k)
      .both('shin', 1.35 * k)
      .both('foot', -0.42 * k)
      .turn('spine', 0.26 * k)
      .both('arm', 0.3 * k, 0, 0.1 + 0.42 * k)
      .both('fore', -0.4 * k);
  },
  sitting: (p, t) => {
    seated(p);
    breathe(p, t, 0.8);
    p.both('arm', -0.42, 0, 0.02).both('fore', -0.62, 0, -0.12);
  },
  driving: (p, t) => {
    seated(p);
    breathe(p, t, 0.4);
    p.turn('spine', -0.1)
      .both('thigh', 0.18, 0, 0.04)
      .both('shin', -0.42)
      .both('foot', -0.28)
      .both('arm', -0.92, 0, 0.1)
      .both('fore', -0.72, 0, -0.16)
      .both('knuckle', 0, 0, -0.7)
      .both('finger', 0, 0, -0.6);
  },
  cycling: (p, _t, cycle) => {
    p.out[SEATED] = 1;
    p.out[PEDALS] = 1;
    p.out[CRANK] = cycle;
    p.air(0, 0)
      .turn('hips', 0.36)
      .turn('spine', 0.18)
      .turn('chest', 0.1)
      .turn('head', -0.5)
      .both('thigh', -1.3)
      .both('shin', 1.3)
      .both('arm', -1.28, 0, 0.1)
      .both('fore', -0.36, 0, -0.04)
      .both('knuckle', 0, 0, -0.8)
      .both('finger', 0, 0, -0.7);
  },
  scooting: (p, t) => {
    const sway = sin(t * 1.3) * 0.02;
    p.hips(-0.03, 0.02)
      .turn('hips', 0.03, 0.3, sway)
      .turn('chest', 0.02, -0.16)
      .turn('head', 0, -0.14)
      .turn('thighL', -0.36, 0, 0.02)
      .turn('shinL', 0.4)
      .turn('footL', -0.06)
      .turn('thighR', 0.2, 0, -0.02)
      .turn('shinR', 0.24)
      .turn('footR', -0.3)
      .both('arm', -0.72, 0, 0.16)
      .both('fore', -0.82, 0, -0.14)
      .both('knuckle', 0, 0, -0.8)
      .both('finger', 0, 0, -0.7);
  },
  'sit-work': (p, t) => {
    seated(p);
    breathe(p, t, 0.5);
    p.turn('chest', 0.16)
      .turn('head', 0.24, sin(t * 0.3) * 0.12)
      .both('arm', -0.72, 0, 0.05)
      .both('fore', -0.92, 0, -0.18)
      .turn('handL', sin(t * 9) * 0.12)
      .turn('handR', sin(t * 10 + 1) * 0.12);
  },
  'sit-talk': (p, t) => {
    seated(p);
    breathe(p, t);
    p.both('arm', -0.42)
      .both('fore', -0.6)
      .turn('armR', -0.35 - sin(t * 2.3) * 0.2, 0, -0.16)
      .turn('foreR', -0.5 + sin(t * 3.1) * 0.35)
      .turn('head', sin(t * 1.9) * 0.07, sin(t * 0.8) * 0.3);
  },
  'sit-eat': (p, t) => {
    seated(p);
    breathe(p, t, 0.6);
    const k = 0.5 + 0.5 * sin(t * 4.2);
    p.turn('armR', -0.42 - 0.34 * k, 0, 0.12)
      .turn('foreR', -1.5 - 0.52 * k, 0, 0.3)
      .turn('armL', -0.42)
      .turn('foreL', -0.7, 0, -0.12)
      .turn('head', 0.06 + 0.12 * k);
  },
  'sit-wave': (p, t) => {
    seated(p);
    breathe(p, t, 0.8);
    const up = clamp(t * 5, 0, 1);
    p.turn('armR', -0.35 * up, 0, -1.75 * up)
      .turn('foreR', -0.35, 0, (-1.0 + sin(t * 9) * 0.34) * up)
      .both('knuckle', 0, 0, 0.3)
      .both('finger', 0, 0, 0.4)
      .turn('handR', 0, 0, sin(t * 10 - 0.6) * 0.3 * up)
      .turn('armL', -0.42)
      .turn('foreL', -0.62, 0, -0.12);
  },
  talk: (p, t) => {
    CLIPS.idle(p, t, 0, STROLL);
    p.turn('armR', -0.45 + sin(t * 2.1) * 0.16, 0, -0.1)
      .turn('foreR', -0.95 + sin(t * 2.9) * 0.3)
      .turn('foreL', -0.35 + sin(t * 1.7) * 0.2)
      .turn('head', sin(t * 2.2) * 0.06, sin(t * 0.7) * 0.18);
  },
  phone: (p, t) => {
    CLIPS.idle(p, t, 0, STROLL);
    scroll(p, t);
  },
  'sit-phone': (p, t) => {
    seated(p);
    breathe(p, t, 0.6);
    scroll(p, t);
  },
  call: (p, t) => {
    CLIPS.idle(p, t, 0, STROLL);
    p.turn('armR', -0.55, 0, 0.1)
      .turn('foreR', -2.15, 0.25, 0.1)
      .turn('handR', 0.1, 0.3)
      .turn('head', 0.05 + sin(t * 1.3) * 0.03, sin(t * 0.5) * 0.2, -0.1)
      .turn('foreL', -0.9 + sin(t * 1.9) * 0.22, 0, -0.2)
      .turn('armL', -0.12 + sin(t * 0.9) * 0.08);
  },
  sip: (p, t) => {
    CLIPS.idle(p, t, 0, STROLL);
    sip(p, t);
  },
  'sit-sip': (p, t) => {
    seated(p);
    breathe(p, t, 0.7);
    p.turn('armL', -0.42).turn('foreL', -0.62, 0, -0.12);
    sip(p, t);
  },
  'sit-read': (p, t) => {
    seated(p);
    breathe(p, t, 0.6);
    // Eyes travel along the lines, and every so often a page is turned.
    const page = max(0, sin(t * 0.42)) ** 24;
    p.turn('head', 0.34, sin(t * 1.9) * 0.05)
      .both('arm', -0.5, 0, -0.02)
      .both('fore', -1.2, 0, -0.3)
      .both('hand', -0.2, 0.3)
      .turn('foreR', -0.12 * page, 0, 0.42 * page)
      .turn('handR', 0, 0.5 * page);
  },
  'sit-write': (p, t) => {
    seated(p);
    breathe(p, t, 0.5);
    // Writes a line, then looks up to think.
    const busy = clamp(sin(t * 0.55) * 3 + 1.6, 0, 1);
    p.turn('chest', 0.18 * busy)
      .turn('head', 0.32 * busy - 0.05, 0.08 - (1 - busy) * 0.3)
      .turn('armL', -0.72, 0, 0.08)
      .turn('foreL', -0.92, 0, -0.35)
      .turn('armR', -0.74, 0, 0.02)
      .turn('foreR', -0.9 + sin(t * 11) * 0.014 * busy, 0, 0.24 - ((t * 0.12) % 0.2) * busy)
      .turn('handR', 0.1 + sin(t * 13) * 0.07 * busy, sin(t * 10) * 0.05 * busy)
      .turn('knuckleR', 0, 0, -0.6)
      .turn('fingerR', 0, 0, -0.5);
  },
  wave: (p, t) => {
    breathe(p, t);
    const up = clamp(t * 5, 0, 1);
    p.turn('armR', -0.35 * up, 0, -1.75 * up)
      .turn('foreR', -0.35, 0, (-1.0 + sin(t * 9) * 0.34) * up)
      .both('knuckle', 0, 0, 0.3)
      .both('finger', 0, 0, 0.4)
      .turn('handR', 0, 0, sin(t * 10 - 0.6) * 0.3 * up)
      .turn('head', 0, 0, -0.08 * up)
      .turn('spine', 0, 0, 0.06 * up);
  },
  dance: (p, t) => {
    const beat = t * TAU;
    const s = sin(beat);
    const bounce = abs(sin(beat));
    p.hips(-0.09 + bounce * 0.075, 0, s * 0.055)
      .turn('hips', 0, s * 0.2, s * 0.09)
      .turn('chest', 0.05, -s * 0.28, -s * 0.13)
      .turn('head', bounce * 0.1, s * 0.12, s * 0.08)
      .turn('thighL', -0.32 - s * 0.2, 0.2, 0.09)
      .turn('thighR', -0.32 + s * 0.2, -0.2, -0.09)
      .turn('shinL', 0.55 + s * 0.24)
      .turn('shinR', 0.55 - s * 0.24)
      .turn('footL', -0.22)
      .turn('footR', -0.22)
      .turn('armL', -0.65 - s * 0.75, 0, 0.45)
      .turn('armR', -0.65 + s * 0.75, 0, -0.45)
      .both('fore', -1.35 + sin(beat * 2) * 0.2);
  },
  cheer: (p, t) => {
    const hop = abs(sin(t * 7.5));
    p.air(hop * 0.11)
      .both('thigh', -0.25 * (1 - hop), 0, 0.06)
      .both('shin', 0.5 * (1 - hop))
      .both('arm', -0.2, 0, 2.7 + sin(t * 15) * 0.13)
      .both('fore', -0.12)
      .turn('chest', -0.1)
      .turn('head', -0.18);
  },
  clap: (p, t) => {
    breathe(p, t);
    const k = abs(sin(t * 10));
    p.both('arm', -0.82, 0, 0.16 * k - 0.05)
      .both('fore', -1.02, 0, -0.52 + 0.36 * k)
      .turn('head', 0.06, sin(t * 1.4) * 0.12);
  },
  laugh: (p, t) => {
    breathe(p, t);
    const shake = sin(t * 19) * (0.5 + 0.5 * sin(t * 2.2));
    p.turn('spine', 0.1 + shake * 0.02)
      .turn('chest', 0.1 + shake * 0.03)
      .turn('head', -0.12 + shake * 0.03)
      .both('arm', -0.25, 0, 0.12)
      .both('fore', -1.1, 0, -0.35);
  },
  point: (p, t) => {
    breathe(p, t);
    const k = clamp(t * 6, 0, 1);
    p.turn('armR', -1.5 * k, 0, -0.05)
      .turn('foreR', -0.06)
      .turn('chest', 0, 0.22 * k)
      .turn('head', 0, -0.14 * k)
      .turn('armL', 0.1, 0, 0.18)
      .turn('foreL', -0.9 * k, 0, -0.4 * k);
  },
  shrug: (p, t) => {
    const k = sin(clamp(t / 1.7, 0, 1) * Math.PI);
    p.both('arm', -0.22 * k, 0, 0.1 + 0.42 * k)
      .both('fore', -1.25 * k, 0, 0.62 * k)
      .turn('chest', -0.04 * k)
      .turn('head', 0.05, 0, 0.2 * k)
      .hips(0.01 * k);
  },
  eat: (p, t) => {
    breathe(p, t);
    const k = 0.5 + 0.5 * sin(t * 4.2);
    p.turn('armR', -0.42 - 0.34 * k, 0, 0.12)
      .turn('foreR', -1.5 - 0.52 * k, 0, 0.3)
      .turn('head', 0.13 * k)
      .turn('foreL', -0.5);
  },
  stretch: (p, t) => {
    const k = 0.5 + 0.5 * sin(t * 0.7);
    const side = sin(t * 0.35);
    p.both('arm', -0.1, 0, 1.3 + 1.6 * k)
      .both('fore', -0.1)
      .turn('spine', 0, 0, side * 0.26 * k)
      .turn('chest', -0.1 * k, 0, side * 0.12)
      .both('thigh', 0, 0, 0.14);
  },
  browse: (p, t) => {
    breathe(p, t);
    p.turn('head', 0.2 + sin(t * 0.6) * 0.12, sin(t * 0.45) * 0.35)
      .turn('armR', -0.95 - sin(t * 0.8) * 0.18)
      .turn('foreR', -0.75)
      .turn('foreL', -0.3);
  },
  jacks: (p, t) => {
    const k = 0.5 - 0.5 * cos(t * 6.4);
    p.air(abs(sin(t * 6.4)) * 0.08)
      .both('arm', -0.05, 0, 0.12 + 2.5 * k)
      .both('thigh', 0, 0, 0.32 * k)
      .both('shin', 0.12);
  },
  perform: (p, t) => {
    const beat = t * TAU * 0.95;
    p.hips(-0.03 + abs(sin(beat)) * 0.02)
      .turn('hips', 0, sin(beat / 2) * 0.12)
      .turn('chest', 0.04, sin(beat / 2) * -0.1)
      .turn('head', abs(sin(beat)) * 0.16)
      .turn('armL', -0.72, 0, 0.55)
      .turn('foreL', -1.35, 0, -0.1)
      .turn('armR', -0.35 + sin(beat * 2) * 0.12, 0, -0.18)
      .turn('foreR', -1.15 + sin(beat * 2) * 0.24, 0, 0.55)
      .both('thigh', -0.08, 0, 0.08)
      .both('shin', 0.16);
  },
  handshake: (p, t) => {
    breathe(p, t);
    const k = ramp(t, 0.35, 2.05, 0.35);
    p.turn('armR', -0.5 * k, 0, 0.12 * k)
      .turn('foreR', -0.7 * k)
      .turn('handR', 0, 0.2 * k)
      .turn('chest', 0.05 * k, 0.12 * k)
      .turn('spine', 0.05 * k)
      .turn('head', 0.05 * k + sin(clamp(t - 0.8, 0, 0.9) * 7) * 0.04, -0.06 * k);
  },
  'high-five': (p, t) => {
    breathe(p, t);
    const k = ramp(t, 0.35, 0.95, 0.4);
    const back = sin(clamp(t / HIT.palm, 0, 1) * Math.PI);
    p.turn('armR', -1.9 * k, 0, -0.1 * k)
      .turn('foreR', -0.7 * k - back * 0.4)
      .turn('chest', 0, -0.2 * back + 0.22 * k)
      .turn('spine', 0.04 * k)
      .turn('head', -0.08 * k)
      .both('knuckle', 0, 0, 0.32 * k)
      .both('finger', 0, 0, 0.45 * k);
  },
  'fist-bump': (p, t) => {
    breathe(p, t);
    const k = ramp(t, 0.4, 1.0, 0.4);
    p.turn('armR', -0.9 * k, 0, 0.05 * k)
      .turn('foreR', -0.75 * k)
      .turn('chest', 0.03 * k, 0.16 * k)
      .turn('knuckleR', 0, 0, 1.3 * k)
      .turn('fingerR', 0, 0, 1.7 * k)
      .turn('thumbR', 0, 0, 0.4 * k);
  },
  hug: (p, t) => {
    breathe(p, t);
    const k = ramp(t, 0.5, 2.1, 0.5);
    p.turn('hips', 0.07 * k)
      .turn('chest', 0.09 * k)
      .turn('head', 0.02, 0.22 * k, 0.22 * k)
      .both('thigh', -0.07 * k)
      .both('arm', -1.05 * k, 0, 0.12 * k)
      .both('fore', -0.75 * k, 0, -0.5 * k);
  },
  sleep: (p, t) => {
    seated(p);
    const b = sin(t * 1.1);
    p.turn('spine', 0.12)
      .turn('chest', 0.12 + b * 0.02)
      .turn('head', 0.52 + b * 0.03, 0, 0.12)
      .both('arm', -0.3)
      .both('fore', -0.75, 0, -0.3);
  },
};

export function writePose(
  out: Pose,
  clip: ClipName,
  time: number,
  cycle: number,
  gait: Partial<Gait> = {},
): Pose {
  const jog = clip === 'running' ? 1 : 0;
  CLIPS[clip](new PoseWriter(out), time, cycle, { ...STROLL, jog, ...gait });
  shoulders(out);
  return out;
}

/** Past about a right angle the shoulder blade has to help an arm up. */
function shoulders(out: Pose): void {
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const arm = BONE[`arm${side}`] * 3 + 2;
    const lifted = max(0, out[arm] * sign - 0.7) * 0.34;
    out[arm] -= sign * lifted;
    out[BONE[`clav${side}`] * 3 + 2] += sign * lifted * 0.8;
  }
}

const BLEND: Partial<Record<ClipName, number>> = {
  landing: 0.06,
  jumping: 0.09,
  falling: 0.22,
  sitting: 0.28,
};

/** Lengths a pose needs to know to put feet on the ground. Metres. */
export interface Build {
  /** Height of the hip bone and of the leg joints when standing straight. */
  hips: number;
  thigh: number;
  shin: number;
  /** Ankle joint above the sole. */
  ankle: number;
  /** From hip bone down to the hip joints. */
  drop: number;
  heel: number;
  ball: number;
}

export function measure(joints: ArrayLike<number>): Build {
  const y = (bone: BoneName): number => joints[BONE[bone] * 3 + 1];
  const z = (bone: BoneName): number => joints[BONE[bone] * 3 + 2];
  const span = (a: BoneName, b: BoneName): number => Math.hypot(y(a) - y(b), z(a) - z(b));
  return {
    hips: y('hips'),
    thigh: span('thighL', 'shinL'),
    shin: span('shinL', 'footL'),
    ankle: y('footL'),
    drop: y('hips') - y('thighL'),
    heel: -0.55 * (z('toeL') - z('footL')),
    ball: z('toeL') - z('footL'),
  };
}

interface Leg {
  /** Ankle relative to the hip joint, and the pitch of the foot. Positive pitch is toes down. */
  y: number;
  z: number;
  pitch: number;
}

/** Where one ankle ends up, treating the leg as moving in its own fore-and-aft plane. */
function legAt(pose: Pose, build: Build, side: 'L' | 'R'): Leg {
  const tilt = pose[BONE.hips * 3];
  const thigh = tilt + pose[BONE[`thigh${side}`] * 3];
  const shin = thigh + pose[BONE[`shin${side}`] * 3];
  return {
    y: -build.thigh * cos(thigh) - build.shin * cos(shin),
    z: -build.thigh * sin(thigh) - build.shin * sin(shin),
    pitch: shin + pose[BONE[`foot${side}`] * 3],
  };
}

/** Lowest point of the sole relative to the hip joint. */
function soleAt(leg: Leg, build: Build): number {
  const down = build.ankle * cos(leg.pitch);
  const heel = -down - build.heel * sin(leg.pitch);
  const ball = -down - build.ball * sin(leg.pitch);
  return leg.y + Math.min(heel, ball);
}

/** The part of a stride in which a foot carries weight, flat on the ground. */
const STANCE = { walk: [0.1, 0.44], run: [0.06, 0.3] } as const;
const stance = (jog: number): [from: number, to: number] => [
  STANCE.walk[0] + (STANCE.run[0] - STANCE.walk[0]) * jog,
  STANCE.walk[1] + (STANCE.run[1] - STANCE.walk[1]) * jog,
];

interface Stride {
  /** How far the body travels during one full stride, so that feet do not slide. */
  length: number;
  /** Where the ankle is, relative to the hip, halfway through carrying the weight. */
  middle: number;
}
const measuring = createPose();
function measureStride(build: Build, gait: Gait): Stride {
  const [from, to] = stance(gait.jog);
  const start = legAt(writePose(measuring, 'walking', 0, from, gait), build, 'L').z;
  const end = legAt(writePose(measuring, 'walking', 0, to, gait), build, 'L').z;
  return { length: Math.max(0.4, (start - end) / (to - from)), middle: (start + end) / 2 };
}

/** Bends one leg so that its ankle rises by `lift` and moves forward by `along`. */
function liftFoot(pose: Pose, build: Build, side: 'L' | 'R', lift: number, along = 0): void {
  const leg = legAt(pose, build, side);
  const y = leg.y + lift;
  leg.z += along;
  const most = (build.thigh + build.shin) * 0.9995;
  const least = Math.abs(build.thigh - build.shin) + 0.05;
  const reach = clamp(Math.hypot(y, leg.z), least, most);
  const bend = Math.acos(
    clamp(
      (reach * reach - build.thigh ** 2 - build.shin ** 2) / (2 * build.thigh * build.shin),
      -1,
      1,
    ),
  );
  const line = Math.atan2(-leg.z, -y);
  const thigh = line - Math.asin(clamp((build.shin * sin(bend)) / reach, -1, 1));
  const tilt = pose[BONE.hips * 3];
  pose[BONE[`thigh${side}`] * 3] = thigh - tilt;
  pose[BONE[`shin${side}`] * 3] = bend;
  pose[BONE[`foot${side}`] * 3] = leg.pitch - thigh - bend;
}

/** Joint curves alone let a loaded foot creep. This keeps it exactly level with the ground. */
function holdFeet(pose: Pose, build: Build, cycle: number, jog: number, stride: Stride): void {
  const [from, to] = stance(jog);
  const middle = (from + to) / 2;
  const ease = 0.07;
  for (const [side, offset] of [
    ['L', 0],
    ['R', 0.5],
  ] as const) {
    const at = (cycle + offset) % 1;
    const inside = Math.min(at - from, to - at) / ease + 1;
    if (inside <= 0) continue;
    const weight = Math.min(1, inside);
    const wanted = stride.middle - (at - middle) * stride.length;
    const along = wanted - legAt(pose, build, side).z;
    liftFoot(pose, build, side, 0, along * weight * weight * (3 - 2 * weight));
  }
}

/**
 * Settles a pose on the ground: returns the height of the hip bone above the character's feet, and
 * bends the legs where one foot stands higher than the other. `steps` is the height of the ground
 * under each foot relative to the character's own height.
 */
export function plantFeet(
  pose: Pose,
  build: Build,
  steps: readonly [left: number, right: number] = [0, 0],
): number {
  const planted = pose[PLANTED];
  const seat = pose[SEATED];
  const free = build.hips + pose[HIP + 1] + (SEAT_HIPS - build.hips) * seat;
  const pedals = pose[PEDALS];
  if (pedals > 0) {
    // Hips on the saddle; each foot follows its own pedal round.
    for (const [side, half] of [
      ['L', 0],
      ['R', 0.5],
    ] as const) {
      const turn = (pose[CRANK] + half) * TAU;
      const leg = legAt(pose, build, side);
      const y = BIKE.bracket + BIKE.crank * cos(turn) - BIKE.base + build.ankle + 0.02;
      const z = BIKE.ahead + BIKE.crank * sin(turn) - build.ball * 0.7;
      liftFoot(pose, build, side, (y - (free - build.drop) - leg.y) * pedals, (z - leg.z) * pedals);
      pose[BONE[`foot${side}`] * 3] += (0.16 + 0.14 * sin(turn) - leg.pitch) * pedals;
    }
    return free;
  }
  if (seat > 0) {
    // The seat decides where the hips are; the legs then reach for the floor.
    for (const side of ['L', 'R'] as const) {
      const sole = free - build.drop + soleAt(legAt(pose, build, side), build);
      liftFoot(pose, build, side, -sole * seat);
    }
  }
  if (planted <= 0) return free;
  const left = soleAt(legAt(pose, build, 'L'), build);
  const right = soleAt(legAt(pose, build, 'R'), build);
  const lower = Math.min(steps[0], steps[1], 0);
  const legs = -Math.min(left, right) + build.drop + pose[AIR] + lower;
  const hips = legs + (free + lower - legs) * pose[TRUST];
  if (steps[0] !== lower || steps[1] !== lower) {
    liftFoot(pose, build, 'L', (steps[0] - lower) * planted);
    liftFoot(pose, build, 'R', (steps[1] - lower) * planted);
  }
  return free + (hips - free) * planted;
}

/** What a face does by itself during a clip. */
const MOODS: Partial<Record<ClipName, Partial<Expression>>> = {
  wave: { smile: 0.75, brows: 0.35 },
  'sit-wave': { smile: 0.75, brows: 0.35 },
  dance: { smile: 0.7, squint: 0.15 },
  cheer: { smile: 1, open: 0.55, brows: 0.5 },
  clap: { smile: 0.6 },
  handshake: { smile: 0.6, brows: 0.25 },
  'high-five': { smile: 0.95, open: 0.3, brows: 0.5 },
  'fist-bump': { smile: 0.7, brows: 0.2 },
  hug: { smile: 0.75, squint: 0.55 },
  laugh: { smile: 1, open: 0.5, squint: 0.6, brows: 0.2 },
  point: { brows: 0.4 },
  shrug: { smile: -0.35, brows: 0.8, wide: 0.3 },
  talk: { smile: 0.18 },
  'sit-talk': { smile: 0.18 },
  phone: { smile: 0.08 },
  'sit-read': { squint: 0.08 },
  'sit-write': { brows: -0.2 },
  call: { smile: 0.15 },
  'sit-work': { brows: -0.25, squint: 0.12 },
  running: { open: 0.14, brows: -0.15 },
  jacks: { open: 0.3, brows: -0.2 },
  stretch: { squint: 0.25 },
  perform: { smile: 0.4 },
  falling: { open: 0.45, brows: 0.9 },
  browse: { brows: 0.1 },
};

/** Weight and direction of travel, worked out from how a body really moved. */
export interface Motion {
  /** Leaning into speeding up (positive) or slowing down, in radians. */
  lean: number;
  /** Leaning into a bend; positive to the left. */
  bank: number;
  /** Where the body travels relative to where it faces; positive to the left. */
  drift: number;
}

/** Relaxed eyelids cover the top of the iris; a blink brings them down the rest of the way. */
export const LID_REST = 0.06;
export const LID_SHUT = 0.5;

interface Performance {
  /** What the legs and hips do, and the rest too unless something else is named for it. */
  base: ActKind;
  upper?: ActKind;
  /** Arms that hold or touch something keep to the drawn pose. */
  arms?: 'both' | 'right';
}
/** Which clips are played from recordings, once those have arrived. */
const PERFORMED: Partial<Record<ClipName, Performance>> = {
  idle: { base: 'idle' },
  talk: { base: 'talk' },
  phone: { base: 'phone' },
  call: { base: 'call' },
  sip: { base: 'idle', arms: 'right' },
  wave: { base: 'wave' },
  cheer: { base: 'cheer' },
  clap: { base: 'clap' },
  laugh: { base: 'laugh' },
  shrug: { base: 'shrug' },
  dance: { base: 'dance' },
  stretch: { base: 'stretch' },
  point: { base: 'idle', arms: 'both' },
  browse: { base: 'idle', arms: 'both' },
  eat: { base: 'idle', arms: 'both' },
  sitting: { base: 'sit' },
  'sit-talk': { base: 'sit', upper: 'talk' },
  'sit-phone': { base: 'sit', upper: 'phone' },
  'sit-sip': { base: 'sit', arms: 'right' },
  'sit-wave': { base: 'sit', arms: 'right' },
  'sit-eat': { base: 'sit', arms: 'both' },
  'sit-read': { base: 'sit', arms: 'both' },
  'sit-write': { base: 'sit', arms: 'both' },
  'sit-work': { base: 'sit', arms: 'both' },
};
/** Seconds of one act before the next, for those that nobody watches from start to end. */
const TURNS: Partial<Record<ActKind, [least: number, most: number]>> = {
  talk: [5, 11],
  listen: [3, 8],
  sit: [9, 20],
  idle: [6, 16],
};
/** These always start at the beginning. */
const ONCE = new Set<ActKind>(['wave', 'cheer', 'laugh', 'shrug', 'stretch']);
/** One recording being played. */
interface Playing {
  kind: ActKind;
  act: Act;
  at: number;
  until: number;
}
const ARM = ['clav', 'arm', 'fore', 'hand', 'thumb', 'knuckle', 'finger'] as const;
const SWUNG = (['L', 'R'] as const).flatMap((side) =>
  (['arm', 'fore', 'hand'] as const).map((bone) => BONE[`${bone}${side}`]),
);

const e1 = new THREE.Euler();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
/** Between two poses. Arms take the short way round, which their angles alone would not tell. */
function between(out: Pose, from: Pose, to: Pose, k: number): void {
  for (let i = 0; i < POSE_SIZE; i += 1) out[i] = from[i] + (to[i] - from[i]) * k;
  if (k <= 0 || k >= 1) return;
  for (const bone of SWUNG) {
    const i = bone * 3;
    if (abs(from[i] - to[i]) + abs(from[i + 1] - to[i + 1]) + abs(from[i + 2] - to[i + 2]) < 0.6)
      continue;
    q1.setFromEuler(e1.set(from[i], from[i + 1], from[i + 2], 'YXZ'));
    q2.setFromEuler(e1.set(to[i], to[i + 1], to[i + 2], 'YXZ'));
    writeTurn(out, bone, q1.slerp(q2, k));
  }
}

/** Knees a little above the seat, and heels a hand's width below it. */
const LOW_FLOOR = { thigh: -1.8, shin: 0.75, foot: 0.3 } as const;

const sits = (clip: ClipName): boolean => clip.startsWith('sit') || clip === 'sleep';

/** Plays one clip at a time and crossfades from wherever the body actually was. */
export class Animator {
  private readonly current = createPose();
  private readonly from = createPose();
  private readonly target = createPose();
  private readonly out = createPose();
  private readonly seat = createPose();
  private readonly drawn = createPose();
  private base: Playing | null = null;
  private upper: Playing | null = null;
  /** In a chat: whether it is this person's turn to speak. */
  private speaks: boolean;
  private luck: number;
  private pace = 0.2;
  private clip: ClipName = 'idle';
  private time: number;
  private cycle = 0;
  private blend = 1;
  private readonly gait: Gait;
  /** Seconds since somebody on their feet began to sit down, or Infinity. */
  private lowering = Infinity;
  private seen = false;
  private blinkIn: number;
  private glance = 0;
  private glanceTo = 0;
  private glanceIn = 0;
  /** What this person's voice does to their mouth, or null when they are quiet. */
  mouth: Mouth | null = null;
  /** Added to whatever the clip puts on a face, such as a smile at somebody. */
  feeling: Partial<Expression> = {};
  readonly motion: Motion = { lean: 0, bank: 0, drift: 0 };
  private readonly shown = { ...calm(), speaking: 0 };
  /** Where the head should turn, relative to the body: left and up, in radians. */
  attention: { yaw: number; pitch: number } | null = null;
  /** In a car the floor is close under the seat, so the legs reach forward and not down. */
  lowFloor = false;
  private readonly look = { yaw: 0, pitch: 0 };
  /** 1 while something has this person's attention, and a recording may not turn the head away. */
  private heed = 0;

  /** `offset` desynchronises crowds so nobody breathes in unison. */
  constructor(
    offset = 0,
    private build: Build | null = null,
    sex: Sex = 'm',
  ) {
    this.time = offset;
    this.cycle = offset % 1;
    this.blinkIn = 0.6 + ((offset * 7.3) % 4);
    // Everybody has a walk of their own.
    this.luck = Math.floor(abs(offset) * 7919 + 1) % 233280;
    this.speaks = this.chance() < 0.5;
    this.gait = {
      reach: 1,
      jog: 0,
      stroll: 0,
      sex,
      walk: Math.floor(this.chance() * 4) as Gait['walk'],
      slow: Math.floor(this.chance() * 2) as Gait['slow'],
      run: Math.floor(this.chance() * 2) as Gait['run'],
    };
  }

  resize(build: Build, sex: Sex = this.gait.sex): void {
    this.build = build;
    if (sex !== this.gait.sex) this.base = this.upper = null;
    this.gait.sex = sex;
  }

  /** The same person makes the same choices every time. */
  private chance(): number {
    this.luck = (this.luck * 9301 + 49297) % 233280;
    return this.luck / 233280;
  }

  /** Picks something to do, and not the same thing twice in a row. */
  private pick(kind: ActKind, before: Playing | null, first: boolean): Playing | null {
    let known = repertoire()?.of(kind, this.gait.sex) ?? [];
    if (known.length === 0) return null;
    // Scratching one's head is for now and then.
    const calm = kind === 'idle' || kind === 'sit' ? known.filter((act) => act.seconds > 10) : [];
    if (calm.length && this.chance() < 0.7) known = calm;
    const others = known.length > 1 ? known.filter((act) => act !== before?.act) : known;
    const act = others[Math.floor(this.chance() * others.length)];
    const turn = TURNS[kind];
    const length = turn
      ? Math.min(act.seconds, turn[0] + this.chance() * (turn[1] - turn[0]))
      : act.seconds;
    // Whoever comes into view has been at it for a while.
    const at = turn || (first && !ONCE.has(kind)) ? this.chance() * (act.seconds - length) : 0;
    return { kind, act, at, until: at + length };
  }

  /** Moves a recording on, and to the next one at its end. Returns null without recordings. */
  private advance(kind: ActKind, now: Playing | null, dt: number): Playing | null {
    const wanted = kind === 'talk' ? (this.speaks ? 'talk' : 'listen') : kind;
    if (now?.kind === wanted) {
      now.at += dt;
      if (now.at < now.until) return now;
      if (kind === 'talk') this.speaks = now.kind === 'listen' || this.chance() < 0.25;
    }
    const next = this.pick(
      kind === 'talk' ? (this.speaks ? 'talk' : 'listen') : kind,
      now,
      now === null,
    );
    if (next && now) {
      this.from.set(this.current);
      this.blend = 0;
      this.pace = 0.45;
    }
    return next;
  }

  /** Replaces the drawn pose in `target` with what somebody really did. */
  private perform(dt: number): void {
    const plan = PERFORMED[this.clip];
    const known = repertoire();
    if (!plan || !known) {
      this.base = this.upper = null;
      return;
    }
    this.base = this.advance(plan.base, this.base, dt);
    this.upper = plan.upper ? this.advance(plan.upper, this.upper, dt) : null;
    const { base, upper, target, drawn } = this;
    if (!base) return;
    drawn.set(target);
    const [side, up, ahead] = known.write(target, base.act, base.at, upper ? 'lower' : 'all');
    if (upper) known.write(target, upper.act, upper.at, 'upper');
    const height = this.build?.hips ?? 0.92;
    const seated = drawn[SEATED] > 0;
    target[HIP] = side * height;
    target[HIP + 1] = seated ? drawn[HIP + 1] : up * height;
    target[HIP + 2] = seated ? drawn[HIP + 2] : ahead * height;
    target[TRUST] = seated ? 0 : 1;
    target[AIR] = 0;
    if (!plan.arms) return;
    for (const joint of ARM)
      for (const hand of plan.arms === 'both' ? (['L', 'R'] as const) : (['R'] as const)) {
        const i = BONE[`${joint}${hand}`] * 3;
        for (let axis = 0; axis < 3; axis += 1) target[i + axis] = drawn[i + axis];
      }
    // Heads and shoulders follow what the hands are doing, and still live a little.
    for (const bone of ['chest', 'neck', 'head'] as const)
      for (let axis = 0; axis < 3; axis += 1) {
        const i = BONE[bone] * 3 + axis;
        target[i] = target[i] * 0.4 + drawn[i];
      }
  }

  /** Seconds since the current clip started, for clips that do not loop. */
  get elapsed(): number {
    return this.time;
  }

  /** What the face shows right now, and whether its owner is talking. */
  get mood(): Expression & { speaking: number } {
    return this.shown;
  }

  get playing(): ClipName {
    return this.clip;
  }

  play(clip: ClipName): void {
    if (clip === this.clip) return;
    this.from.set(this.current);
    this.blend = 0;
    this.pace = BLEND[clip] ?? 0.28;
    if (this.base && this.base.kind !== PERFORMED[clip]?.base) this.base = null;
    const looping =
      ['idle', 'phone', 'talk', 'call', 'sip'].includes(clip) || clip.startsWith('sit');
    if (!looping) this.time = 0;
    // Whoever is first seen on a chair has been sitting there.
    if (sits(clip) && !sits(this.clip) && this.seen) this.lowering = 0;
    if (!sits(clip)) this.lowering = Infinity;
    this.clip = clip;
  }

  /** `speed` is ground speed in metres per second, which drives how long and quick the steps are. */
  update(dt: number, speed = 0, crank?: number): Pose {
    this.seen = true;
    this.time += dt;
    const run = this.clip === 'running';
    const { gait } = this;
    const moving = run || this.clip === 'walking';
    const ease = Math.min(1, dt * 8);
    gait.reach += (strideReach(speed, run) - gait.reach) * ease;
    if (moving) gait.jog += (jogging(speed, run) - gait.jog) * ease;
    const slow = 1 - clamp((speed - 0.85) / 0.55, 0, 1);
    gait.stroll += (slow - gait.stroll) * ease;
    const stride = this.build && moving ? measureStride(this.build, gait) : null;
    this.cycle += (dt * speed) / (stride?.length ?? (1.5 + 1.15 * gait.jog) * gait.reach);
    writePose(this.target, this.clip, this.time, crank ?? this.cycle, gait);
    if (this.build && stride) holdFeet(this.target, this.build, this.cycle, gait.jog, stride);
    this.perform(dt);
    if (this.lowering < lengthOf(`${gait.sex}-sit-down`)) this.sitDown(dt);
    this.blend = Math.min(1, this.blend + dt / this.pace);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    between(this.current, this.from, this.target, k);
    this.current[CRANK] = this.target[CRANK];
    this.out.set(this.current);
    if (this.lowFloor) this.reachForward();
    this.carry();
    this.face(dt);
    return this.out;
  }

  /** The way down onto a chair, from a recording, ending in the pose of the clip. */
  private sitDown(dt: number): void {
    this.lowering += dt;
    const { target, seat } = this;
    const name = `${this.gait.sex}-sit-down` as const;
    const at = Math.min(1, this.lowering / lengthOf(name));
    const settled = clamp((at - 0.6) / 0.4, 0, 1);
    const k = settled * settled * (3 - 2 * settled);
    seat.fill(0);
    const height = this.build?.hips ?? 0.92;
    const [side, up, ahead] = addRecording(seat, name, at, 1, 1, true);
    seat[HIP] = side * height;
    // Whoever sits is drawn at the seat, and the recording starts in front of it.
    seat[HIP + 2] = (ahead + 0.5) * height;
    seat[SEATED] = clamp((1 - up) / 0.336, 0, 1);
    for (let i = 0; i < HIP + 6; i += 1) target[i] = seat[i] + (target[i] - seat[i]) * k;
  }

  private reachForward(): void {
    for (const side of ['L', 'R'] as const) {
      this.out[BONE[`thigh${side}`] * 3] = LOW_FLOOR.thigh;
      this.out[BONE[`shin${side}`] * 3] = LOW_FLOOR.shin;
      this.out[BONE[`foot${side}`] * 3] = LOW_FLOOR.foot;
    }
  }

  /** Lets the body follow its own momentum, and the hips the way it is really going. */
  private carry(): void {
    const { out, motion } = this;
    const { lean, bank, drift } = motion;
    if (lean === 0 && bank === 0 && drift === 0) return;
    const hips = BONE.hips * 3;
    const spine = BONE.spine * 3;
    const chest = BONE.chest * 3;
    const head = BONE.head * 3;
    out[hips] += lean * 0.7;
    out[hips + 1] += drift;
    out[hips + 2] -= bank * 0.7;
    out[spine] += lean * 0.3;
    out[spine + 1] -= drift * 0.45;
    out[spine + 2] -= bank * 0.3;
    out[chest + 1] -= drift * 0.4;
    out[head] -= lean * 0.7;
    out[head + 1] -= drift * 0.15;
    // Eyes stay level through a bend.
    out[head + 2] += bank * 0.75;
    for (const side of ['L', 'R'] as const) out[BONE[`thigh${side}`] * 3] -= lean * 0.35;
  }

  /** Blinking, glancing about, turning to look at someone, and talking. */
  private face(dt: number): void {
    const { out, look } = this;
    this.blinkIn -= dt;
    if (this.blinkIn < -0.16) this.blinkIn = 1.8 + ((this.time * 37.7) % 3.6);
    const shut =
      this.clip === 'sleep' ? 1 : this.blinkIn < 0 ? sin((-this.blinkIn / 0.16) * Math.PI) : 0;
    this.glanceIn -= dt;
    if (this.glanceIn < 0) {
      this.glanceIn = 0.7 + ((this.time * 13.1) % 2.4);
      this.glanceTo = sin(this.time * 91.7) * 0.22;
    }
    this.glance += (this.glanceTo - this.glance) * Math.min(1, dt * 22);
    const ease = Math.min(1, dt * 5);
    const wanted = this.attention;
    look.yaw += (clamp(wanted?.yaw ?? 0, -1.15, 1.15) - look.yaw) * ease;
    look.pitch += (clamp(wanted?.pitch ?? 0, -0.5, 0.5) - look.pitch) * ease;
    this.heed += ((wanted ? 1 : 0) - this.heed) * ease;
    for (const bone of [BONE.neck, BONE.head]) out[bone * 3 + 1] *= 1 - 0.75 * this.heed;
    out[BONE.neck * 3 + 1] += look.yaw * 0.35;
    out[BONE.head * 3 + 1] += look.yaw * 0.45;
    out[BONE.head * 3] -= look.pitch * 0.7;
    const eyes = wanted ? look.yaw * 0.2 : this.glance;
    for (const side of ['L', 'R'] as const) {
      out[BONE[`eye${side}`] * 3 + 1] += eyes;
      out[BONE[`lid${side}`] * 3] += LID_REST + shut * LID_SHUT;
    }
    this.express(dt);
  }

  /** Eases from one expression to the next, with speech on top. */
  private express(dt: number): void {
    const { shown, feeling, time } = this;
    const mood = MOODS[this.clip];
    const chatting = ['talk', 'sit-talk', 'call'].includes(this.clip);
    const slow = Math.min(1, dt * 7);
    const quick = Math.min(1, dt * 26);
    // People who chat take turns: a few seconds of talk, then a pause to listen.
    const act = this.upper ?? this.base;
    const turn = !chatting
      ? 0
      : act && this.clip !== 'call'
        ? Number(act.kind === 'talk')
        : max(0, sin(time * 0.9 + 0.6)) ** 0.4;
    const speech: Mouth | null =
      this.mouth ??
      (turn > 0.05
        ? {
            open:
              turn * max(0, 0.42 + 0.4 * sin(time * 17) * sin(time * 7.3) + 0.2 * sin(time * 11)),
            wide: sin(time * 5.3) * sin(time * 8.9),
          }
        : null);
    for (const key of ['smile', 'brows', 'doubt', 'squint'] as const)
      shown[key] += ((mood?.[key] ?? 0) + (feeling[key] ?? 0) - shown[key]) * slow;
    const open = Math.max(mood?.open ?? 0, speech?.open ?? 0, feeling.open ?? 0);
    shown.open += (open - shown.open) * quick;
    shown.wide += ((speech?.wide ?? 0) * 0.8 + (mood?.wide ?? 0) - shown.wide) * quick;
    shown.speaking += ((speech ? 1 : 0) - shown.speaking) * slow;
    // Brows go up with stressed words.
    if (speech) shown.brows += (speech.open > 0.55 ? 0.35 : 0) * slow;
    writeFace(this.out, shown);
  }

  get landed(): boolean {
    return this.clip !== 'landing' || this.time > 0.26;
  }
}
