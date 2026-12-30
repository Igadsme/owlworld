import { distance2d, hashString } from '../core/math';
import { CLUBS, clubKey } from '../env/events';
import { buildingOf, campusOf, getPlaces, type Place } from '../world/campus';
import type { ZoneId } from '../world/types';
import type { Npc } from './npcs';
import type { NpcPose } from './routine';

/** How somebody talks. It never changes, so people stay recognisable. */
export const TEMPERS = ['cheerful', 'dry', 'shy', 'earnest'] as const;
export type Temper = (typeof TEMPERS)[number];
export const temperOf = (id: string): Temper =>
  TEMPERS[hashString(`temper:${id}`) % TEMPERS.length];

/** The player, as far as the person they talk to can know. */
export interface Listener {
  name: string;
  zone: ZoneId;
  x: number;
  z: number;
  stats: Record<string, number>;
}

/** Where a player's own progress keeps whom they have met. */
export const metKey = (npc: string): string => `met:${npc}`;
const MOST_DAYS = 999;
/** One number holds how many days they have talked and which day was the last. */
export const meetAgain = (held: number | undefined, day: number): number => {
  if (held === undefined) return day * 1000 + 1;
  if (Math.floor(held / 1000) === day) return held;
  return day * 1000 + Math.min(MOST_DAYS, (held % 1000) + 1);
};
export const daysKnown = (held: number | undefined): number => (held ?? 0) % 1000;

const FIRST: Record<Temper, string> = {
  cheerful: 'Hi! I do not think we have met.',
  dry: 'Oh. A person.',
  shy: 'Um, hi.',
  earnest: 'Hello there, good to meet you.',
};
const AGAIN: Record<Temper, (name: string) => string> = {
  cheerful: (name) => `${name}! Good to see you again.`,
  dry: (name) => `${name} again. We must stop meeting like this.`,
  shy: (name) => `Oh, hi ${name}.`,
  earnest: (name) => `Hello ${name}, how have you been?`,
};
const FRIEND: Record<Temper, (name: string) => string> = {
  cheerful: (name) => `There you are, ${name}! My favourite face on campus.`,
  dry: (name) => `${name}. Fine, I admit it, I was hoping you would turn up.`,
  shy: (name) => `Hi ${name}! I saved you some news, actually.`,
  earnest: (name) => `${name}, my friend. It is always good to run into you.`,
};

export function greeting(npc: Npc, listener: Listener): string {
  const days = daysKnown(listener.stats[metKey(npc.id)]);
  const temper = temperOf(npc.id);
  if (days <= 1) return FIRST[temper];
  return (days < 4 ? AGAIN : FRIEND)[temper](listener.name);
}

/** A club the two have in common. */
export function sharedClub(npc: Npc, { stats }: Listener): string | undefined {
  const theirs = CLUBS[hashString(`club:${npc.id}`) % CLUBS.length];
  // Not everybody is in a club.
  if (hashString(`joins:${npc.id}`) % 5 > 1) return undefined;
  return stats[clubKey(theirs.id)] === undefined ? undefined : theirs.name;
}

/** Where people most often ask the way to, on each campus. */
const ASKED = [/Library$/, /Dining Hall$/, /Student Center$/, /Recreation/, /Clinic$|Stadium$/];

export function askedPlaces(zone: ZoneId): Place[] {
  const all = getPlaces(campusOf(zone));
  return ASKED.flatMap((name) => all.find((place) => name.test(place.name)) ?? []).slice(0, 4);
}

const WINDS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];
/** Streets and buildings are in the way, so nobody walks in a straight line. */
const DETOUR = 1.3;
const STRIDE = 1.9;

/** Directions the way people give them: which way, how far, and what it is next to. */
export function wayTo(place: Place, from: Listener): string {
  const door = buildingOf(from.zone)?.door;
  const [x, z] = door ? [door.x, door.z] : [from.x, from.z];
  const [dx, dz] = [place.goal[0] - x, place.goal[1] - z];
  const away = distance2d(place.goal[0], place.goal[1], x, z);
  if (away < 30) return `${place.name}? You are practically standing in it. Right over there.`;
  const wind = WINDS[Math.round((Math.atan2(dx, -dz) / (Math.PI * 2)) * 8 + 8) % 8];
  const minutes = Math.max(1, Math.round((away * DETOUR) / STRIDE / 60));
  const near = getPlaces(place.campus)
    .filter((other) => other !== place && other.category !== 'outdoors')
    .map((other) => ({ other, gap: distance2d(other.x, other.z, place.x, place.z) }))
    .sort((a, b) => a.gap - b.gap)[0];
  const start = door
    ? `Out the front door, then ${wind}`
    : `${wind[0].toUpperCase()}${wind.slice(1)} from here`;
  const time = `about ${minutes} minute${minutes === 1 ? '' : 's'} on foot`;
  return `${start}, ${time}. It is close to ${near.other.name}. I will put it on your map.`;
}

/** What somebody could be asked to put into their own words. It names nobody. */
export interface Moment {
  temper: Temper;
  title: string;
  activity: string;
  place: string;
  hour: number;
  weather: string;
  /** What they say when nobody writes them a line. */
  scripted: string;
}

export const momentFor = (
  npc: Npc,
  pose: NpcPose,
  hour: number,
  weather: string,
  scripted: string,
): Moment => ({
  temper: temperOf(npc.id),
  title: npc.title,
  activity: pose.activity,
  place: pose.place,
  hour: Math.floor(hour),
  weather,
  scripted,
});
