import { MOVEMENT, TICK_RATE, TICK_SECONDS } from '../core/controller';
import type { CollisionWorld } from '../core/collision';
import { createRng, distance2d, hashString, wrapAngle } from '../core/math';
import { isOutdoors } from '../world/campus';
import { getInterior, INTERIOR_IDS, turnOffset } from '../world/interiors';
import { createCollision, getZone } from '../world/zones';
import type { ZoneId } from '../world/types';

export type BallKind = 'basketball' | 'beach';

export interface BallSpec {
  /** Position in the list of its zone, which is also how messages name it. */
  index: number;
  kind: BallKind;
  x: number;
  y: number;
  z: number;
}

/** The ring of a basket. */
export interface Hoop {
  x: number;
  y: number;
  z: number;
  /** Unit vector from the board out over the court. */
  outX: number;
  outZ: number;
}

export const BALLS: Record<
  BallKind,
  { name: string; radius: number; bounce: number; drag: number; heavy: number }
> = {
  basketball: { name: 'Basketball', radius: 0.12, bounce: 0.72, drag: 0.999, heavy: 1 },
  beach: { name: 'Beach ball', radius: 0.24, bounce: 0.62, drag: 0.975, heavy: 0.45 },
};

export const BALL_REACH = 1.9;
/** A shot is aimed at a basket this near, and this close to where the player looks. */
const SHOT_REACH = 10;
const SHOT_ANGLE = 0.6;
const RIM = 0.23;
const GRAVITY = 9.8;
/** Balls nobody has touched for this long are put back. */
const FORGOTTEN = 120 * TICK_RATE;

const hoopCache = new Map<ZoneId, Hoop[]>();
export function hoopsIn(zone: ZoneId): Hoop[] {
  let hoops = hoopCache.get(zone);
  if (!hoops) {
    hoops = isOutdoors(zone)
      ? []
      : getInterior(zone)
          .furniture.filter(({ kind }) => kind === 'hoop')
          .map(({ x, y, z, turn }) => {
            const [rx, rz] = turnOffset(0, 1.2, turn);
            const [outX, outZ] = turnOffset(0, 1, turn);
            return { x: x + rx, y: y + 3.05, z: z + rz, outX, outZ };
          });
    hoopCache.set(zone, hoops);
  }
  return hoops;
}

/** The basket a player at a spot would shoot at, if there is one. */
export function targetHoop(zone: ZoneId, x: number, z: number, facing: number): Hoop | null {
  let best: Hoop | null = null;
  let least = Infinity;
  for (const hoop of hoopsIn(zone)) {
    const distance = distance2d(x, z, hoop.x, hoop.z);
    const off = Math.abs(wrapAngle(Math.atan2(-(hoop.x - x), -(hoop.z - z)) - facing));
    if (distance > SHOT_REACH || off > SHOT_ANGLE || distance + off * 4 >= least) continue;
    least = distance + off * 4;
    best = hoop;
  }
  return best;
}

const specs = new Map<ZoneId, BallSpec[]>();
/** Where the balls of a zone lie when nobody has played with them. */
export function ballsIn(zone: ZoneId): BallSpec[] {
  let list = specs.get(zone);
  if (!list) {
    const collision = createCollision(zone);
    const spots: [BallKind, number, number][] = [];
    if (isOutdoors(zone)) {
      const { spawn } = getZone(zone);
      spots.push(['beach', spawn[0] + 4, spawn[2] - 7]);
    } else
      // One ball a few metres in front of every basket.
      for (const { x, z, outX, outZ } of hoopsIn(zone))
        spots.push(['basketball', x + outX * 4 - outZ * 0.8, z + outZ * 4 + outX * 0.8]);
    list = spots
      .map(([kind, x, z]) => ({ kind, x, z, ground: collision.groundHeight(x, z, 60) }))
      .filter(({ x, z, ground }) => !collision.overlaps(x, ground, z, 0.4, 0.6))
      .map(({ kind, x, z, ground }, index) => ({
        index,
        kind,
        x,
        y: ground + BALLS[kind].radius,
        z,
      }));
    specs.set(zone, list);
  }
  return list;
}

/** Zones that have balls in them. */
export const BALL_ZONES: readonly ZoneId[] = [
  'kennesaw',
  'marietta',
  ...INTERIOR_IDS.filter((zone) => hoopsIn(zone).length > 0),
];

/** A player as the balls feel them. */
export interface Body {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
}

export class LooseBall {
  x: number;
  y: number;
  z: number;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Who carries it. */
  holder: string | null = null;
  /** Who threw it last, for as long as it may still score. */
  thrower: string | null = null;
  /** How far the last shot was from the basket. */
  shotFrom = 0;
  private touched = -Infinity;

  constructor(readonly spec: BallSpec) {
    this.x = spec.x;
    this.y = spec.y;
    this.z = spec.z;
  }

  get atRest(): boolean {
    return this.holder === null && this.vx === 0 && this.vy === 0 && this.vz === 0;
  }

  get home(): boolean {
    return distance2d(this.x, this.z, this.spec.x, this.spec.z) < 0.01;
  }

  take(id: string, tick: number): void {
    this.holder = id;
    this.thrower = null;
    this.touched = tick;
    this.vx = this.vy = this.vz = 0;
  }

  /** Lets go of it where it is. */
  drop(body?: Body, collision?: CollisionWorld): void {
    this.holder = null;
    this.vy = -0.1;
    if (body && collision) this.outOfWalls(body, collision);
  }

  /** Held out in front it can reach into a wall. Let go there, it would come out the other side. */
  private outOfWalls(body: Body, collision: CollisionWorld): void {
    const { radius } = BALLS[this.spec.kind];
    if (!collision.overlaps(this.x, this.y - radius, this.z, radius, radius * 2)) return;
    this.x = body.x;
    this.z = body.z;
  }

  /** Towards a basket when the thrower faces one, otherwise ahead in a low arc. */
  throwBy(body: Body, hoop: Hoop | null, tick: number, collision: CollisionWorld): void {
    this.holder = null;
    this.touched = tick;
    this.thrower = body.id;
    const [sin, cos] = [Math.sin(body.facing), Math.cos(body.facing)];
    this.x = body.x - sin * 0.45;
    this.y = body.y + 1.95;
    this.z = body.z - cos * 0.45;
    this.outOfWalls(body, collision);
    if (hoop) {
      this.shotFrom = distance2d(body.x, body.z, hoop.x, hoop.z);
      const [dx, dz] = [hoop.x - this.x, hoop.z - this.z];
      const distance = Math.hypot(dx, dz) || 0.01;
      // High enough to come down through the ring.
      const top = Math.max(hoop.y, this.y) + 0.55 + distance * 0.12;
      const up = Math.sqrt(2 * GRAVITY * (top - this.y));
      const time = up / GRAVITY + Math.sqrt((2 * (top - hoop.y)) / GRAVITY);
      const rng = createRng(hashString(`${body.id}:${tick}`));
      // Close and standing still goes in nearly always; far off or running seldom does.
      const wild = distance * 0.022 + Math.hypot(body.vx, body.vz) * 0.06;
      const miss = (): number => (rng() + rng() - 1) * wild;
      this.vx = (dx + miss()) / time;
      this.vz = (dz + miss()) / time;
      this.vy = up;
      return;
    }
    const { heavy } = BALLS[this.spec.kind];
    const speed = 5 + 2 * heavy;
    this.vx = body.vx * 0.6 - sin * speed;
    this.vz = body.vz * 0.6 - cos * speed;
    this.vy = 3.2;
  }

  /** Advances one tick. Returns who scored, if the ball went through a ring. */
  step(
    bodies: readonly Body[],
    collision: CollisionWorld,
    hoops: readonly Hoop[],
    tick: number,
  ): string | null {
    const { radius, bounce, drag, heavy } = BALLS[this.spec.kind];
    if (this.holder !== null) {
      const by = bodies.find(({ id }) => id === this.holder);
      if (!by) this.drop();
      else {
        this.x = by.x - Math.sin(by.facing) * 0.36;
        this.y = by.y + 1.12;
        this.z = by.z - Math.cos(by.facing) * 0.36;
        this.touched = tick;
        return null;
      }
    }
    for (const body of bodies) {
      const [dx, dz] = [this.x - body.x, this.z - body.z];
      const distance = Math.hypot(dx, dz);
      const reach = MOVEMENT.radius + radius;
      const speed = Math.hypot(body.vx, body.vz);
      if (distance > reach || speed < 0.3 || this.y > body.y + 1.7 || this.y < body.y - 0.3)
        continue;
      if (body.id === this.thrower && tick - this.touched < 12) continue;
      const [nx, nz] = distance > 0.01 ? [dx / distance, dz / distance] : [1, 0];
      const push = (speed * 1.15 + 0.5) / heavy ** 0.4;
      this.vx = (nx * 0.6 + (body.vx / speed) * 0.4) * push;
      this.vz = (nz * 0.6 + (body.vz / speed) * 0.4) * push;
      this.vy = Math.max(this.vy, speed * 0.25);
      this.touched = tick;
    }
    if (this.atRest) {
      if (!this.home && tick - this.touched > FORGOTTEN) {
        this.x = this.spec.x;
        this.y = this.spec.y;
        this.z = this.spec.z;
        this.thrower = null;
      }
      return null;
    }
    const before = this.y;
    const clear = (x: number, z: number): boolean =>
      !collision.overlaps(x, this.y - radius * 0.6, z, radius, radius * 1.6);
    this.vy -= GRAVITY * heavy * TICK_SECONDS;
    const nextX = this.x + this.vx * TICK_SECONDS;
    if (clear(nextX, this.z)) this.x = nextX;
    else this.vx *= -bounce;
    const nextZ = this.z + this.vz * TICK_SECONDS;
    if (clear(this.x, nextZ)) this.z = nextZ;
    else this.vz *= -bounce;
    this.y += this.vy * TICK_SECONDS;
    const scored = this.throughRing(hoops, before, radius, bounce);
    const ground = collision.groundHeight(this.x, this.z, this.y - radius) + radius;
    if (this.y < ground) {
      this.y = ground;
      this.vy = this.vy < -0.9 ? -this.vy * bounce : 0;
      this.vx *= 0.985;
      this.vz *= 0.985;
    }
    this.vx *= drag;
    this.vz *= drag;
    if (this.vy === 0 && Math.hypot(this.vx, this.vz) < 0.08) {
      this.vx = 0;
      this.vz = 0;
    }
    return scored;
  }

  /** The board behind each ring sends the ball back, and the ring counts it on the way down. */
  private throughRing(
    hoops: readonly Hoop[],
    before: number,
    radius: number,
    bounce: number,
  ): string | null {
    for (const hoop of hoops) {
      const [dx, dz] = [this.x - hoop.x, this.z - hoop.z];
      const out = dx * hoop.outX + dz * hoop.outZ;
      const side = dx * -hoop.outZ + dz * hoop.outX;
      if (Math.abs(out) > 0.6 || Math.abs(side) > 1) continue;
      const board = out + 0.265;
      if (board < radius && board > -0.2 && this.y > hoop.y - 0.15 && this.y < hoop.y + 0.95) {
        const into = this.vx * hoop.outX + this.vz * hoop.outZ;
        if (into < 0) {
          this.vx -= (1 + bounce) * into * hoop.outX;
          this.vz -= (1 + bounce) * into * hoop.outZ;
        }
        this.x += (radius - board) * hoop.outX;
        this.z += (radius - board) * hoop.outZ;
      }
      if (this.vy < 0 && before >= hoop.y && this.y < hoop.y) {
        const off = Math.hypot(this.x - hoop.x, this.z - hoop.z);
        if (off < RIM) {
          // The net slows it down and lets it fall straight.
          this.vx *= 0.25;
          this.vz *= 0.25;
          this.vy *= 0.6;
          const by = this.thrower;
          this.thrower = null;
          return by;
        }
        if (off < RIM + radius) {
          this.y = hoop.y;
          this.vy = -this.vy * 0.5;
          this.vx += ((this.x - hoop.x) / off) * 0.9;
          this.vz += ((this.z - hoop.z) / off) * 0.9;
        }
      }
    }
    return null;
  }
}
