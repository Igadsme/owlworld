import { clamp, TAU } from '../../../shared/core/math';
import type { AnimationName } from '../../../shared/protocol/binary';
import { BONE, BONES, type BoneName } from './rig';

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
  | 'sleep';

/** Euler angles for every bone followed by hip offsets x, y, z. */
export const POSE_SIZE = BONES.length * 3 + 3;
export type Pose = Float32Array;
export const createPose = (): Pose => new Float32Array(POSE_SIZE);
const HIP = BONES.length * 3;

const { sin, cos, abs, max } = Math;

/** Small authoring vocabulary: rotate a bone, move the hips. */
class PoseWriter {
  constructor(readonly out: Pose) {
    out.fill(0);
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
  /** Same joint on both sides, mirrored. */
  both(joint: 'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot', x: number, y = 0, z = 0): this {
    this.turn(`${joint}L`, x, y, z);
    return this.turn(`${joint}R`, x, -y, -z);
  }
}

function breathe(p: PoseWriter, t: number, amount = 1): void {
  const b = sin(t * 1.7) * amount;
  p.turn('chest', 0.018 * b)
    .turn('head', -0.012 * b, sin(t * 0.41) * 0.1 * amount)
    .both('arm', 0, 0, 0.07 + 0.012 * b);
}

/** `cycle` is measured in strides, so feet stay planted at any speed. */
function stride(p: PoseWriter, cycle: number, run: number): void {
  const a = cycle * TAU;
  const swing = 0.52 + run * 0.42;
  for (const [side, phase] of [
    ['L', 0],
    ['R', Math.PI],
  ] as const) {
    const s = sin(a + phase);
    const lift = max(0, cos(a + phase));
    p.turn(`thigh${side}`, -s * swing - lift * run * 0.32)
      .turn(`shin${side}`, 0.12 + lift * (0.85 + run * 0.8) + run * 0.2)
      .turn(`foot${side}`, s * 0.22 - lift * 0.12);
    const out = side === 'L' ? 1 : -1;
    p.turn(`arm${side}`, s * (0.42 + run * 0.5), 0, out * (0.09 + run * 0.05)).turn(
      `fore${side}`,
      -0.22 - run * 1.15 + s * 0.12,
    );
  }
  p.hips(-0.025 - run * 0.03 + abs(sin(a)) * (0.03 + run * 0.045))
    .turn('hips', 0.03 + run * 0.12, sin(a) * 0.1)
    .turn('chest', 0.02 + run * 0.07, -sin(a) * 0.17)
    .turn('head', -run * 0.14, sin(a) * 0.05);
}

function seated(p: PoseWriter): void {
  p.hips(-0.3, -0.05)
    .both('thigh', -1.5, 0.1, 0.06)
    .both('shin', 1.48)
    .turn('spine', -0.04)
    .turn('chest', 0.06);
}

type Author = (p: PoseWriter, t: number, cycle: number) => void;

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
  walking: (p, _t, cycle) => stride(p, cycle, 0),
  running: (p, _t, cycle) => stride(p, cycle, 1),
  jumping: (p, t) => {
    const k = clamp(t * 5, 0, 1);
    p.hips(0.02)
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
    p.both('thigh', -0.45, 0, 0.1)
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
    p.turn('armR', -0.7 - 0.36 * k, 0, 0.12)
      .turn('foreR', -1.45 - 0.62 * k, 0, 0.28)
      .turn('armL', -0.42)
      .turn('foreL', -0.7, 0, -0.12)
      .turn('head', 0.06 + 0.12 * k);
  },
  'sit-wave': (p, t) => {
    seated(p);
    breathe(p, t, 0.8);
    const up = clamp(t * 5, 0, 1);
    p.turn('armR', -0.15 * up, 0, -2.5 * up)
      .turn('foreR', -0.2, 0, (-0.25 + sin(t * 10) * 0.42) * up)
      .turn('handR', 0, 0, sin(t * 10 - 0.6) * 0.3 * up)
      .turn('armL', -0.42)
      .turn('foreL', -0.62, 0, -0.12);
  },
  talk: (p, t) => {
    CLIPS.idle(p, t, 0);
    p.turn('armR', -0.45 + sin(t * 2.1) * 0.16, 0, -0.1)
      .turn('foreR', -0.95 + sin(t * 2.9) * 0.3)
      .turn('foreL', -0.35 + sin(t * 1.7) * 0.2)
      .turn('head', sin(t * 2.2) * 0.06, sin(t * 0.7) * 0.18);
  },
  wave: (p, t) => {
    breathe(p, t);
    const up = clamp(t * 5, 0, 1);
    p.turn('armR', -0.15 * up, 0, -2.5 * up)
      .turn('foreR', -0.2, 0, (-0.25 + sin(t * 10) * 0.42) * up)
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
    p.hips(hop * 0.11 - 0.03)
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
    const k = sin(t * 13) * 0.05;
    p.hips(-0.04)
      .both('thigh', -0.18)
      .both('shin', 0.32)
      .turn('spine', 0.26 + k)
      .turn('chest', 0.16 + k)
      .turn('head', -0.32 + k * 2)
      .both('arm', -0.45, 0, 0.12)
      .both('fore', -1.55, 0, -0.42);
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
    p.turn('armR', -0.7 - 0.36 * k, 0, 0.12)
      .turn('foreR', -1.45 - 0.62 * k, 0, 0.28)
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
    p.hips(abs(sin(t * 6.4)) * 0.09 - 0.02)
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

export function writePose(out: Pose, clip: ClipName, time: number, cycle: number): Pose {
  CLIPS[clip](new PoseWriter(out), time, cycle);
  return out;
}

const BLEND: Partial<Record<ClipName, number>> = {
  landing: 0.06,
  jumping: 0.09,
  falling: 0.22,
  sitting: 0.28,
};

/** Plays one clip at a time and crossfades from wherever the body actually was. */
export class Animator {
  private readonly current = createPose();
  private readonly from = createPose();
  private readonly target = createPose();
  private clip: ClipName = 'idle';
  private time: number;
  private cycle = 0;
  private blend = 1;

  /** `offset` desynchronises crowds so nobody breathes in unison. */
  constructor(offset = 0) {
    this.time = offset;
    this.cycle = offset % 1;
  }

  get playing(): ClipName {
    return this.clip;
  }

  play(clip: ClipName): void {
    if (clip === this.clip) return;
    this.from.set(this.current);
    this.blend = 0;
    const looping = clip === 'idle' || clip.startsWith('sit') || clip === 'talk';
    if (!looping) this.time = 0;
    this.clip = clip;
  }

  /** `speed` is ground speed in metres per second, which drives stride length. */
  update(dt: number, speed = 0): Pose {
    this.time += dt;
    const strideLength = this.clip === 'running' ? 2.65 : 1.62;
    this.cycle += (dt * speed) / strideLength;
    writePose(this.target, this.clip, this.time, this.cycle);
    this.blend = Math.min(1, this.blend + dt / (BLEND[this.clip] ?? 0.17));
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    for (let i = 0; i < POSE_SIZE; i += 1)
      this.current[i] = this.from[i] + (this.target[i] - this.from[i]) * k;
    return this.current;
  }

  get landed(): boolean {
    return this.clip !== 'landing' || this.time > 0.26;
  }
}
