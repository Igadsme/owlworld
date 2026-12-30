import type { Bounds } from '../core/movement';
import { PITCH } from '../world/anchors';
import type { CampusId } from '../world/types';
import { worldTime } from './clock';

export interface CampusEvent {
  id: string;
  name: string;
  blurb: string;
  place: string;
  campus: CampusId;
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
    blurb: 'Gentle yoga on the grass. Yawning encouraged.',
    place: 'Campus Green',
    campus: 'kennesaw',
    start: 7,
    end: 9,
    area: { minX: 66, maxX: 112, minZ: -28, maxZ: 18 },
    marker: [88, -6],
    reward: 15,
  },
  {
    id: 'midday-market',
    name: 'Midday Market',
    blurb: 'Club tables and snack carts on the plaza.',
    place: 'Campus Green plaza',
    campus: 'kennesaw',
    start: 11,
    end: 13.5,
    area: { minX: 8, maxX: 50, minZ: -26, maxZ: 16 },
    marker: [31.6, -5.6],
    reward: 15,
  },
  {
    id: 'pickup-game',
    name: 'Pickup Game',
    blurb: 'Both goals open. Bring your own ankles.',
    place: 'Marietta pitch',
    campus: 'marietta',
    start: 15,
    end: 17,
    area: {
      minX: PITCH.x - 34,
      maxX: PITCH.x + 34,
      minZ: PITCH.z - 24,
      maxZ: PITCH.z + 24,
    },
    marker: [PITCH.x, PITCH.z + 20],
    reward: 20,
  },
  {
    id: 'sunset-sessions',
    name: 'Sunset Sessions',
    blurb: 'Student bands at the gazebo, crowd on the terraces.',
    place: 'Legacy Gazebo',
    campus: 'kennesaw',
    start: 18,
    end: 20.5,
    area: { minX: -204, maxX: -158, minZ: -134, maxZ: -90 },
    marker: [-184, -112],
    reward: 25,
  },
  {
    id: 'stargazing',
    name: 'Stargazing Club',
    blurb: 'Blankets on the grass, one very old telescope.',
    place: 'New Alumni Field',
    campus: 'marietta',
    start: 21,
    end: 23.5,
    area: { minX: -96, maxX: -24, minZ: 34, maxZ: 96 },
    marker: [-60, 65],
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
