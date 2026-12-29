import type { Bounds } from '../core/movement';
import { worldTime } from './clock';

export interface CampusEvent {
  id: string;
  name: string;
  blurb: string;
  place: string;
  start: number;
  end: number;
  /** Where attendance counts. */
  area: Bounds;
  marker: [number, number];
  reward: number;
}

export const EVENTS: CampusEvent[] = [
  {
    id: 'sunrise-stretch',
    name: 'Sunrise Stretch',
    blurb: 'Gentle yoga by the gazebo. Yawning encouraged.',
    place: 'Campus Green',
    start: 7,
    end: 9,
    area: { minX: 10, maxX: 36, minZ: 18, maxZ: 42 },
    marker: [16, 34],
    reward: 15,
  },
  {
    id: 'midday-market',
    name: 'Midday Market',
    blurb: 'Club tables and snack carts around the fountain.',
    place: 'Campus Green',
    start: 11,
    end: 13.5,
    area: { minX: -16, maxX: 16, minZ: -6, maxZ: 28 },
    marker: [0, 20],
    reward: 15,
  },
  {
    id: 'pickup-game',
    name: 'Pickup Game',
    blurb: 'Both goals open. Bring your own ankles.',
    place: 'Northside Pitch',
    start: 15,
    end: 17,
    area: { minX: 38, maxX: 102, minZ: -112, maxZ: -70 },
    marker: [70, -78],
    reward: 20,
  },
  {
    id: 'sunset-sessions',
    name: 'Sunset Sessions',
    blurb: 'Student bands on the amphitheater stage.',
    place: 'Echo Amphitheater',
    start: 18,
    end: 20.5,
    area: { minX: 94, maxX: 130, minZ: -61, maxZ: -23 },
    marker: [104, -42],
    reward: 25,
  },
  {
    id: 'stargazing',
    name: 'Stargazing Club',
    blurb: 'Blankets on the green, one very old telescope.',
    place: 'Campus Green',
    start: 21,
    end: 23.5,
    area: { minX: -36, maxX: 0, minZ: 12, maxZ: 42 },
    marker: [-16, 28],
    reward: 20,
  },
];

export function activeEvents(epochMs: number): CampusEvent[] {
  const { hour } = worldTime(epochMs);
  return EVENTS.filter((event) => hour >= event.start && hour < event.end);
}

export function nextEvent(epochMs: number): { event: CampusEvent; inHours: number } {
  const { hour } = worldTime(epochMs);
  let best = { event: EVENTS[0], inHours: Infinity };
  for (const event of EVENTS) {
    const inHours = (event.start - hour + 24) % 24;
    if (inHours < best.inHours) best = { event, inHours };
  }
  return best;
}
