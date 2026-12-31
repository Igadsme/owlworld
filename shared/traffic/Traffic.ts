import { clamp, distance2d } from '../core/math';
import type { VehicleSnapshot } from '../protocol/binary';
import type { CampusId } from '../world/types';
import type { Body } from './drive';
import {
  getFleet,
  lightAt,
  roadHeight,
  stopLine,
  type Fleet,
  type Stop,
  type Vehicle,
} from './fleet';
import { isCar, seatPlace, VEHICLES, type VehicleKind } from './kinds';
import { laneAt, laneLimit, type Lane } from './lanes';

/** What others can see of a vehicle besides where it is. Bits, sent as one byte. */
export const STATE = {
  doors: 1,
  braking: 2,
  left: 4,
  right: 8,
  horn: 16,
  occupied: 32,
  /** Which door of a car is open: on the right, or in the back. */
  doorRight: 64,
  doorBack: 128,
} as const;

/** How long the doors stay open at a stop, and how long everyone waits at a stop line. */
export const DWELL = 11;
const HALT = 1.1;
/** After this long without a rider or anyone near, a borrowed vehicle goes back to its place. */
const ABANDONED = 75;
const CLOSE_DOORS = 1.2;
/** A car's door stays open this long for somebody to get in or out, and the car waits. */
export const DOOR_TIME = 1.9;

export interface Moving extends Body {
  vehicle: Vehicle;
  speed: number;
  /** Distance along its lane, for vehicles that drive themselves. */
  s: number;
  doors: boolean;
  /** Seconds left at a stop or stop line. */
  dwell: number;
  /** Stop or stop line already served, so it is not served twice. */
  served: string | null;
  /** Seconds spent standing behind something that is not meant to be there. */
  blocked: number;
  /** Seconds during which other stuck vehicles are ignored, to untangle a knot. */
  pushing: number;
  braking: boolean;
  /** Angle of the front wheels under a player, left is positive. */
  wheel: number;
  /** Player ids by seat. */
  riders: (string | null)[];
  /** Seconds since the last rider left. */
  idle: number;
  /** Highest speed its player may drive right now. */
  cap: number;
  away: boolean;
  /** The door that is open for somebody, and for how many seconds more. */
  door: { seat: number; left: number } | null;
}

export interface Walker {
  x: number;
  y: number;
  z: number;
}

export interface Arrival {
  stop: string;
  /** Vehicle that comes next, and in how many seconds. */
  vehicle: number;
  seconds: number;
}

/** Stop lines for the lights along each lane: where, and whose. */
interface Line {
  s: number;
  yaw: number;
  signal: Fleet['signals'][number];
}

/** Everything on wheels on one campus. No clock and no network of its own. */
export class Traffic {
  readonly fleet: Fleet;
  readonly moving: Moving[];
  private readonly lines: Line[][];
  private wire: VehicleSnapshot[] | null = null;

  constructor(readonly campus: CampusId) {
    this.fleet = getFleet(campus);
    const { lanes, signals, vehicles } = this.fleet;
    this.lines = lanes.map((lane) =>
      signals.flatMap((signal) => {
        const s = stopLine(lane, signal);
        return s === null ? [] : [{ s, yaw: lane.yaw[s], signal }];
      }),
    );
    this.moving = vehicles.map((vehicle) => {
      const spec = VEHICLES[vehicle.kind];
      const start = vehicle.start ?? 0;
      const at =
        vehicle.lane === undefined
          ? (vehicle.home as { x: number; z: number; yaw: number })
          : laneAt(lanes[vehicle.lane], start);
      return {
        vehicle,
        kind: vehicle.kind,
        x: at.x,
        y: roadHeight(campus, at.x, at.z),
        z: at.z,
        yaw: at.yaw,
        speed: 0,
        s: start,
        doors: false,
        dwell: 0,
        served: null,
        blocked: 0,
        pushing: 0,
        braking: false,
        wheel: 0,
        riders: spec.seats.map(() => null),
        idle: 0,
        cap: Infinity,
        away: false,
        door: null,
      };
    });
  }

  get(index: number): Moving | undefined {
    return this.moving[index];
  }

  step(dt: number, now: number, people: readonly Walker[]): void {
    this.wire = null;
    for (const it of this.moving) {
      if (it.vehicle.lane === undefined) this.rest(it, dt, people);
      else this.cruise(it, dt, now, people);
    }
  }

  /** Borrowed vehicles: watch the way ahead for their driver, or go home when forgotten. */
  private rest(it: Moving, dt: number, people: readonly Walker[]): void {
    const { home } = it.vehicle;
    if (it.door && (it.door.left -= dt) <= 0) it.door = null;
    if (it.riders.some((rider) => rider !== null)) {
      it.idle = 0;
      const gap = this.ahead(it, people, 16, (d) => ({
        x: it.x - Math.sin(it.yaw) * d,
        z: it.z - Math.cos(it.yaw) * d,
      }));
      if (it.door) it.cap = 0;
      else it.cap = gap === Infinity ? Infinity : Math.sqrt(2 * 3 * Math.max(0, gap - 0.7));
      return;
    }
    it.speed = 0;
    it.braking = false;
    if (!it.away || !home) return;
    it.idle += dt;
    if (it.idle < ABANDONED || people.some((p) => distance2d(p.x, p.z, it.x, it.z) < 22)) return;
    if (this.moving.some((o) => o !== it && distance2d(o.x, o.z, home.x, home.z) < 1.1)) return;
    if (people.some((p) => distance2d(p.x, p.z, home.x, home.z) < 4)) return;
    it.x = home.x;
    it.z = home.z;
    it.yaw = home.yaw;
    it.y = roadHeight(this.campus, home.x, home.z);
    it.away = false;
    it.idle = 0;
  }

  /** Free metres in front of a vehicle along whatever line `place` describes. */
  private ahead(
    it: Moving,
    people: readonly Walker[],
    reach: number,
    place: (d: number) => { x: number; z: number },
  ): number {
    const spec = VEHICLES[it.kind];
    const front = spec.length / 2;
    const far = front + reach + 6;
    const walkers = people.filter(
      (p) => distance2d(p.x, p.z, it.x, it.z) < far && Math.abs(p.y - it.y) < 4,
    );
    const others = this.moving.filter(
      (o) =>
        o !== it &&
        (o.vehicle.lane === undefined || o.vehicle.lane !== it.vehicle.lane) &&
        !(it.pushing > 0 && o.blocked > 0) &&
        distance2d(o.x, o.z, it.x, it.z) < far + 6,
    );
    if (walkers.length === 0 && others.length === 0) return Infinity;
    for (let d = 0.4; d <= reach; d += 0.8) {
      const at = place(front + d);
      for (const p of walkers)
        if (distance2d(p.x, p.z, at.x, at.z) < spec.width / 2 + 0.6) return d;
      for (const o of others) {
        const body = VEHICLES[o.kind];
        const dx = at.x - o.x;
        const dz = at.z - o.z;
        const across = Math.abs(dx * Math.cos(o.yaw) - dz * Math.sin(o.yaw));
        const along = Math.abs(dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw));
        const spare = spec.width / 2 + 0.15;
        if (across < body.width / 2 + spare && along < body.length / 2 + spare) return d;
      }
    }
    return Infinity;
  }

  private cruise(it: Moving, dt: number, now: number, people: readonly Walker[]): void {
    const spec = VEHICLES[it.kind];
    const laneIndex = it.vehicle.lane as number;
    const lane = this.fleet.lanes[laneIndex];
    it.pushing = Math.max(0, it.pushing - dt);
    if (it.dwell > 0) {
      it.dwell -= dt;
      // Doors shut before the brakes come off, and never on somebody.
      if (it.doors && it.dwell < CLOSE_DOORS) {
        if (this.inDoorway(it, people)) it.dwell = CLOSE_DOORS + 0.6;
        else it.doors = false;
      }
      it.speed = 0;
      it.braking = true;
      return;
    }
    const front = spec.length / 2;
    let limit = Math.min(spec.speed.road, laneLimit(lane, it.s + it.speed * 0.4));
    if (it.kind !== 'shuttle') limit = laneLimit(lane, it.s + it.speed * 0.4);
    const brakeFor = (gap: number): void => {
      limit = Math.min(limit, Math.sqrt(2 * 1.5 * Math.max(0, gap)));
    };

    // Whoever drives in front on the same lane.
    let leader = Infinity;
    for (const o of this.moving) {
      if (o === it || o.vehicle.lane !== laneIndex) continue;
      const gap = this.along(lane, it.s, o.s) - front - VEHICLES[o.kind].length / 2;
      if (gap > -front) leader = Math.min(leader, gap);
    }
    brakeFor(leader - 2.6 - it.speed * 0.5);

    for (const line of this.lines[laneIndex]) {
      const gap = this.along(lane, it.s + front, line.s);
      if (gap > 60) continue;
      const light = lightAt(line.signal, line.yaw, now);
      // On yellow, whoever cannot stop calmly any more drives on.
      if (light === 'green' || (light === 'yellow' && gap < (it.speed * it.speed) / 5)) continue;
      brakeFor(gap - 0.6);
    }

    const pause = (id: string, at: number, seconds: number, doors: boolean): boolean => {
      const gap = this.along(lane, it.s, at);
      if (it.served === id) {
        if (gap > 12 && gap < lane.length - 12) it.served = null;
        return false;
      }
      if (gap > 60) return false;
      brakeFor(gap - 0.05);
      if (gap > 0.6 || it.speed > 0.6) return false;
      it.served = id;
      it.dwell = seconds;
      it.doors = doors;
      it.speed = 0;
      return true;
    };
    if (it.kind === 'shuttle')
      for (const stop of this.fleet.stops) if (pause(stop.id, stop.s, DWELL, true)) return;
    for (const [i, s] of this.fleet.halts[laneIndex].entries())
      if (pause(`halt:${i}`, (s - front + lane.length) % lane.length, HALT, false)) return;

    const reach = (it.speed * it.speed) / 3 + 5;
    const gap = this.ahead(it, people, reach, (d) => laneAt(lane, it.s + d));
    if (gap < Infinity) brakeFor(gap - 1.9);
    if (gap < 3.2 && it.speed < 0.3) {
      it.blocked += dt;
      // Two vehicles waiting for each other: the lower number goes first.
      if (it.blocked > 5 + (it.vehicle.index % 7)) it.pushing = 4;
      // Whoever stands in the road for half a minute gets nudged aside.
      if (it.blocked > 30) limit = Math.max(limit, 0.8);
    } else if (it.speed > 1) it.blocked = 0;

    const before = it.speed;
    it.speed =
      it.speed < limit
        ? Math.min(limit, it.speed + spec.acceleration * 0.7 * dt)
        : Math.max(limit, it.speed - spec.braking * 1.6 * dt);
    it.braking = it.speed < before - 0.01 || it.speed < 0.05;
    it.s += it.speed * dt;
    if (it.s >= lane.length) it.s -= lane.length;
    const at = laneAt(lane, it.s);
    it.x = at.x;
    it.z = at.z;
    it.y = roadHeight(this.campus, at.x, at.z);
    // A long body cuts the corner: it points from its rear axle to its front one.
    const nose = laneAt(lane, it.s + spec.wheelbase / 2);
    const tail = laneAt(lane, it.s - spec.wheelbase / 2);
    it.yaw =
      distance2d(nose.x, nose.z, tail.x, tail.z) < spec.wheelbase * 1.5
        ? Math.atan2(-(nose.x - tail.x), -(nose.z - tail.z))
        : at.yaw;
  }

  /** Metres from one place on a lane forward to another. */
  private along(lane: Lane, from: number, to: number): number {
    const gap = to - from;
    if (!lane.loop) return gap < 0 ? Infinity : gap;
    return ((gap % lane.length) + lane.length) % lane.length;
  }

  /** Both doors of a shuttle, on the kerb side. */
  doorsOf(it: Moving): { x: number; z: number }[] {
    const out = VEHICLES.shuttle.width / 2 + 0.55;
    return [3.95, 0.05].map((forward) => ({
      x: it.x + Math.cos(it.yaw) * out - Math.sin(it.yaw) * forward,
      z: it.z - Math.sin(it.yaw) * out - Math.cos(it.yaw) * forward,
    }));
  }

  private inDoorway(it: Moving, people: readonly Walker[]): boolean {
    return this.doorsOf(it).some((door) =>
      people.some((p) => distance2d(p.x, p.z, door.x, door.z) < 0.5),
    );
  }

  /** Every vehicle as it goes over the wire, worked out once however many players look. */
  seen(): readonly VehicleSnapshot[] {
    this.wire ??= this.moving.map((it) => ({
      index: it.vehicle.index,
      x: it.x,
      y: it.y,
      z: it.z,
      yaw: it.yaw,
      speed: it.speed,
      state: this.stateOf(it),
    }));
    return this.wire;
  }

  /** Bits for the wire. */
  stateOf(it: Moving): number {
    let bits = 0;
    if (it.doors || it.door) bits |= STATE.doors;
    if (it.door && it.door.seat % 2 === 1) bits |= STATE.doorRight;
    if (it.door && it.door.seat > 1) bits |= STATE.doorBack;
    if (it.braking) bits |= STATE.braking;
    if (it.riders.some((rider) => rider !== null)) bits |= STATE.occupied;
    if (it.blocked > 6 && it.blocked < 7) bits |= STATE.horn;
    const { lane: index } = it.vehicle;
    // Whoever turns the wheel far enough at street speed also signals.
    if (index === undefined && isCar(it.kind) && it.riders[0] !== null) {
      if (it.wheel > 0.16) bits |= STATE.left;
      if (it.wheel < -0.16) bits |= STATE.right;
    }
    if (index !== undefined && it.speed < 9) {
      const lane = this.fleet.lanes[index];
      const turn = laneAt(lane, it.s + 16).yaw - laneAt(lane, it.s + 2).yaw;
      const wrapped = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (wrapped > 0.9) bits |= STATE.left;
      if (wrapped < -0.9 || it.doors) bits |= STATE.right;
    }
    return bits;
  }

  /** Where somebody would have to stand to get in, and whether they may. */
  canBoard(it: Moving, x: number, y: number, z: number): boolean {
    if (Math.abs(y - it.y) > 2 || !it.riders.includes(null)) return false;
    if (it.kind === 'shuttle')
      return it.doors && this.doorsOf(it).some((door) => distance2d(x, z, door.x, door.z) < 2.6);
    if (it.vehicle.home === undefined || Math.abs(it.speed) > 1) return false;
    return distance2d(x, z, it.x, it.z) < VEHICLES[it.kind].length / 2 + 1.7;
  }

  /** Takes the first free seat. */
  board(it: Moving, player: string): number {
    this.wire = null;
    const seat = it.riders.indexOf(null);
    if (seat < 0) return -1;
    it.riders[seat] = player;
    this.openDoor(it, seat);
    it.away = it.vehicle.home !== undefined;
    return seat;
  }

  leave(it: Moving, player: string): void {
    this.wire = null;
    const seat = it.riders.indexOf(player);
    if (seat >= 0) this.openDoor(it, seat);
    it.riders = it.riders.map((rider) => (rider === player ? null : rider));
    if (it.vehicle.home && it.riders[0] === null) [it.speed, it.wheel] = [0, 0];
  }

  private openDoor(it: Moving, seat: number): void {
    if (isCar(it.kind)) [it.door, it.cap] = [{ seat, left: DOOR_TIME }, 0];
  }

  /** Follows whatever the player at the wheel did this tick. */
  steer(
    it: Moving,
    at: { x: number; y: number; z: number; yaw: number; speed: number; wheel: number },
  ): void {
    this.wire = null;
    it.braking = Math.abs(at.speed) < Math.abs(it.speed) - 0.05;
    it.x = at.x;
    it.y = at.y;
    it.z = at.z;
    it.yaw = at.yaw;
    it.speed = at.speed;
    it.wheel = at.wheel;
  }

  seatOf(it: Moving, seat: number): { x: number; y: number; z: number; facing: number } {
    return seatPlace(it.kind, seat, it);
  }

  nextStop(it: Moving): Stop | null {
    if (it.kind !== 'shuttle' || it.vehicle.lane === undefined) return null;
    const lane = this.fleet.lanes[it.vehicle.lane];
    let best: Stop | null = null;
    let least = Infinity;
    for (const stop of this.fleet.stops) {
      let gap = this.along(lane, it.s, stop.s);
      if (it.served === stop.id && !it.doors && (gap < 12 || gap > lane.length - 12))
        gap += lane.length;
      if (it.served === stop.id && it.doors) gap = 0;
      if (gap >= least) continue;
      least = gap;
      best = stop;
    }
    return best;
  }

  /** Next shuttle at every stop, from where the shuttles are now. */
  arrivals(): Arrival[] {
    const list: Arrival[] = [];
    const buses = this.moving.filter((it) => it.kind === 'shuttle');
    for (const stop of this.fleet.stops) {
      let best: Arrival | null = null;
      for (const bus of buses) {
        const lane = this.fleet.lanes[bus.vehicle.lane as number];
        let gap = this.along(lane, bus.s, stop.s);
        const here = bus.served === stop.id && (gap < 12 || gap > lane.length - 12);
        if (here) gap = bus.doors ? 0 : lane.length;
        const between = this.fleet.stops.filter(
          (other) => other !== stop && this.along(lane, bus.s, other.s) < gap,
        ).length;
        const seconds = here && bus.doors ? 0 : gap / 7.2 + between * (DWELL + 5) + bus.dwell;
        if (!best || seconds < best.seconds)
          best = { stop: stop.id, vehicle: bus.vehicle.index, seconds: Math.round(seconds) };
      }
      if (best) list.push(best);
    }
    return list;
  }
}

/** Speed as shown to a driver. */
export const milesPerHour = (speed: number): number => Math.round(clamp(speed, 0, 99) * 2.237);

export type { VehicleKind };
