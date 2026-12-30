import * as THREE from 'three';
import type { CollisionWorld } from '../../../shared/core/collision';
import type { PhotoMark, Shot } from '../../state/store';
import { clamp, damp, lerp, wrapAngle } from '../../../shared/core/math';

type Triple = readonly [number, number, number];

/** How far from the player a photo can be taken from. */
export const PHOTO_REACH = 16;
const SPEED = 3.2;
const ARM = 0.95;

/** Seconds from one mark to the next. */
const LEG = 3.5;
/** How many views a shot can pass through. */
export const MARKS = 6;

/** A smooth way through all marks and back, resting a moment at both ends. */
export function along(marks: readonly PhotoMark[], legs: number): PhotoMark {
  const last = marks.length - 1;
  const lap = legs % (2 * last + 2);
  const t = lap <= last ? lap : lap <= last + 1 ? last : Math.max(0, 2 * last + 1 - lap);
  const i = Math.min(last - 1, Math.floor(t));
  const k = t - i;
  const [a, b, c, d] = [
    marks[Math.max(0, i - 1)],
    marks[i],
    marks[i + 1],
    marks[Math.min(last, i + 2)],
  ];
  /** Catmull-Rom: passes through every mark without a corner. */
  const curve = (p0: number, p1: number, p2: number, p3: number): number =>
    p1 + 0.5 * k * (p2 - p0 + k * (2 * p0 - 5 * p1 + 4 * p2 - p3 + k * (3 * (p1 - p2) + p3 - p0)));
  const turn = (mark: PhotoMark): number => b.yaw + wrapAngle(mark.yaw - b.yaw);
  return {
    at: [0, 1, 2].map((n) => curve(a.at[n], b.at[n], c.at[n], d.at[n])) as [number, number, number],
    yaw: curve(turn(a), b.yaw, turn(c), turn(d)),
    pitch: curve(a.pitch, b.pitch, c.pitch, d.pitch),
  };
}

/** Free camera for photo mode. It flies near the player and cannot pass through walls. */
export class PhotoRig {
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private angle = 0;
  private active = false;
  /** Where the view pointed when the arm went out. */
  private turned: number | null = null;
  private shot: { kind: Shot; from: THREE.Vector3; seconds: number } | null = null;

  /** Starts from wherever the ordinary camera was. */
  begin(camera: THREE.PerspectiveCamera): void {
    if (this.active) return;
    this.active = true;
    this.at.copy(camera.position);
    this.angle = 0;
  }

  end(): void {
    this.active = false;
  }

  /** Where the camera is, to come back to. */
  mark(aim: { yaw: number; pitch: number }): PhotoMark {
    return { at: this.at.toArray(), yaw: aim.yaw, pitch: aim.pitch };
  }

  get running(): boolean {
    return this.active;
  }

  update(
    camera: THREE.PerspectiveCamera,
    player: Triple,
    move: { x: number; y: number; z: number },
    aim: { yaw: number; pitch: number },
    world: CollisionWorld,
    options: {
      dt: number;
      fov: number;
      drift: boolean;
      shot?: Shot | undefined;
      marks?: readonly PhotoMark[] | undefined;
      /** Radians the camera leans. */
      tilt?: number;
      ceiling: number | null;
      /** The way the player faces, while they hold the camera at arm's length. */
      selfie?: number | undefined;
    },
  ): void {
    const { dt, fov, drift, ceiling, selfie, shot = 'orbit', marks = [], tilt = 0 } = options;
    const moving = drift && selfie === undefined && (shot !== 'marks' || marks.length > 1);
    if (!moving) this.shot = null;
    else if (this.shot?.kind !== shot)
      this.shot = { kind: shot, from: this.at.clone(), seconds: 0 };
    let view: { yaw: number; pitch: number } | null = null;
    const chest = player[1] + 1.25;
    const wanted = this.at.clone();
    const [sin, cos] = [Math.sin(aim.yaw), Math.cos(aim.yaw)];
    if (selfie !== undefined) {
      // Dragging swings the arm a little to either side, up, and down.
      this.turned ??= aim.yaw;
      const swing = selfie + clamp(wrapAngle(aim.yaw - this.turned), -0.9, 0.9);
      const head = player[1] + 1.58;
      wanted.set(
        player[0] - Math.sin(swing) * ARM,
        head + 0.1 + clamp(aim.pitch, -0.5, 0.5) * 0.7,
        player[2] - Math.cos(swing) * ARM,
      );
    } else if (this.shot && shot !== 'orbit') {
      this.shot.seconds += dt;
      const { from, seconds } = this.shot;
      if (shot === 'marks') {
        const at = along(marks, seconds / LEG);
        wanted.set(...at.at);
        view = at;
      } else {
        // There and back again, slow at both ends.
        const k = (1 - Math.cos((seconds / 8) * Math.PI)) / 2;
        wanted.copy(from);
        if (shot === 'push') wanted.lerp(this.look.set(player[0], chest, player[2]), k * 0.55);
        else wanted.y += k * 3.6;
      }
    } else if (moving) {
      // A slow half circle around the player, for a moving shot.
      this.angle += dt * 0.12;
      const reach = clamp(Math.hypot(this.at.x - player[0], this.at.z - player[2]), 2.6, 7);
      const from = Math.atan2(this.at.x - player[0], this.at.z - player[2]) + dt * 0.12;
      wanted.set(
        player[0] + Math.sin(from) * reach,
        lerp(this.at.y, chest + 0.5 + Math.sin(this.angle) * 0.35, damp(1, dt)),
        player[2] + Math.cos(from) * reach,
      );
    } else {
      const step = SPEED * dt;
      wanted.x += (move.x * cos + move.z * sin) * step;
      wanted.z += (-move.x * sin + move.z * cos) * step;
      wanted.y += move.y * step;
    }
    if (selfie === undefined) this.turned = null;
    const away = wanted.clone().sub(this.look.set(player[0], chest, player[2]));
    if (away.length() > PHOTO_REACH) away.setLength(PHOTO_REACH);
    wanted.copy(this.look).add(away);
    const floor = world.groundHeight(wanted.x, wanted.z, wanted.y) + 0.2;
    wanted.y = Math.max(wanted.y, floor);
    if (ceiling !== null) wanted.y = Math.min(wanted.y, ceiling - 0.2);
    const from = this.at.toArray() as [number, number, number];
    const to = wanted.toArray() as [number, number, number];
    if (this.at.distanceToSquared(wanted) > 1e-8)
      this.at.lerp(wanted, clamp(world.raycast(from, to, 0.2), 0, 1));
    camera.position.copy(this.at);
    if (selfie !== undefined) camera.lookAt(player[0], player[1] + 1.55, player[2]);
    else if (moving && !view) camera.lookAt(this.look);
    else {
      const { yaw, pitch } = view ?? aim;
      camera.lookAt(
        this.at.x - Math.sin(yaw) * Math.cos(pitch),
        this.at.y - Math.sin(pitch),
        this.at.z - Math.cos(yaw) * Math.cos(pitch),
      );
    }
    if (tilt !== 0) camera.rotateZ(tilt);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
