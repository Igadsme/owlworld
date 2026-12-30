import type { CampusId, ZoneId } from '../world/types';

/**
 * Classes anybody can sign up for. The titles, times, and rooms are invented: this is not the
 * catalogue or the timetable of any real university.
 */
export interface Course {
  id: string;
  name: string;
  blurb: string;
  campus: CampusId;
  zone: ZoneId;
  place: string;
  /** Days of the week, 0 for Monday. */
  days: readonly number[];
  start: number;
  end: number;
}

export const COURSES: readonly Course[] = [
  {
    id: 'curious-questions',
    name: 'Curious Questions',
    blurb: 'Professor Okafor asks. Nobody is safe, everybody learns.',
    campus: 'kennesaw',
    zone: 'kennesaw/kennesaw-hall',
    place: 'Kennesaw Hall',
    days: [0, 2, 4],
    start: 10.5,
    end: 12,
  },
  {
    id: 'pond-biology',
    name: 'Biology of Small Ponds',
    blurb: 'Everything interesting is under a leaf.',
    campus: 'kennesaw',
    zone: 'kennesaw/science-building',
    place: 'Science Building',
    days: [1, 3],
    start: 9,
    end: 10.5,
  },
  {
    id: 'cities',
    name: 'How Cities Work',
    blurb: 'Buses, bakeries, and why every street bends where it does.',
    campus: 'kennesaw',
    zone: 'kennesaw/social-sciences-building',
    place: 'Social Sciences Building',
    days: [0, 2],
    start: 14.5,
    end: 16,
  },
  {
    id: 'short-stories',
    name: 'Writing Short Stories',
    blurb: 'Beginning, middle, and a surprise.',
    campus: 'kennesaw',
    zone: 'kennesaw/english-building',
    place: 'English Building',
    days: [1, 3],
    start: 13,
    end: 14.5,
  },
  {
    id: 'bridges',
    name: 'Bridges That Stand Up',
    blurb: 'And a week on the ones that did not.',
    campus: 'marietta',
    zone: 'marietta/engineering-technology-center',
    place: 'Engineering Technology Center',
    days: [0, 2, 4],
    start: 9,
    end: 10.5,
  },
  {
    id: 'first-programs',
    name: 'First Programs',
    blurb: 'Hello, world. Then hello, bug.',
    campus: 'marietta',
    zone: 'marietta/atrium-building',
    place: 'Atrium Building',
    days: [1, 3],
    start: 10.5,
    end: 12,
  },
];

/** Hours when classes begin. The paths are busiest just before. */
export const PERIODS = [9, 10.5, 13, 14.5, 16] as const;
/** Classes attended before a course counts as finished. */
export const CLASSES_NEEDED = 3;
export const MAX_COURSES = 3;
/** Seated seconds that count as having been there. */
export const CLASS_SECONDS = 30;

export const getCourse = (id: string): Course | undefined =>
  COURSES.find((course) => course.id === id);
/** Where progress keeps how many classes of a course somebody went to. */
export const courseKey = (id: string): string => `course:${id}`;
export const enrolledIn = (stats: Record<string, number>): Course[] =>
  COURSES.filter(({ id }) => stats[courseKey(id)] !== undefined);
