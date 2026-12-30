import * as THREE from 'three';
import type { CollisionWorld } from '../../../shared/core/collision';
import { clamp, damp, lerp, wrapAngle } from '../../../shared/core/math';

type Triple = readonly [number, number, number];

/** How far from the player a photo can be taken from. */
export const PHOTO_REACH = 16;
const SPEED = 3.2;
const ARM = 0.95;

/** Free camera for photo mode. It flies near the player and cannot pass through walls. */
export class PhotoRig {
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private angle = 0;
  private active = false;
  /** Where the view pointed when the arm went out. */
  private turned: number | null = null;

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
      ceiling: number | null;
      /** The way the player faces, while they hold the camera at arm's length. */
      selfie?: number | undefined;
    },
  ): void {
    const { dt, fov, drift, ceiling, selfie } = options;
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
    } else if (drift) {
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
    else if (drift) camera.lookAt(this.look);
    else
      camera.lookAt(
        this.at.x - Math.sin(aim.yaw) * Math.cos(aim.pitch),
        this.at.y - Math.sin(aim.pitch),
        this.at.z - Math.cos(aim.yaw) * Math.cos(aim.pitch),
      );
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
