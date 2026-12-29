import { HOUR_MS, worldTime } from '../env/clock';
import { getNavGrid, pathLength, samplePath, type Point } from '../nav/grid';
import { campusExit, INTERIORS } from '../world/interiors';
import type { ZoneId } from '../world/types';
import type { Npc, NpcActivity, ScheduleSlot, Spot } from './npcs';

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

interface LegSegment {
  zone: ZoneId;
  points: Point[];
  length: number;
}

interface Leg {
  segments: LegSegment[];
  length: number;
}

const legs = new Map<string, Leg>();

const keyOf = (spot: Spot): string => `${spot.zone}:${spot.x.toFixed(2)},${spot.z.toFixed(2)}`;

function segment(zone: ZoneId, from: Point, to: Point): LegSegment {
  const route = getNavGrid(zone).findPath(from, to) ?? [from, to];
  // The spot itself (a chair) may not be walkable, so the last step onto it is added explicitly.
  const points: Point[] = [from, ...route, to].filter(
    (point, i, all) =>
      i === 0 || Math.abs(point[0] - all[i - 1][0]) + Math.abs(point[1] - all[i - 1][1]) > 0.01,
  );
  if (points.length === 1) points.push(to);
  return { zone, points, length: pathLength(points) };
}

function doorway(zone: Exclude<ZoneId, 'campus'>): { inside: Point; outside: Point } {
  const exit = campusExit(zone).position;
  return { inside: INTERIORS[zone].entry, outside: [exit[0], exit[2]] };
}

export function getLeg(from: Spot, to: Spot): Leg {
  const key = `${keyOf(from)}>${keyOf(to)}`;
  const cached = legs.get(key);
  if (cached) return cached;
  const start: Point = [from.x, from.z];
  const end: Point = [to.x, to.z];
  const segments: LegSegment[] = [];
  if (from.zone === to.zone) segments.push(segment(from.zone, start, end));
  else {
    let outsideStart = start;
    if (from.zone !== 'campus') {
      const door = doorway(from.zone);
      segments.push(segment(from.zone, start, door.inside));
      outsideStart = door.outside;
    }
    if (to.zone === 'campus') segments.push(segment('campus', outsideStart, end));
    else {
      const door = doorway(to.zone);
      segments.push(segment('campus', outsideStart, door.outside));
      segments.push(segment(to.zone, door.inside, end));
    }
  }
  const leg = { segments, length: segments.reduce((total, part) => total + part.length, 0) };
  legs.set(key, leg);
  return leg;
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
    if (walked < leg.length) {
      let remaining = walked;
      for (const part of leg.segments) {
        if (remaining <= part.length) {
          const at = samplePath(part.points, remaining);
          return { zone: part.zone, ...at, y: 0, motion: 'walk', activity, place: spot.place };
        }
        remaining -= part.length;
      }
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
