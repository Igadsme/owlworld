import type { Bounds } from '../core/movement';
import { PITCH } from '../world/anchors';
import type { CampusId, ZoneId } from '../world/types';
import { WEEKDAYS, weekday, worldTime } from './clock';

/** Student organizations anybody can join. All of them are invented. */
export const CLUBS = [
  {
    id: 'stargazing-club',
    name: 'Stargazing Club',
    blurb: 'Blankets, thermoses, and one very old telescope.',
  },
  {
    id: 'robotics-club',
    name: 'Robotics Club',
    blurb: 'We build small machines that fall over in new ways.',
  },
  {
    id: 'film-club',
    name: 'Film Club',
    blurb: 'One film a week, then a friendly argument about it.',
  },
  {
    id: 'trail-club',
    name: 'Trail Club',
    blurb: 'Early walks, good shoes, better snacks.',
  },
] as const;
export type ClubId = (typeof CLUBS)[number]['id'];
export const isClub = (id: string): id is ClubId => CLUBS.some((club) => club.id === id);
/** Where progress keeps that somebody is a member. */
export const clubKey = (id: ClubId): string => `club:${id}`;

export interface CampusEvent {
  id: string;
  name: string;
  blurb: string;
  place: string;
  campus: CampusId;
  start: number;
  end: number;
  /** Days of the week, 0 for Monday. Every day when left out. */
  days?: readonly number[];
  /** Where attendance counts, outdoors. */
  area?: Bounds;
  /** The building it is held in. Being anywhere inside counts. */
  indoors?: ZoneId;
  marker: [number, number];
  reward: number;
  /** Whose meeting it is. Members get double. */
  club?: ClubId;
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
    name: 'Stargazing',
    blurb: 'Blankets on the grass, one very old telescope.',
    place: 'New Alumni Field',
    campus: 'marietta',
    start: 21,
    end: 23.5,
    area: { minX: -96, maxX: -24, minZ: 34, maxZ: 96 },
    marker: [-60, 65],
    reward: 20,
    club: 'stargazing-club',
  },
  {
    id: 'career-fair',
    name: 'Career Fair',
    blurb: 'Every employer here is made up, and all of them have free pens.',
    place: 'Carmichael Student Center',
    campus: 'kennesaw',
    start: 10,
    end: 14,
    days: [2],
    indoors: 'kennesaw/carmichael-student-center',
    marker: [0, 0],
    reward: 25,
  },
  {
    id: 'study-circle',
    name: 'Study Circle',
    blurb: 'Bring what you are stuck on. Somebody here was stuck on it last week.',
    place: 'Sturgis Library',
    campus: 'kennesaw',
    start: 19,
    end: 21.5,
    days: [1, 3],
    indoors: 'kennesaw/sturgis-library',
    marker: [0, 0],
    reward: 15,
  },
  {
    id: 'open-gym',
    name: 'Open Gym Night',
    blurb: 'All courts open. Any level, any shoes that are not sandals.',
    place: 'Siegel Student Recreation Center',
    campus: 'kennesaw',
    start: 18,
    end: 20.5,
    days: [2, 4],
    indoors: 'kennesaw/siegel-recreation-center',
    marker: [0, 0],
    reward: 20,
  },
  {
    id: 'film-night',
    name: 'Film Club Screening',
    blurb: 'Tonight: something with subtitles and an unreasonable number of trains.',
    place: 'Social Sciences Building',
    campus: 'kennesaw',
    start: 19,
    end: 22,
    days: [4],
    indoors: 'kennesaw/social-sciences-building',
    marker: [0, 0],
    reward: 20,
    club: 'film-club',
  },
  {
    id: 'morning-ramble',
    name: 'Trail Club Ramble',
    blurb: 'A slow lap of the green before the day gets hot.',
    place: 'Campus Green',
    campus: 'kennesaw',
    start: 9,
    end: 11,
    days: [5],
    area: { minX: 66, maxX: 112, minZ: -28, maxZ: 18 },
    marker: [88, -6],
    reward: 20,
    club: 'trail-club',
  },
  {
    id: 'robot-night',
    name: 'Robotics Club Workshop',
    blurb: 'Bring batteries. Always bring batteries.',
    place: 'Engineering Technology Center',
    campus: 'marietta',
    start: 17,
    end: 19.5,
    days: [1],
    indoors: 'marietta/engineering-technology-center',
    marker: [0, 0],
    reward: 20,
    club: 'robotics-club',
  },
  {
    id: 'hackathon',
    name: 'Overnight Hackathon',
    blurb: 'One evening, one idea, no expectations. Pizza is a promise, not a guarantee.',
    place: 'Atrium Building',
    campus: 'marietta',
    start: 17,
    end: 22.5,
    days: [3],
    indoors: 'marietta/atrium-building',
    marker: [0, 0],
    reward: 30,
  },
  {
    id: 'commencement',
    name: 'Practice Commencement',
    blurb: 'Caps, gowns, and a rehearsal of throwing both. Everybody graduates.',
    place: 'Legacy Gazebo',
    campus: 'kennesaw',
    start: 10,
    end: 13,
    days: [6],
    area: { minX: -204, maxX: -158, minZ: -134, maxZ: -90 },
    marker: [-184, -112],
    reward: 30,
  },
];

export const meetsOn = (days: readonly number[] | undefined, day: number): boolean =>
  days?.includes(day) ?? true;

/** When it happens, in words: "Every day", or "Tuesday and Thursday". */
export const daysLabel = (days?: readonly number[]): string =>
  days ? days.map((day) => WEEKDAYS[day]).join(' and ') : 'Every day';

export function activeEvents(epochMs: number): CampusEvent[] {
  const { hour, day } = worldTime(epochMs);
  return EVENTS.filter(
    ({ start, end, days }) => hour >= start && hour < end && meetsOn(days, weekday(day)),
  );
}

/** Hours until something on these days at this hour next begins. */
export function hoursUntil(
  at: number,
  days: readonly number[] | undefined,
  epochMs: number,
): number {
  const { hour, day } = worldTime(epochMs);
  for (let ahead = 0; ahead <= 7; ahead += 1)
    if (meetsOn(days, weekday(day + ahead)) && ahead * 24 + at >= hour)
      return ahead * 24 + at - hour;
  return Infinity;
}

export function nextEvent(epochMs: number): { event: CampusEvent; inHours: number } {
  let best = { event: EVENTS[0], inHours: Infinity };
  for (const event of EVENTS) {
    const inHours = hoursUntil(event.start, event.days, epochMs);
    if (inHours < best.inHours) best = { event, inHours };
  }
  return best;
}
