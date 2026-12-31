import * as THREE from 'three';
import { clamp } from '../../../shared/core/math';

/** Long hair hangs from the head like a pendulum about this long, in metres. */
const LENGTH = 0.26;
const PULL = 9.8 / LENGTH;
/** How much of the pull is gravity, against staying combed the way it was. */
const GRAVITY = 0.4;
const SETTLE = 3.6;
const AIR = 0.5;
/** The most it swings, in radians. It would pass through the neck beyond this. */
const MOST = 0.34;
const FORWARD = 0.1;
const STEP = 1 / 60;

const DOWN = new THREE.Vector3(0, -1, 0);
const pivot = new THREE.Vector3();
const rest = new THREE.Vector3();
const way = new THREE.Vector3();
const moved = new THREE.Vector3();
const head = new THREE.Quaternion();
const swung = new THREE.Quaternion();
const STILL = new THREE.Quaternion();

/** Swings the bone that long hair hangs from, after the head it sits on. */
export class Sway {
  private readonly tip = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private readonly was = new THREE.Vector3();
  private known = false;

  /** Hangs still again, for when nobody watched for a while. */
  reset(): void {
    this.known = false;
  }

  /** `bone` hangs from the head, whose place in the world must be up to date. */
  update(bone: THREE.Object3D, dt: number): void {
    const { tip, speed, was } = this;
    bone.parent!.getWorldQuaternion(head);
    pivot.copy(bone.position).applyMatrix4(bone.parent!.matrixWorld);
    rest.copy(DOWN).applyQuaternion(head).lerp(DOWN, GRAVITY).normalize().multiplyScalar(LENGTH);
    moved.copy(pivot).sub(was);
    if (!this.known || dt > 0.25 || moved.length() > 1) {
      tip.copy(pivot).add(rest);
      speed.set(0, 0, 0);
      this.known = true;
    } else if (dt > 0) {
      const steps = Math.ceil(dt / STEP);
      const h = dt / steps;
      moved.divideScalar(steps);
      for (let i = 0; i < steps; i += 1) {
        was.add(moved);
        way.copy(was).add(rest).sub(tip);
        speed.addScaledVector(way, PULL * h);
        // Rubs against the head it moves with, and a little against the air it moves through.
        speed.addScaledVector(moved, SETTLE);
        speed.multiplyScalar(1 / (1 + (SETTLE + AIR) * h));
        tip.addScaledVector(speed, h);
      }
    }
    was.copy(pivot);
    way.copy(tip).sub(pivot).normalize().applyQuaternion(head.invert());
    way.y = Math.min(way.y, -0.2);
    way.z = Math.min(way.z, FORWARD * -way.y);
    swung.setFromUnitVectors(DOWN, way.normalize());
    const angle = STILL.angleTo(swung);
    bone.quaternion.copy(STILL);
    if (angle > 1e-4) bone.quaternion.slerp(swung, clamp(MOST / angle, 0, 1));
  }
}
