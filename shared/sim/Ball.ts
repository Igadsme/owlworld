import { TICK_SECONDS } from '../core/controller';
import { distance2d } from '../core/math';
import { PITCH as SOCCER } from '../world/anchors';
import { getCampus } from '../world/campus';
import type { CampusId } from '../world/types';

export const BALL_CAMPUS: CampusId = 'marietta';

export interface Kicker {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}

const RADIUS = 0.24;
const RESET_TICKS = 90;

/** Height of the ball's centre when it lies on the grass. */
const rest = (x: number, z: number): number => getCampus(BALL_CAMPUS).height(x, z) + RADIUS;

/** The pitch ball. It lives inside the touchlines, so it can never be lost or used to block paths. */
export class Ball {
  x = SOCCER.x;
  z = SOCCER.z;
  y = rest(SOCCER.x, SOCCER.z);
  vx = 0;
  vy = 0;
  vz = 0;
  private scored = false;
  private resetIn = 0;

  distanceTo(position: readonly number[]): number {
    return distance2d(this.x, this.z, position[0], position[2]);
  }

  takeGoal(): boolean {
    const scored = this.scored;
    this.scored = false;
    return scored;
  }

  /** Advances one tick and returns the id of whoever touched the ball, if anyone did. */
  step(kickers: readonly Kicker[]): string | null {
    const dt = TICK_SECONDS;
    if (this.resetIn > 0) {
      this.resetIn -= 1;
      if (this.resetIn === 0) this.reset();
    }
    let touched: string | null = null;
    if (this.resetIn === 0)
      for (const kicker of kickers) {
        const dx = this.x - kicker.x;
        const dz = this.z - kicker.z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance > 0.62 || this.y > kicker.y + 1.6) continue;
        const speed = Math.sqrt(kicker.vx * kicker.vx + kicker.vz * kicker.vz);
        const nx = distance > 0.01 ? dx / distance : 1;
        const nz = distance > 0.01 ? dz / distance : 0;
        // Blend contact direction with running direction so dribbling feels controllable.
        const power = speed > 5 ? speed * 1.9 : speed * 1.25 + 0.6;
        const ax = nx * 0.45 + (speed > 0.1 ? kicker.vx / speed : 0) * 0.55;
        const az = nz * 0.45 + (speed > 0.1 ? kicker.vz / speed : 0) * 0.55;
        const length = Math.sqrt(ax * ax + az * az) || 1;
        this.vx = (ax / length) * power;
        this.vz = (az / length) * power;
        if (speed > 5) this.vy = 3.2;
        this.x = kicker.x + nx * 0.64;
        this.z = kicker.z + nz * 0.64;
        touched = kicker.id;
      }
    this.vy -= 18 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    const ground = rest(this.x, this.z);
    if (this.y < ground) {
      this.y = ground;
      this.vy = Math.abs(this.vy) > 1.2 ? -this.vy * 0.55 : 0;
    }
    const friction = this.y <= ground + 0.01 ? 0.978 : 0.996;
    this.vx *= friction;
    this.vz *= friction;
    if (Math.abs(this.vx) + Math.abs(this.vz) < 0.05) {
      this.vx = 0;
      this.vz = 0;
    }
    this.contain();
    return touched;
  }

  private contain(): void {
    const halfLength = SOCCER.length / 2;
    const halfWidth = SOCCER.width / 2;
    const dx = this.x - SOCCER.x;
    const dz = this.z - SOCCER.z;
    if (Math.abs(dz) > halfWidth) {
      this.z = SOCCER.z + Math.sign(dz) * halfWidth;
      this.vz *= -0.6;
    }
    if (Math.abs(dx) <= halfLength) return;
    const side = Math.sign(dx);
    const inGoal = Math.abs(dz) < SOCCER.goalWidth / 2 && this.y < rest(this.x, this.z) + 2.2;
    if (inGoal) {
      if (this.resetIn === 0) {
        this.scored = true;
        this.resetIn = RESET_TICKS;
      }
      if (Math.abs(dx) > halfLength + SOCCER.goalDepth - 0.4) {
        this.x = SOCCER.x + side * (halfLength + SOCCER.goalDepth - 0.4);
        this.vx = 0;
      }
    } else if (this.resetIn === 0) {
      this.x = SOCCER.x + side * halfLength;
      this.vx *= -0.6;
    }
  }

  private reset(): void {
    this.x = SOCCER.x;
    this.y = rest(SOCCER.x, SOCCER.z) + 1.8;
    this.z = SOCCER.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
  }
}
