import * as THREE from 'three';
import { clamp, damp, lerp } from '../../../shared/core/math';
import type { CollisionWorld } from '../../../shared/core/collision';
import { getCampus } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';

export const PITCH = { min: -0.35, max: 1.25 } as const;
export const DISTANCE = { min: 2.5, max: 11 } as const;

export interface CameraInput {
  yaw: number;
  pitch: number;
  distance: number;
}

/** Longest distance the camera can sit at without passing through a wall. */
export function clearDistance(
  world: CollisionWorld,
  focus: readonly [number, number, number],
  direction: readonly [number, number, number],
  wanted: number,
): number {
  const to: [number, number, number] = [
    focus[0] + direction[0] * wanted,
    focus[1] + direction[1] * wanted,
    focus[2] + direction[2] * wanted,
  ];
  // The floor stops the camera below; terrain and walls stop it on the way.
  const floor = world.groundHeight(focus[0], focus[2], focus[1]) + 0.25;
  const ground =
    world.terrain || to[1] >= floor ? 1 : (focus[1] - floor) / Math.max(1e-6, focus[1] - to[1]);
  return Math.max(0.7, wanted * Math.min(ground, world.raycast(focus, to, 0.22)));
}

/** Third-person camera: follows softly, pulls in fast when blocked, and eases back out. */
export class CameraRig {
  private readonly focus = new THREE.Vector3();
  private distance = 5;
  private started = false;
  private fov = 55;
  yaw = 0;
  pitch = 0.24;

  /** Jumps to the target instead of gliding, after a teleport. */
  cut(): void {
    this.started = false;
  }

  update(
    camera: THREE.PerspectiveCamera,
    target: readonly [number, number, number],
    input: CameraInput,
    world: CollisionWorld,
    options: {
      dt: number;
      seated: boolean;
      sprinting: boolean;
      reducedMotion: boolean;
      ceiling: number | null;
    },
  ): void {
    const { dt, reducedMotion } = options;
    const height = options.seated ? 1.05 : 1.42;
    const snap =
      !this.started || Math.hypot(target[0] - this.focus.x, target[2] - this.focus.z) > 7;
    if (snap) {
      this.focus.set(target[0], target[1] + height, target[2]);
      this.yaw = input.yaw;
      this.pitch = input.pitch;
      this.started = true;
    } else {
      this.focus.x = lerp(this.focus.x, target[0], damp(22, dt));
      this.focus.z = lerp(this.focus.z, target[2], damp(22, dt));
      this.focus.y = lerp(this.focus.y, target[1] + height, damp(11, dt));
      const turn = damp(28, dt);
      this.yaw = lerp(this.yaw, input.yaw, turn);
      this.pitch = lerp(this.pitch, input.pitch, turn);
    }
    const cos = Math.cos(this.pitch);
    const direction: [number, number, number] = [
      Math.sin(this.yaw) * cos,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cos,
    ];
    const focus = this.focus.toArray() as [number, number, number];
    let wanted = clamp(input.distance, DISTANCE.min, DISTANCE.max);
    if (options.ceiling !== null && direction[1] > 0.01)
      wanted = Math.min(wanted, Math.max(1.2, (options.ceiling - 0.25 - focus[1]) / direction[1]));
    const clear = clearDistance(world, focus, direction, wanted);
    this.distance =
      snap || clear < this.distance
        ? lerp(this.distance, clear, snap ? 1 : damp(30, dt))
        : lerp(this.distance, clear, damp(4, dt));
    camera.position.set(
      focus[0] + direction[0] * this.distance,
      focus[1] + direction[1] * this.distance,
      focus[2] + direction[2] * this.distance,
    );
    camera.lookAt(this.focus);
    const fov = options.sprinting && !reducedMotion ? 60 : 55;
    const nextFov = reducedMotion ? fov : lerp(this.fov, fov, damp(5, dt));
    if (Math.abs(nextFov - this.fov) > 0.005) {
      this.fov = nextFov;
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  /** How close the camera is, so the character can fade rather than fill the view. */
  get closeness(): number {
    return this.distance;
  }
}

/** What the menu looks at on each campus, from where, and how far the view swings. */
const VISTAS: Record<
  CampusId,
  { eye: [number, number, number]; target: [number, number, number] }
> = {
  kennesaw: { eye: [66, 17, 40], target: [-8, 5, -20] },
  marietta: { eye: [84, 15, -214], target: [34, 5, -268] },
};

/** Slow drift behind the main menu. */
export function flyover(camera: THREE.PerspectiveCamera, id: CampusId, seconds: number): void {
  const { eye, target } = VISTAS[id];
  const { height } = getCampus(id);
  const angle = Math.sin(seconds * 0.045) * 0.3;
  const [dx, dz] = [eye[0] - target[0], eye[2] - target[2]];
  const x = target[0] + dx * Math.cos(angle) - dz * Math.sin(angle);
  const z = target[2] + dx * Math.sin(angle) + dz * Math.cos(angle);
  camera.position.set(x, height(x, z) + eye[1] + Math.sin(seconds * 0.05) * 3, z);
  camera.lookAt(target[0], height(target[0], target[2]) + target[1], target[2]);
  camera.updateMatrixWorld();
}
