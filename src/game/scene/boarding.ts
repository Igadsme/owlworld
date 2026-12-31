import { clamp, lerp, lerpAngle, smoothstep } from '../../../shared/core/math';
import { isCar, seatPlace, VEHICLES, type VehicleKind } from '../../../shared/traffic/kinds';
import type { ClipName } from '../character/poses';

/**
 * Getting in and out. The server puts somebody into their seat, or beside the vehicle, at once; here
 * that is only what the picture shows. The way in between is walked in the vehicle's own frame, so
 * it also holds when a shuttle pulls away while somebody is still looking for their seat.
 */
export interface Placed {
  x: number;
  y: number;
  z: number;
  facing: number;
  clip: ClipName;
  speed: number;
}

export interface Riding {
  index: number;
  kind: VehicleKind;
  seat: number;
}

interface Frame {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Metres right, up, and forward of the vehicle. */
type Spot = readonly [right: number, up: number, forward: number];

interface Leg {
  to: Spot;
  seconds: number;
  /** Turned this far from the way the vehicle points. */
  facing: number;
  clip: ClipName | null;
}

const PACE = 1.5;
/** The floor of the shuttle. */
const FLOOR = 0.56;
const AISLE = 0.02;
const apart = (a: Spot, b: Spot): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** From where somebody stands to a seat. Read backwards it is the way out. */
export function wayIn(kind: VehicleKind, seat: number, from: Spot): Leg[] {
  const { seats, width } = VEHICLES[kind];
  const place = seats[seat] ?? seats[0];
  const up = kind === 'scooter' ? place.up : place.up - 0.46;
  const rest: Spot = [place.right, up, place.forward];
  const turn = place.turn ?? 0;
  const walk = (a: Spot, b: Spot): Leg => ({
    to: b,
    seconds: apart(a, b) / PACE,
    facing: Math.atan2(-(b[0] - a[0]), b[2] - a[2]),
    clip: 'walking',
  });
  if (kind === 'shuttle') {
    const door = Math.abs(from[2] - 3.95) < Math.abs(from[2] - 0.05) ? 3.95 : 0.05;
    const stops: Spot[] = [
      [width / 2 + 0.35, 0, door],
      [width / 2 - 0.3, FLOOR, door],
      [AISLE, FLOOR, door],
      [AISLE, FLOOR, place.forward + 0.25],
    ];
    const legs = stops.map((to, i) => walk(i ? stops[i - 1] : from, to));
    return [...legs, { to: rest, seconds: 0.7, facing: turn, clip: null }];
  }
  if (!isCar(kind)) return [{ to: rest, seconds: 0.45, facing: turn, clip: null }];
  const side = Math.sign(place.right);
  const beside: Spot = [side * (width / 2 + 0.3), 0, place.forward - 0.15];
  // Backs towards the seat, then down and in.
  return [
    { ...walk(from, beside), seconds: 0.55 },
    { to: beside, seconds: 0.2, facing: turn - side * 0.9, clip: 'idle' },
    { to: rest, seconds: 0.75, facing: turn, clip: null },
  ];
}

interface Trip {
  ride: Riding;
  legs: Leg[];
  from: Spot;
  fromFacing: number;
  t: number;
  out: boolean;
}

interface Memory {
  last: Placed;
  ride: Riding | null;
  trip: Trip | null;
}

const local = (at: Placed, frame: Frame): Spot => {
  const [dx, dz] = [at.x - frame.x, at.z - frame.z];
  const [sin, cos] = [Math.sin(frame.yaw), Math.cos(frame.yaw)];
  return [dx * cos - dz * sin, at.y - frame.y, -dx * sin - dz * cos];
};

/** Remembers who sat where, and shows the way between standing and sitting. */
export class Boarding {
  private readonly known = new Map<string, Memory>();

  /** Where to draw somebody. `frame` tells where a vehicle is now. */
  show(
    id: string,
    at: Placed,
    ride: Riding | null,
    frame: (index: number) => Frame | null | undefined,
    dt: number,
  ): Placed {
    const memory = this.known.get(id);
    if (!memory) {
      this.known.set(id, { last: at, ride, trip: null });
      return at;
    }
    const before = memory.ride;
    const changed = before?.index !== ride?.index || before?.seat !== ride?.seat;
    if (changed) {
      const which = ride ?? before!;
      const place = frame(which.index);
      const close = place && Math.hypot(place.x - at.x, place.z - at.z) < 9;
      memory.trip = null;
      if (close && !(ride && before)) {
        const person = ride ? memory.last : at;
        const spot = local(person, place);
        // Whoever was brought here from far away simply sits.
        if (Math.hypot(spot[0], spot[2]) < VEHICLES[which.kind].length / 2 + 3)
          memory.trip = {
            ride: which,
            legs: wayIn(which.kind, which.seat, spot),
            from: spot,
            fromFacing: person.facing - place.yaw,
            t: 0,
            out: !ride,
          };
      }
      memory.ride = ride;
    }
    memory.last = at;
    const { trip } = memory;
    if (!trip) return at;
    trip.t += dt;
    const place = frame(trip.ride.index);
    const shown = place && this.along(trip, place, at);
    if (!shown) memory.trip = null;
    return shown ?? at;
  }

  private along(trip: Trip, frame: Frame, at: Placed): Placed | null {
    const { legs, out } = trip;
    const total = legs.reduce((sum, { seconds }) => sum + seconds, 0);
    // On the way out nobody stands before the door has opened.
    let t = out ? total - Math.max(0, trip.t - 0.3) : trip.t;
    if (out ? t <= 0 : t >= total) return null;
    // Whoever walks away from the vehicle is not held back by a picture.
    if (out && at.speed > 0.6 && t < total * 0.5) return null;
    let [from, turned] = [trip.from, trip.fromFacing];
    for (const leg of legs) {
      if (t > leg.seconds) {
        t -= leg.seconds;
        [from, turned] = [leg.to, leg.facing];
        continue;
      }
      const share = clamp(t / Math.max(0.01, leg.seconds), 0, 1);
      const eased = leg.clip === 'walking' ? share : smoothstep(0, 1, share);
      const spot = from.map((v, i) => lerp(v, leg.to[i], eased));
      const turn = leg.clip === 'walking' ? Math.min(1, t / 0.25) : eased;
      const back = out && leg.clip === 'walking' ? Math.PI : 0;
      const [sin, cos] = [Math.sin(frame.yaw), Math.cos(frame.yaw)];
      const sat = trip.ride.kind === 'bike' ? 'cycling' : 'driving';
      const seated = trip.ride.kind === 'scooter' ? 'scooting' : sat;
      return {
        x: frame.x + cos * spot[0] - sin * spot[2],
        y: frame.y + spot[1],
        z: frame.z - sin * spot[0] - cos * spot[2],
        facing: frame.yaw + lerpAngle(turned, leg.facing, turn) + back,
        clip: leg.clip ?? (share < 0.3 ? 'idle' : out ? seated : at.clip),
        speed: leg.clip === 'walking' ? PACE : 0,
      };
    }
    return null;
  }

  /** Whether somebody is on their way in or out. */
  moving(id: string): boolean {
    return Boolean(this.known.get(id)?.trip);
  }

  forget(id: string): void {
    this.known.delete(id);
  }

  clear(): void {
    this.known.clear();
  }
}

/** Which seat somebody at a place is in. */
export function seatAt(
  vehicles: Iterable<{ index: number; kind: VehicleKind; at: Frame }>,
  x: number,
  y: number,
  z: number,
): Riding | null {
  let best: Riding | null = null;
  let least = 0.75;
  for (const { index, kind, at } of vehicles) {
    if (Math.hypot(at.x - x, at.z - z) > VEHICLES[kind].length / 2 + 0.5) continue;
    VEHICLES[kind].seats.forEach((_, seat) => {
      const place = seatPlace(kind, seat, at);
      const away = Math.hypot(place.x - x, place.y - y, place.z - z);
      if (away < least) [best, least] = [{ index, kind, seat }, away];
    });
  }
  return best;
}
