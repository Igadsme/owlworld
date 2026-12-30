import * as THREE from 'three';
import { DUET_GAP } from '../../../shared/sim/WorldSim';
import { clamp } from '../../../shared/core/math';
import type { Duet } from '../../../shared/protocol/binary';
import { HIT, ramp } from './poses';

export interface HandGoal {
  weight: number;
  /** Where wrists belong, in metres from the feet: x to the left, y up, z ahead. */
  hands: { side: 'L' | 'R'; x: number; y: number; z: number }[];
}

/** From the wrist to the middle of a palm, and to the knuckles of a fist. */
const PALM = 0.075;
const FIST = 0.09;

/**
 * Where the hands of two people meet. Both look at the same moment of the same gesture and stand
 * the same distance from the middle, so each can work out their half alone.
 */
export function handAt(kind: Duet, time: number): HandGoal | null {
  const half = DUET_GAP[kind] / 2;
  switch (kind) {
    case 'handshake': {
      const pump = time > 0.45 && time < 1.95 ? Math.sin((time - 0.45) * 12.5) * 0.028 : 0;
      return {
        weight: ramp(time, 0.4, 2, 0.4),
        hands: [{ side: 'R', x: -0.012, y: 1.1 + pump, z: half - PALM }],
      };
    }
    case 'high-five': {
      // Swings in from a hand's length behind, and springs back a little.
      const before = clamp((HIT.palm - time) / 0.25, 0, 1);
      const after = clamp((time - HIT.palm) / 0.3, 0, 1) * 0.06;
      return {
        weight: ramp(time, 0.3, 0.85, 0.4),
        hands: [{ side: 'R', x: -0.02, y: 1.56, z: half - 0.03 - before * 0.2 - after }],
      };
    }
    case 'fist-bump': {
      const before = clamp((HIT.fist - time) / 0.22, 0, 1);
      const after = clamp((time - HIT.fist) / 0.3, 0, 1) * 0.08;
      return {
        weight: ramp(time, 0.35, 0.95, 0.4),
        hands: [{ side: 'R', x: -0.03, y: 1.14, z: half - FIST - before * 0.14 - after }],
      };
    }
    case 'hug':
      // One arm over a shoulder, one round the ribs, hands on the other's back.
      return {
        weight: ramp(time, 0.55, 2.1, 0.45),
        hands: [
          { side: 'R', x: -0.1, y: 1.38, z: half + 0.23 },
          { side: 'L', x: 0.1, y: 1.12, z: half + 0.23 },
        ],
      };
  }
}

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const goal = new THREE.Vector3();
const u = new THREE.Vector3();
const v = new THREE.Vector3();
const turn = new THREE.Quaternion();
const above = new THREE.Quaternion();

/** Applies a turn given in the world to a bone, and brings the bones below it up to date. */
function turnBone(bone: THREE.Object3D, by: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(above);
  bone.quaternion.premultiply(above).premultiply(by).premultiply(above.invert());
  bone.updateWorldMatrix(false, true);
}

/**
 * Bends an arm (or leg) of two bones so that its end reaches a point in the world. World matrices
 * must be up to date. The joint keeps bending the way it already does.
 */
export function reachFor(
  [upper, lower, end]: readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D],
  target: THREE.Vector3,
  weight: number,
): void {
  if (weight <= 0) return;
  a.setFromMatrixPosition(upper.matrixWorld);
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(end.matrixWorld);
  goal.copy(c).lerp(target, Math.min(1, weight));
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  const far = clamp(a.distanceTo(goal), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
  u.copy(a).sub(b).normalize();
  v.copy(c).sub(b).normalize();
  const now = Math.acos(clamp(u.dot(v), -1, 1));
  const wanted = Math.acos(clamp((l1 * l1 + l2 * l2 - far * far) / (2 * l1 * l2), -1, 1));
  u.cross(v);
  // A straight joint has no plane to bend in; elbows then fold towards the front.
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0).transformDirection(upper.matrixWorld);
  turnBone(lower, turn.setFromAxisAngle(u.normalize(), wanted - now));
  c.setFromMatrixPosition(end.matrixWorld);
  turnBone(
    upper,
    turn.setFromUnitVectors(u.copy(c).sub(a).normalize(), v.copy(goal).sub(a).normalize()),
  );
}
