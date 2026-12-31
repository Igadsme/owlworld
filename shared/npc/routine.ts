import { DAY_MS, HOUR_MS, isFoul, weekday, worldTime } from '../env/clock';
import { meetsOn } from '../env/events';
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

/** A slot as it turns out on one day, given the weekday and the weather. */
export interface Outcome {
  spot: Spot;
  activity: NpcActivity;
  /** When they set off. */
  from: number;
}

function outcomeOf(slot: ScheduleSlot, from: number): Outcome {
  const { spot, activity, other, days, dry } = slot;
  const changed = other && (!meetsOn(days, weekday(worldTime(from).day)) || (dry && isFoul(from)));
  return changed ? { ...other, from } : { spot, activity, from };
}

export function npcPose(npc: Npc, epochMs: number): NpcPose | null {
  const { hour, day } = worldTime(epochMs);
  const slots = npc.schedule;
  let index = slots.length - 1;
  for (let i = 0; i < slots.length; i += 1) if (hour >= slots[i].at) index = i;
  const slot = slots[index];
  // Before the first slot of the day, yesterday's last one is still going on.
  const today = hour >= slots[0].at ? day : day - 1;
  const { spot, activity, from } = outcomeOf(slot, today * DAY_MS + slot.at * HOUR_MS);
  if (slots.length > 1) {
    const before = slots[(index + slots.length - 1) % slots.length];
    const previous = outcomeOf(
      before,
      (index > 0 ? today : today - 1) * DAY_MS + before.at * HOUR_MS,
    );
    if (previous.spot !== spot) {
      const speed = npc.walkSpeed * paceOf(slot, from);
      const walked = ((epochMs - from) / 1000) * speed;
      const leg = getLeg(previous.spot, spot);
      if (walked < leg.length)
        // Added to the sample, not copied from it, so that its height stays unasked for.
        return Object.assign(sampleRoute(leg, walked), {
          motion: 'walk' as const,
          activity,
          place: spot.place,
        });
    }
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

/** People who are late hurry, and so does everyone who sets off in the rain. */
export const paceOf = (slot: ScheduleSlot, from: number): number =>
  (slot.hurry ?? 1) * (isFoul(from) ? 1.2 : 1);
