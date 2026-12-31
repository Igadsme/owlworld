import type { Point } from '../world/types';
import type { Route, RouteLeg } from '../nav/route';
import type { Npc, ScheduleSlot, Spot } from './roster';

/**
 * The roster as it is stored. Every place is written once and named by its number, and walks are
 * whole centimetres from one corner to the next, which makes the file about a third of the size.
 */
type PackedLeg = [
  zone: number,
  floor: number,
  toFloor: number | null,
  cm: number,
  ...path: number[],
];
interface PackedSlot extends Omit<ScheduleSlot, 'spot' | 'other' | 'front'> {
  spot: number;
  other?: { spot: number; activity: ScheduleSlot['activity'] };
  front?: number;
}
type PackedNpc = Omit<Npc, 'schedule' | 'plans'> & {
  schedule: PackedSlot[];
  plans?: Partial<Record<keyof NonNullable<Npc['plans']>, PackedSlot[]>>;
};
export interface PackedRoster {
  zones: RouteLeg['zone'][];
  spots: Spot[];
  npcs: PackedNpc[];
  walks: [from: number, to: number, ...legs: PackedLeg[]][];
}

export interface Roster {
  npcs: Npc[];
  walks: { from: Spot; to: Spot; route: Route }[];
}

const keys = new WeakMap<Spot, string>();
/** Names a place by where it is, so that two seats with different names for one spot are the same. */
export function keyOf(spot: Spot): string {
  let key = keys.get(spot);
  if (key === undefined) {
    key = `${spot.zone}:${spot.x.toFixed(2)},${spot.y.toFixed(1)},${spot.z.toFixed(2)}`;
    keys.set(spot, key);
  }
  return key;
}
export const walkKey = (from: Spot, to: Spot): string => `${keyOf(from)}>${keyOf(to)}`;

const mapPlans = <A, B>(
  plans: Partial<Record<string, A[]>> | undefined,
  map: (slot: A) => B,
): { plans?: Partial<Record<string, B[]>> } =>
  (plans && {
    plans: Object.fromEntries(
      Object.entries(plans).map(([name, slots]) => [name, (slots ?? []).map(map)]),
    ),
  }) ||
  {};

export function packRoster({ npcs, walks }: Roster): PackedRoster {
  const spots: Spot[] = [];
  const zones: RouteLeg['zone'][] = [];
  const known = new Map<string, number>();
  const spotOf = (spot: Spot): number => {
    const key = JSON.stringify(spot);
    let index = known.get(key);
    if (index === undefined) {
      index = spots.push(spot) - 1;
      known.set(key, index);
    }
    return index;
  };
  const zoneOf = (zone: RouteLeg['zone']): number => {
    const index = zones.indexOf(zone);
    return index < 0 ? zones.push(zone) - 1 : index;
  };
  const slot = ({ spot, other, front, ...rest }: ScheduleSlot): PackedSlot => ({
    ...rest,
    spot: spotOf(spot),
    ...(other ? { other: { ...other, spot: spotOf(other.spot) } } : {}),
    ...(front ? { front: spotOf(front) } : {}),
  });
  const leg = ({ zone, floor, toFloor, length, points }: RouteLeg): PackedLeg => {
    let [px, pz] = [0, 0];
    const path = points.flatMap(([x, z]) => {
      const [cx, cz] = [Math.round(x * 100), Math.round(z * 100)];
      // Never minus nothing, which a file cannot hold.
      const step = [cx - px || 0, cz - pz || 0];
      [px, pz] = [cx, cz];
      return step;
    });
    return [zoneOf(zone), floor, toFloor ?? null, Math.round(length * 100), ...path];
  };
  return {
    npcs: npcs.map(({ schedule, plans, ...rest }) => ({
      ...rest,
      schedule: schedule.map(slot),
      ...mapPlans(plans, slot),
    })),
    walks: walks.map(({ from, to, route }) => [spotOf(from), spotOf(to), ...route.legs.map(leg)]),
    spots,
    zones,
  };
}

function unpackLeg(zones: RouteLeg['zone'][], packed: PackedLeg): RouteLeg {
  const [zone, floor, toFloor, cm, ...path] = packed;
  const points: Point[] = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < path.length; i += 2) {
    x += path[i];
    z += path[i + 1];
    points.push([x / 100, z / 100]);
  }
  return {
    zone: zones[zone],
    floor,
    points,
    length: cm / 100,
    ...(toFloor === null ? {} : { toFloor }),
  };
}

/** Everybody, and a way to look up walks. A walk is only unfolded when somebody goes that way. */
export function unpackRoster({ npcs, spots, walks, zones }: PackedRoster): {
  npcs: Npc[];
  walk: (from: Spot, to: Spot) => Route | undefined;
} {
  const slot = ({ spot, other, front, ...rest }: PackedSlot): ScheduleSlot => ({
    ...rest,
    spot: spots[spot],
    ...(other ? { other: { ...other, spot: spots[other.spot] } } : {}),
    ...(front === undefined ? {} : { front: spots[front] }),
  });
  const ways = new Map<string, PackedLeg[] | Route>();
  for (const [from, to, ...legs] of walks) ways.set(walkKey(spots[from], spots[to]), legs);
  return {
    npcs: npcs.map(({ schedule, plans, ...rest }) => ({
      ...rest,
      schedule: schedule.map(slot),
      ...mapPlans(plans, slot),
    })),
    walk: (from, to) => {
      const key = walkKey(from, to);
      const found = ways.get(key);
      if (!found || !Array.isArray(found)) return found;
      const legs = found.map((leg) => unpackLeg(zones, leg));
      const route = { legs, length: legs.reduce((sum, { length }) => sum + length, 0) };
      ways.set(key, route);
      return route;
    },
  };
}
