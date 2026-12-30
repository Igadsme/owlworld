import { HOUR_MS, worldTime } from '../env/clock';
import { findRoute, floorAt, sampleRoute, type Route } from '../nav/route';
import type { ZoneId } from '../world/types';
import { getWalk, type Npc, type NpcActivity, type ScheduleSlot, type Spot } from './npcs';

/**
 * NPC motion is a pure function of the shared world clock. Every client and the server compute the
 * same answer, so a busy campus costs no bandwidth, nobody can get stuck, and off-screen NPCs cost
 * nothing at all.
 */
export interface NpcPose {
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  facing: number;
  motion: 'stand' | 'walk' | 'sit';
  activity: NpcActivity;
  /** Human-readable destination or current place. */
  place: string;
  seatId?: string;
}

const routes = new Map<string, Route>();

const keyOf = (spot: Spot): string =>
  `${spot.zone}:${spot.x.toFixed(2)},${spot.y.toFixed(1)},${spot.z.toFixed(2)}`;

export const walkKey = (from: Spot, to: Spot): string => `${keyOf(from)}>${keyOf(to)}`;

/** The walk between two spots: from the roster, or worked out once and kept. */
export function getLeg(from: Spot, to: Spot): Route {
  const key = walkKey(from, to);
  const known = routes.get(key) ?? getWalk(key);
  if (known) return known;
  const route = findLeg(from, to);
  routes.set(key, route);
  return route;
}

export function findLeg(from: Spot, to: Spot): Route {
  const at = (spot: Spot): Parameters<typeof findRoute>[0] => ({
    zone: spot.zone,
    x: spot.x,
    z: spot.z,
    floor: floorAt(spot.zone, spot.y),
  });
  const route = findRoute(at(from), at(to));
  if (!route) throw new Error(`No route for ${walkKey(from, to)}`);
  return route;
}

const slotStart = (slot: ScheduleSlot, hour: number): number =>
  hour >= slot.at ? hour - slot.at : hour + 24 - slot.at;

export function npcPose(npc: Npc, epochMs: number): NpcPose | null {
  const { hour } = worldTime(epochMs);
  const slots = npc.schedule;
  let index = slots.length - 1;
  for (let i = 0; i < slots.length; i += 1) if (hour >= slots[i].at) index = i;
  const slot = slots[index];
  const { spot, activity } = slot;
  const previous = slots.length > 1 ? slots[(index + slots.length - 1) % slots.length].spot : null;
  if (previous && previous !== spot) {
    const walked = ((slotStart(slot, hour) * HOUR_MS) / 1000) * npc.walkSpeed;
    const leg = getLeg(previous, spot);
    if (walked < leg.length)
      return { ...sampleRoute(leg, walked), motion: 'walk', activity, place: spot.place };
  }
  if (spot.pose === 'hidden') return null;
  return {
    zone: spot.zone,
    x: spot.x,
    y: spot.y,
    z: spot.z,
    facing: spot.facing,
    motion: spot.pose === 'sit' ? 'sit' : 'stand',
    activity,
    place: spot.place,
    ...(spot.seatId ? { seatId: spot.seatId } : {}),
  };
}
