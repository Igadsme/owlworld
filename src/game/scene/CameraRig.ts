import * as THREE from 'three';
import { clamp, damp, lerp } from '../../../shared/core/math';
import type { CollisionWorld } from '../../../shared/core/collision';
import { getCampus } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';

export const PITCH = { min: -0.35, max: 1.25 } as const;
/** Through the character's own eyes you can look nearly straight up and down. */
export const EYE_PITCH = { min: -1.35, max: 1.35 } as const;
const SHOULDER = 0.62;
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

const LEAD = new THREE.Vector3();
const PLACE = new THREE.Vector3();

/** Third-person camera: follows softly, pulls in fast when blocked, and eases back out. */
export class CameraRig {
  private readonly focus = new THREE.Vector3();
  private distance = 5;
  private started = false;
  private fov = 55;
  /** Metres to the right of the character, eased so changing shoulder is a glide. */
  private side = 0;
  private stride = 0;
  /** 0 follows the player, 1 looks over their shoulder at whoever they talk to. */
  private talk = 0;
  private readonly partner = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private over = 1;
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
      view: 'third' | 'first';
      side: 'centre' | 'right' | 'left';
      fov: number;
      /** Metres added to the height it looks at, above a vehicle. */
      lift?: number;
      /** How fast the player or their vehicle goes. */
      speed?: number;
      /** Seconds since both feet came down from a jump. */
      landed?: number;
      /** The face of whoever they talk to. */
      partner?: readonly [number, number, number] | null;
    },
  ): void {
    const { dt, lift = 0 } = options;
    const first = options.view === 'first';
    const height = first ? (options.seated ? 1.18 : 1.64) : options.seated ? 1.05 + lift : 1.42;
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
    const { sway, dip } = this.steps(options);
    const cos = Math.cos(this.pitch);
    const direction: [number, number, number] = [
      Math.sin(this.yaw) * cos,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cos,
    ];
    if (first) {
      this.distance = 0;
      const eye = this.focus.y + dip * 1.4 - Math.abs(sway) * 0.035;
      camera.position.set(target[0], eye, target[2]);
      camera.lookAt(target[0] - direction[0], eye - direction[1], target[2] - direction[2]);
      camera.rotateZ(sway * 0.004);
      this.zoom(camera, options, dt);
      return;
    }
    const offset = { centre: 0, right: SHOULDER, left: -SHOULDER }[options.side];
    this.side = snap ? offset : lerp(this.side, offset, damp(9, dt));
    const middle = this.focus.toArray() as [number, number, number];
    let focus = middle;
    if (Math.abs(this.side) > 0.01) {
      const beside: [number, number, number] = [
        middle[0] + Math.cos(this.yaw) * this.side,
        middle[1],
        middle[2] - Math.sin(this.yaw) * this.side,
      ];
      const free = world.raycast(middle, beside, 0.24);
      focus = [lerp(middle[0], beside[0], free), middle[1], lerp(middle[2], beside[2], free)];
    }
    let wanted = clamp(input.distance, DISTANCE.min, DISTANCE.max + 7);
    if (options.ceiling !== null && direction[1] > 0.01)
      wanted = Math.min(wanted, Math.max(1.2, (options.ceiling - 0.25 - focus[1]) / direction[1]));
    const clear = clearDistance(world, focus, direction, wanted);
    this.distance =
      snap || clear < this.distance
        ? lerp(this.distance, clear, snap ? 1 : damp(30, dt))
        : lerp(this.distance, clear, damp(4, dt));
    camera.position.set(
      focus[0] + direction[0] * this.distance,
      focus[1] + direction[1] * this.distance + dip + sway * 0.006,
      focus[2] + direction[2] * this.distance,
    );
    this.look.set(focus[0], focus[1] + dip * 0.6, focus[2]);
    this.converse(camera, target, world, options);
    camera.lookAt(this.look);
    this.zoom(camera, options, dt);
  }

  /** The weight of a body: a step to each side, and knees that give after a jump. */
  private steps(options: {
    dt: number;
    reducedMotion: boolean;
    speed?: number;
    landed?: number;
    seated: boolean;
  }): {
    sway: number;
    dip: number;
  } {
    const { dt, reducedMotion, speed = 0, landed = Infinity, seated } = options;
    if (reducedMotion || seated) return { sway: 0, dip: 0 };
    this.stride += speed * dt * 3.9;
    return {
      sway: Math.sin(this.stride) * clamp(speed / 5, 0, 1),
      dip: landed < 0.3 ? -0.07 * Math.sin((landed / 0.3) * Math.PI) : 0,
    };
  }

  /** Eases to a view over the player's shoulder while they talk to somebody. */
  private converse(
    camera: THREE.PerspectiveCamera,
    [x, y, z]: readonly [number, number, number],
    world: CollisionWorld,
    options: {
      dt: number;
      reducedMotion: boolean;
      partner?: readonly [number, number, number] | null;
    },
  ): void {
    const { dt, partner, reducedMotion } = options;
    const wanted = partner && !reducedMotion ? 1 : 0;
    if (partner) {
      if (this.talk < 0.01) {
        // Stay on the side the camera is already on.
        const [ax, az] = [partner[0] - x, partner[2] - z];
        const [bx, bz] = [camera.position.x - x, camera.position.z - z];
        this.over = ax * bz - az * bx > 0 ? 1 : -1;
        this.partner.set(...partner);
      }
      this.partner.lerp(LEAD.set(...partner), damp(10, dt));
    }
    this.talk = lerp(this.talk, wanted, damp(wanted ? 3.2 : 5, dt));
    if (this.talk < 0.01) return;
    const [dx, dz] = [this.partner.x - x, this.partner.z - z];
    const away = Math.max(0.3, Math.hypot(dx, dz));
    const [fx, fz] = [dx / away, dz / away];
    const head: [number, number, number] = [x, y + 1.6, z];
    const place: [number, number, number] = [
      x - fx * 1.05 - fz * 0.62 * this.over,
      y + 1.74,
      z - fz * 1.05 + fx * 0.62 * this.over,
    ];
    const free = world.raycast(head, place, 0.2);
    LEAD.set(...head).lerp(PLACE.set(...place), free);
    const ease = this.talk * this.talk * (3 - 2 * this.talk);
    camera.position.lerp(LEAD, ease);
    this.look.lerp(LEAD.set(x + dx * 0.86, this.partner.y - 0.06, z + dz * 0.86), ease);
  }

  /** How far the camera has gone over to a conversation, 0 to 1. */
  get talking(): number {
    return this.talk;
  }

  /** Eases the lens towards its setting, a little wider while running. */
  private zoom(
    camera: THREE.PerspectiveCamera,
    options: {
      fov: number;
      sprinting: boolean;
      reducedMotion: boolean;
      seated: boolean;
      speed?: number;
    },
    dt: number,
  ): void {
    const { reducedMotion, sprinting, seated, speed = 0 } = options;
    // Speed widens the view; a conversation narrows it.
    const wider = sprinting ? 5 : seated ? clamp(speed / 20, 0, 1) * 9 : 0;
    const open = options.fov + (reducedMotion ? 0 : wider);
    const fov = lerp(open, Math.min(open, 40), this.talk);
    const nextFov = reducedMotion ? fov : lerp(this.fov, fov, damp(5, dt));
    if (Math.abs(nextFov - camera.fov) > 0.005) {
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
