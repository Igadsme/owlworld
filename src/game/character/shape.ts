import { BONE, BONES, PARENT } from './rig';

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
