import { isHeld, lessonsOn, termOf } from '../env/calendar';
import { DAY_MS, HOUR_MS, isFoul, worldTime } from '../env/clock';
import { findRoute, floorAt, sampleRoute, type Route } from '../nav/route';
import type { ZoneId } from '../world/types';
import { keyOf, walkKey } from './pack';
import { LINE_GAP } from './line';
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

/** The walk between two spots: from the roster, or worked out once and kept. */
export function getLeg(from: Spot, to: Spot): Route {
  const planned = getWalk(from, to);
  if (planned) return planned;
  const key = walkKey(from, to);
  const known = routes.get(key);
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

/** A slot as it turns out on one day, given the date and the weather. */
export interface Outcome {
  spot: Spot;
  activity: NpcActivity;
  /** When they set off. */
  from: number;
}

const LESSONS: readonly NpcActivity[] = ['in class', 'teaching', 'taking an exam'];

function outcomeOf(slot: ScheduleSlot, from: number): Outcome {
  const { spot, activity, other, days, dry } = slot;
  if (!other) return { spot, activity, from };
  const { day } = worldTime(from);
  const on = !days || (LESSONS.includes(activity) ? lessonsOn(days, day) : isHeld({ days }, day));
  return on && !(dry && isFoul(from)) ? { spot, activity, from } : { ...other, from };
}

/** What somebody does on a day of the year, or null while they are away. */
export function planOn(npc: Npc, day: number): ScheduleSlot[] | null {
  const term = termOf(day);
  if (npc.away?.includes(term)) return null;
  return (term === 'classes' || term === 'summer' ? null : npc.plans?.[term]) ?? npc.schedule;
}

/** Where everybody's day begins and ends, whatever the date. */
export const homeOf = ({ schedule }: Npc): ScheduleSlot => schedule[schedule.length - 1];

/** How long somebody takes to close up when the line moves, in milliseconds. */
const STEP_MS = 900;
/** Moving up in a line: how far somebody has come since they joined it. */
function movedUp(moves: number[], day: number, arrived: number, now: number): [number, boolean] {
  let places = 0;
  let free = arrived;
  for (const hour of moves) {
    const begins = Math.max(free, day * DAY_MS + hour * HOUR_MS);
    if (now < begins) break;
    free = begins + STEP_MS;
    if (now < free) return [places + (now - begins) / STEP_MS, true];
    places += 1;
  }
  return [places, false];
}

export function npcPose(npc: Npc, epochMs: number): NpcPose | null {
  const { hour, day } = worldTime(epochMs);
  const now = planOn(npc, day);
  // Before the first slot of the day, yesterday's last one is still going on.
  const early = !now || hour < now[0].at;
  const today = early ? day - 1 : day;
  const slots = early ? planOn(npc, day - 1) : now;
  if (!slots) return null;
  let index = slots.length - 1;
  if (!early) for (let i = 0; i < slots.length; i += 1) if (hour >= slots[i].at) index = i;
  const slot = slots[index];
  const { spot, activity, from } = outcomeOf(slot, today * DAY_MS + slot.at * HOUR_MS);
  let arrived = from;
  if (npc.schedule.length > 1 || slots.length > 1) {
    const before = index > 0 ? slots[index - 1] : homeOf(npc);
    const previous = outcomeOf(
      before,
      (index > 0 ? today : today - 1) * DAY_MS + before.at * HOUR_MS,
    );
    const start = before.front ?? previous.spot;
    if (keyOf(start) !== keyOf(spot)) {
      const speed = slot.due
        ? getLeg(start, spot).length / (((slot.due - slot.at) * HOUR_MS) / 1000)
        : npc.walkSpeed * paceOf(slot, from);
      const walked = ((epochMs - from) / 1000) * speed;
      const leg = getLeg(start, spot);
      if (walked < leg.length)
        // Added to the sample, not copied from it, so that its height stays unasked for.
        return Object.assign(sampleRoute(leg, walked), {
          motion: 'walk' as const,
          activity,
          place: spot.place,
        });
      arrived += (leg.length / speed) * 1000;
    }
  }
  if (spot.pose === 'hidden') return null;
  const [places, stepping] = slot.moves ? movedUp(slot.moves, today, arrived, epochMs) : [0, false];
  const ahead = places * LINE_GAP;
  return {
    zone: spot.zone,
    x: spot.x - Math.sin(spot.facing) * ahead,
    y: spot.y,
    z: spot.z - Math.cos(spot.facing) * ahead,
    facing: spot.facing,
    motion: stepping ? 'walk' : spot.pose === 'sit' ? 'sit' : 'stand',
    activity,
    place: spot.place,
    ...(spot.seatId ? { seatId: spot.seatId } : {}),
  };
}

/** People who are late hurry, and so does everyone who sets off in the rain. */
export const paceOf = (slot: ScheduleSlot, from: number): number =>
  (slot.hurry ?? 1) * (isFoul(from) ? 1.2 : 1);
