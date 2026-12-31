import { SEASON_DAYS, SEASONS, weekday } from './clock';

/**
 * The year on campus. It is as long as the four seasons, 32 campus days, so everybody sees an exam
 * week, a graduation, and a break within a day or two of real time. The dates are the game's own and
 * not those of any real university.
 */
export type Term = 'classes' | 'exams' | 'graduation' | 'break' | 'summer';

export const TERM_NAMES: Record<Term, string> = {
  classes: 'Classes are on',
  exams: 'Exam week',
  graduation: 'Graduation day',
  break: 'Holiday break',
  summer: 'Summer term',
};

/** One row a season, one entry a day. */
const YEAR: readonly Term[] = [
  ...Array<Term>(4).fill('classes'),
  ...Array<Term>(3).fill('exams'),
  'graduation',
  ...Array<Term>(8).fill('summer'),
  ...Array<Term>(6).fill('classes'),
  ...Array<Term>(2).fill('break'),
  ...Array<Term>(2).fill('exams'),
  'graduation',
  ...Array<Term>(3).fill('break'),
  ...Array<Term>(2).fill('classes'),
];
export const YEAR_DAYS = SEASON_DAYS * SEASONS.length;

export const termOf = (day: number): Term =>
  YEAR[((day % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS] ?? 'classes';

/** Days when something happens: these weekdays, or every day when there are none. */
export type Weekdays = readonly number[] | undefined;
const onWeekday = (days: Weekdays, day: number): boolean => days?.includes(weekday(day)) ?? true;

/** Lessons keep to their weekdays, and stop for graduation and the breaks. */
export const lessonsOn = (days: Weekdays, day: number): boolean =>
  onWeekday(days, day) && !['graduation', 'break'].includes(termOf(day));

export interface Recurring {
  /** Days of the week, 0 for Monday. Every day when left out. */
  days?: readonly number[];
  /** Only in these parts of the year. */
  terms?: readonly Term[];
}

/** What meets on a weekday belongs to the term, so clubs pause for exams and holidays. */
export function isHeld({ days, terms }: Recurring, day: number): boolean {
  const term = termOf(day);
  if (terms) return terms.includes(term) && onWeekday(days, day);
  return onWeekday(days, day) && (!days || term === 'classes' || term === 'summer');
}
