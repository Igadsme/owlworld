import type { BuildingProgram } from '../manifest';
import type { FloorFinish, RoomKind } from './types';

export interface RoomSpec {
  kind: RoomKind;
  /** Metres along the corridor. */
  width: number;
  name: string;
}

export interface Program {
  /** Distance between corridors, which sets how deep rooms are. */
  spacing: number;
  /** One corridor behind the front rooms, everything else is hall. */
  hall?: boolean;
  /** Hall buildings are one tall floor. */
  height?: number;
  maxFloors?: number;
  /** Rooms placed first, nearest the entrance, then the list that repeats. */
  ground: { first: RoomSpec[]; then: RoomSpec[] };
  upper?: { first: RoomSpec[]; then: RoomSpec[] };
}

const room = (kind: RoomKind, width: number, name = ''): RoomSpec => ({ kind, width, name });

export const ROOM_NAMES: Record<RoomKind, string> = {
  corridor: 'Corridor',
  lobby: 'Lobby',
  core: 'Stairs and lift',
  classroom: 'Classroom',
  lecture: 'Lecture room',
  'computer-lab': 'Computer lab',
  'science-lab': 'Teaching lab',
  workshop: 'Workshop',
  studio: 'Studio',
  office: 'Office',
  meeting: 'Meeting room',
  reception: 'Reception',
  lounge: 'Lounge',
  reading: 'Reading room',
  stacks: 'Stacks',
  'study-room': 'Study room',
  servery: 'Food hall',
  dining: 'Dining room',
  cafe: 'Cafe',
  bookstore: 'Bookstore',
  games: 'Game room',
  restroom: 'Restroom',
  court: 'Court',
  fitness: 'Fitness floor',
  climbing: 'Climbing wall',
  exercise: 'Exercise studio',
  lockers: 'Locker room',
  arena: 'Arena floor',
  theatre: 'Concert hall',
  rehearsal: 'Rehearsal room',
  gallery: 'Gallery',
  bedroom: 'Private room',
  'sample-room': 'Show room',
  kitchen: 'Shared kitchen',
  laundry: 'Laundry',
  storage: 'Storage',
};

/** Kinds without walls towards the corridor. */
export const OPEN_ROOMS = new Set<RoomKind>([
  'corridor',
  'lobby',
  'core',
  'lounge',
  'reading',
  'stacks',
  'servery',
  'dining',
  'cafe',
  'games',
  'reception',
]);
export const LOCKED_ROOMS = new Set<RoomKind>(['bedroom', 'storage']);

export const FINISHES: Record<RoomKind, FloorFinish> = {
  corridor: 'tile',
  lobby: 'tile',
  core: 'tile',
  classroom: 'carpet',
  lecture: 'carpet',
  'computer-lab': 'carpet',
  'science-lab': 'tile',
  workshop: 'concrete',
  studio: 'concrete',
  office: 'carpet',
  meeting: 'carpet',
  reception: 'carpet',
  lounge: 'carpet',
  reading: 'carpet',
  stacks: 'carpet',
  'study-room': 'carpet',
  servery: 'tile',
  dining: 'wood',
  cafe: 'wood',
  bookstore: 'wood',
  games: 'carpet',
  restroom: 'tile',
  court: 'court',
  fitness: 'rubber',
  climbing: 'rubber',
  exercise: 'wood',
  lockers: 'tile',
  arena: 'court',
  theatre: 'carpet',
  rehearsal: 'wood',
  gallery: 'wood',
  bedroom: 'carpet',
  'sample-room': 'carpet',
  kitchen: 'tile',
  laundry: 'tile',
  storage: 'concrete',
};

const teaching = (first: RoomSpec[], then: RoomSpec[]): Program => ({
  spacing: 20,
  ground: { first: [...first, room('restroom', 6), room('lounge', 7)], then },
  upper: { first: [room('restroom', 6), room('study-room', 5)], then },
});

export const PROGRAMS: Record<Exclude<BuildingProgram, 'none'>, Program> = {
  library: {
    spacing: 21,
    ground: {
      first: [
        room('reading', 14),
        room('stacks', 12),
        room('computer-lab', 11, 'Computer commons'),
        room('restroom', 6),
        room('cafe', 9),
      ],
      then: [room('stacks', 12), room('reading', 12), room('study-room', 5)],
    },
    upper: {
      first: [room('reading', 14, 'Quiet reading room'), room('restroom', 6)],
      then: [
        room('stacks', 14),
        room('study-room', 5),
        room('reading', 12, 'Quiet reading room'),
        room('stacks', 10),
        room('study-room', 5),
      ],
    },
  },
  'student-center': {
    spacing: 22,
    ground: {
      first: [
        room('lounge', 12, 'Main lounge'),
        room('bookstore', 15),
        room('servery', 16),
        room('dining', 14, 'Food court'),
        room('games', 13),
        room('restroom', 6),
      ],
      then: [room('dining', 12, 'Food court'), room('lounge', 10), room('meeting', 8)],
    },
    upper: {
      first: [room('lounge', 12), room('restroom', 6), room('meeting', 9)],
      then: [
        room('meeting', 8),
        room('lounge', 10),
        room('office', 5, 'Student organisation office'),
        room('games', 12),
        room('meeting', 11, 'Event room'),
      ],
    },
  },
  dining: {
    spacing: 24,
    maxFloors: 2,
    ground: {
      first: [room('servery', 16), room('dining', 16), room('servery', 14), room('restroom', 6)],
      then: [room('dining', 16)],
    },
    upper: { first: [room('dining', 16), room('restroom', 6)], then: [room('dining', 14)] },
  },
  academic: teaching(
    [room('classroom', 11), room('office', 4.6, 'Department office')],
    [room('classroom', 10), room('lecture', 13), room('office', 4), room('office', 4)],
  ),
  computing: teaching(
    [room('computer-lab', 13), room('office', 4.6, 'Department office')],
    [room('computer-lab', 11), room('classroom', 10), room('office', 4), room('meeting', 7)],
  ),
  science: teaching(
    [room('science-lab', 12), room('office', 4.6, 'Department office')],
    [room('science-lab', 12), room('classroom', 10), room('office', 4), room('storage', 4)],
  ),
  engineering: teaching(
    [room('workshop', 14, 'Maker space'), room('office', 4.6, 'Department office')],
    [room('workshop', 13), room('computer-lab', 11), room('classroom', 10), room('office', 4)],
  ),
  studio: teaching(
    [room('studio', 14), room('office', 4.6, 'Department office')],
    [room('studio', 13), room('classroom', 10), room('office', 4), room('meeting', 7)],
  ),
  performance: {
    spacing: 0,
    hall: true,
    height: 9,
    ground: {
      first: [
        room('theatre', 36),
        room('restroom', 6),
        room('lounge', 8, 'Foyer'),
        room('rehearsal', 11),
      ],
      then: [room('rehearsal', 9), room('office', 4), room('storage', 5)],
    },
  },
  gallery: {
    spacing: 20,
    height: 5,
    maxFloors: 1,
    ground: { first: [room('gallery', 16), room('restroom', 6)], then: [room('gallery', 14)] },
  },
  recreation: {
    spacing: 38,
    height: 9,
    maxFloors: 1,
    ground: {
      first: [
        room('fitness', 26),
        room('court', 32, 'Basketball court'),
        room('climbing', 14),
        room('exercise', 14),
        room('lockers', 10),
        room('restroom', 6),
      ],
      then: [room('court', 32, 'Volleyball court'), room('exercise', 14), room('fitness', 22)],
    },
  },
  gym: {
    spacing: 0,
    hall: true,
    height: 8,
    ground: {
      first: [room('court', 34, 'Main court'), room('lockers', 9), room('restroom', 6)],
      then: [room('fitness', 14), room('exercise', 12), room('office', 5)],
    },
  },
  arena: {
    spacing: 0,
    hall: true,
    height: 12,
    ground: {
      first: [room('arena', 60), room('restroom', 7), room('cafe', 10, 'Concessions')],
      then: [room('restroom', 7), room('cafe', 9, 'Concessions'), room('office', 5)],
    },
  },
  residence: {
    spacing: 14,
    ground: {
      first: [
        room('lounge', 9, 'Common room'),
        room('sample-room', 5.5),
        room('laundry', 5),
        room('kitchen', 7),
      ],
      then: [room('bedroom', 4)],
    },
    upper: { first: [room('lounge', 7, 'Floor lounge')], then: [room('bedroom', 4)] },
  },
  office: {
    spacing: 16,
    ground: {
      first: [room('reception', 7), room('meeting', 6), room('restroom', 4)],
      then: [room('office', 4)],
    },
    upper: { first: [room('meeting', 7), room('restroom', 4)], then: [room('office', 4)] },
  },
};
