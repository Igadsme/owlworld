import { z } from 'zod';
import { CLASSES_NEEDED, courseKey, enrolledIn } from '../../shared/activities/classes';
import { isHeld, lessonsOn } from '../../shared/env/calendar';
import { DAY_MS, HOUR_MS, worldTime } from '../../shared/env/clock';
import { CLUBS, clubKey, EVENTS, hoursUntil } from '../../shared/env/events';

/** Something the player wrote into their calendar. It stays in this browser. */
export interface Note {
  id: string;
  title: string;
  /** World time it is about. */
  at: number;
}

const KEY = 'owlworld.planner.v1';
export const NOTE_LIMIT = 30;
/** Campus hours of warning, which is one real minute. */
export const NOTICE_HOURS = 0.5;

const notesSchema = z
  .array(z.strictObject({ id: z.string(), title: z.string().max(60), at: z.number() }))
  .max(NOTE_LIMIT);

export function readNotes(): Note[] {
  try {
    const stored = notesSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
    return stored.success ? stored.data : [];
  } catch {
    return [];
  }
}

export function writeNotes(notes: Note[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    // The calendar then lasts until the page closes.
  }
}

/** World time of an hour some days from now. */
export const momentOf = (now: number, ahead: number, hour: number): number =>
  (worldTime(now).day + ahead) * DAY_MS + hour * HOUR_MS;

export interface Reminder {
  /** The same thing on another day has another key, so nothing is announced twice. */
  key: string;
  title: string;
  body: string;
}

/** What begins within the next half hour of campus time: notes, classes, and club meetings. */
export function dueReminders(
  now: number,
  notes: readonly Note[],
  stats: Record<string, number>,
): Reminder[] {
  const soon = (start: number, held: (day: number) => boolean): number | null => {
    const left = hoursUntil(start, held, now);
    return left <= NOTICE_HOURS ? Math.round((now + left * HOUR_MS) / DAY_MS) : null;
  };
  const due: Reminder[] = notes
    .filter(({ at }) => at - now <= NOTICE_HOURS * HOUR_MS)
    .map(({ id, title }) => ({ key: id, title, body: 'From your calendar.' }));
  for (const course of enrolledIn(stats)) {
    const day = soon(course.start, (n) => lessonsOn(course.days, n));
    if (day !== null && stats[courseKey(course.id)] < CLASSES_NEEDED)
      due.push({
        key: `${course.id}:${day}`,
        title: `${course.name} starts soon`,
        body: course.place,
      });
  }
  for (const event of EVENTS) {
    const club = CLUBS.find(({ id }) => id === event.club);
    if (!club || stats[clubKey(club.id)] === undefined) continue;
    const day = soon(event.start, (n) => isHeld(event, n));
    if (day !== null)
      due.push({ key: `${event.id}:${day}`, title: `${club.name} meets soon`, body: event.place });
  }
  return due;
}
