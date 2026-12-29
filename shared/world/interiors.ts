import { boxAt, type BoxCollider, type Surface } from '../core/collision';
import { BUILDINGS, CAMPUS_BOUNDS, doorPoint, SIDE_FACING } from './campus';
import { furnitureSpec, type FurnitureKind } from './furniture';
import type { Interactable, MinigameId, Zone, ZoneId } from './types';

export type InteriorId = Exclude<ZoneId, 'campus'>;

export interface Furniture {
  kind: FurnitureKind;
  x: number;
  z: number;
  /** Quarter turns counter-clockwise. Turn 0 faces south (+Z). */
  turn: number;
  y: number;
  /** Overrides the generic interactable for this piece. */
  interact?: Partial<Interactable> & Pick<Interactable, 'kind' | 'label' | 'prompt'>;
  seatTag?: string;
}

export interface WallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface InteriorDoor {
  id: string;
  x: number;
  z: number;
  /** Axis the wall runs along. */
  axis: 'x' | 'z';
  label: string;
}

export interface Stairs {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  /** Height at the minimum edge and at the maximum edge. */
  y0: number;
  y1: number;
}

export interface Interior {
  id: InteriorId;
  name: string;
  width: number;
  depth: number;
  height: number;
  wall: string;
  accent: string;
  floor: 'wood' | 'tile' | 'carpet' | 'rubber';
  floorColor: string;
  /** Interior partitions after door gaps have been removed. */
  walls: WallSegment[];
  partitionHeight: number;
  doors: InteriorDoor[];
  furniture: Furniture[];
  slabs: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[];
  rails: WallSegment[];
  railY: number;
  stairs: Stairs[];
  rooms: { name: string; x: number; z: number }[];
  /** Entrance point just inside the front door. */
  entry: [number, number];
}

export const WALL_THICKNESS = 0.2;
export const DOOR_WIDTH = 1.5;

class InteriorBuilder {
  readonly interior: Interior;

  constructor(
    base: Pick<
      Interior,
      'id' | 'name' | 'width' | 'depth' | 'height' | 'wall' | 'accent' | 'floor' | 'floorColor'
    > & { partitionHeight?: number },
  ) {
    this.interior = {
      partitionHeight: Math.min(base.height, 4),
      ...base,
      walls: [],
      doors: [],
      furniture: [],
      slabs: [],
      rails: [],
      railY: 4,
      stairs: [],
      rooms: [],
      entry: [0, base.depth / 2 - 1.6],
    };
  }

  /** Adds a partition, cutting a door gap at each offset along it. `open` gaps have no door leaf. */
  wall(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    gaps: { at: number; label: string; open?: boolean }[] = [],
  ): this {
    const axis = z1 === z2 ? 'x' : 'z';
    const start = axis === 'x' ? Math.min(x1, x2) : Math.min(z1, z2);
    const end = axis === 'x' ? Math.max(x1, x2) : Math.max(z1, z2);
    const fixed = axis === 'x' ? z1 : x1;
    let cursor = start;
    const push = (from: number, to: number): void => {
      if (to - from < 0.05) return;
      this.interior.walls.push(
        axis === 'x'
          ? { x1: from, z1: fixed, x2: to, z2: fixed }
          : { x1: fixed, z1: from, x2: fixed, z2: to },
      );
    };
    for (const gap of [...gaps].sort((a, b) => a.at - b.at)) {
      push(cursor, gap.at - DOOR_WIDTH / 2);
      cursor = gap.at + DOOR_WIDTH / 2;
      if (!gap.open)
        this.interior.doors.push({
          id: `door:${this.interior.id}:${this.interior.doors.length}`,
          x: axis === 'x' ? gap.at : fixed,
          z: axis === 'x' ? fixed : gap.at,
          axis,
          label: gap.label,
        });
    }
    push(cursor, end);
    return this;
  }

  put(
    kind: FurnitureKind,
    x: number,
    z: number,
    turn = 0,
    extra: Partial<Omit<Furniture, 'kind' | 'x' | 'z' | 'turn'>> = {},
  ): this {
    this.interior.furniture.push({ kind, x, z, turn, y: 0, ...extra });
    return this;
  }

  /** A table ringed by chairs that face it. */
  tableSet(x: number, z: number, seats: 2 | 4, seatTag: string, y = 0): this {
    this.put('round-table', x, z, 0, { y });
    this.put('chair', x - 0.95, z, 1, { seatTag, y }).put('chair', x + 0.95, z, 3, { seatTag, y });
    if (seats === 4)
      this.put('chair', x, z - 0.95, 0, { seatTag, y }).put('chair', x, z + 0.95, 2, {
        seatTag,
        y,
      });
    return this;
  }

  longTable(x: number, z: number, seatTag: string, y = 0): this {
    return this.put('long-table', x, z, 0, { y })
      .put('bench', x, z - 0.85, 0, { seatTag, y })
      .put('bench', x, z + 0.85, 2, { seatTag, y });
  }

  workstation(x: number, z: number, turn: number, minigame: MinigameId, label = 'Computer'): this {
    const away = turn === 0 ? 1 : -1;
    return this.put('computer-desk', x, z, turn, {
      interact: { kind: 'computer', label, prompt: 'Log in', minigame, tag: 'computer' },
    }).put('chair', x, z + 0.72 * away, turn === 0 ? 2 : 0, { seatTag: 'computer' });
  }

  room(name: string, x: number, z: number): this {
    this.interior.rooms.push({ name, x, z });
    return this;
  }

  slab(minX: number, maxX: number, minZ: number, maxZ: number, y: number): this {
    this.interior.slabs.push({ minX, maxX, minZ, maxZ, y });
    return this;
  }

  rail(x1: number, z1: number, x2: number, z2: number): this {
    this.interior.rails.push({ x1, z1, x2, z2 });
    return this;
  }

  stair(stairs: Stairs): this {
    this.interior.stairs.push(stairs);
    return this;
  }
}

function unionInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'union',
    name: 'Student Union',
    width: 34,
    depth: 26,
    height: 8,
    wall: '#f2e5cd',
    accent: '#2f6f73',
    floor: 'wood',
    floorColor: '#c99b68',
  });
  b.slab(-17, 17, -13, -5, 4)
    .rail(-17, -5, 11.5, -5)
    .stair({ minX: 12, maxX: 14.4, minZ: -5, maxZ: 3, axis: 'z', y0: 4, y1: 0 });
  b.put('counter', 0, 4.5, 0, {
    interact: {
      kind: 'station',
      label: 'Info desk',
      prompt: 'Ask for a campus map',
      tag: 'info-desk',
      text: 'The student worker slides a folded map across the counter. Press M any time to open it.',
    },
  })
    .put('plant', -2.4, 4.6)
    .put('plant', 2.4, 4.6)
    .put('notice-board', -6, 12.8, 2, {
      interact: { kind: 'board', label: 'Club noticeboard', prompt: 'Read' },
    });
  for (const x of [-12, -5.5]) {
    b.put('rug-round', x, 1)
      .put('sofa', x, -1, 0, { seatTag: 'lounge' })
      .put('armchair', x - 2, 1.2, 1, { seatTag: 'lounge' })
      .put('armchair', x + 2, 1.2, 3, { seatTag: 'lounge' })
      .put('coffee-table', x, 1);
  }
  b.put('piano', -15.9, 6.5, 1, {
    interact: {
      kind: 'station',
      label: 'Upright piano',
      prompt: 'Play a tune',
      tag: 'piano',
      text: 'You play the four chords everyone knows. Two people hum along.',
    },
  }).put('stool', -15, 6.5, 3);
  b.put('pool-table', -11, 8.5)
    .put('arcade', 16.4, 5.6, 3, {
      interact: {
        kind: 'station',
        label: 'Arcade cabinet',
        prompt: 'Play',
        tag: 'arcade',
        text: 'GALACTIC HOOT. High score: 999,990 by somebody called MOM.',
      },
    })
    .put('arcade', 16.4, 7, 3)
    .put('vending', 16.4, 9.2, 3, {
      interact: { kind: 'food', label: 'Vending machine', prompt: 'Get a snack', item: 'chips' },
    });
  for (const x of [5, 9.4]) for (const z of [-1.4, 9.2]) b.tableSet(x, z, 4, 'lounge');
  b.put('food-counter', -9, -11.9, 0, {
    interact: { kind: 'food', label: 'Smoothie bar', prompt: 'Order', item: 'smoothie' },
  });
  for (const x of [-1, 4.5, 10]) b.tableSet(x, -9.4, 4, 'lounge');
  b.put('tv', 2, -12.8).put('painting', -14, -12.8).put('painting', 13.8, -12.8);
  // Mezzanine
  for (const x of [-14, -8]) {
    b.put('beanbag', x - 1.2, -9.4, 1, { y: 4, seatTag: 'lounge' })
      .put('beanbag', x + 1.2, -9.4, 3, { y: 4, seatTag: 'lounge' })
      .put('low-shelf', x, -12.6, 0, { y: 4 });
  }
  for (const x of [0, 6]) b.tableSet(x, -9, 4, 'lounge', 4);
  b.put('plant', 16.4, -12.4, 0, { y: 4 });
  return b.room('Main lounge', -8, 1).room('Food corner', 4, -9).room('Mezzanine', 0, -9).interior;
}

function libraryInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'library',
    name: 'Lantern Library',
    width: 38,
    depth: 26,
    height: 8.5,
    wall: '#ead9bd',
    accent: '#a5523d',
    floor: 'carpet',
    floorColor: '#7d9a8c',
  });
  b.slab(-19, 19, -13, -6, 4)
    .rail(-13.5, -6, 19, -6)
    .stair({ minX: -16.6, maxX: -14.2, minZ: -6, maxZ: 2, axis: 'z', y0: 4, y1: 0 });
  b.put('counter', 5.5, 8.6, 3, {
    interact: {
      kind: 'station',
      label: 'Circulation desk',
      prompt: 'Check out a book',
      tag: 'checkout',
      item: 'library-book',
      text: 'Stamped and yours for two weeks. "The Secret Life of Owls," third edition.',
    },
  })
    .put('low-shelf', 8.4, 11.2)
    .put('plant', -3.4, 12.2)
    .put('plant', 3.4, 12.2);
  for (const x of [-8, -3, 2, 7, 12]) for (const z of [-11, -8.4]) b.put('bookshelf', x, z, 0);
  for (const z of [-3.4, 0.6])
    for (const x of [-9, -3, 3]) b.longTable(x, z, 'study').put('floor-lamp', x + 2.1, z, 0);
  for (const x of [9.5, 12, 14.5]) {
    b.workstation(x, -1.6, 0, 'focus', 'Study station');
    b.workstation(x, 3.4, 2, 'focus', 'Study station');
  }
  for (const [x, z] of [
    [-16, 6],
    [-11, 6],
  ])
    b.put('rug-round', x, z + 1)
      .put('armchair', x - 1.1, z, 1, { seatTag: 'study' })
      .put('armchair', x + 1.1, z, 3, { seatTag: 'study' })
      .put('floor-lamp', x, z - 1.2)
      .put('low-shelf', x, z + 5.2, 2);
  b.put('bookshelf', 18.6, 7, 3).put('bookshelf', 18.6, 10, 3);
  for (const x of [-9, -4, 1, 6, 11, 16]) b.put('bookshelf', x, -12.6, 0, { y: 4 });
  for (const x of [-6, 0, 6, 12])
    b.put('armchair', x - 1, -8.6, 1, { y: 4, seatTag: 'study' })
      .put('armchair', x + 1, -8.6, 3, { y: 4, seatTag: 'study' })
      .put('coffee-table', x, -8.6, 1, { y: 4 });
  b.put('notice-board', -7, 12.8, 2, {
    interact: {
      kind: 'sign',
      label: 'Library notices',
      prompt: 'Read',
      text: 'Whisper zone. Study groups on the mezzanine. Log in at a study station to run a focus session.',
    },
  });
  return b.room('Reading room', -3, -1).room('Stacks', 2, -9.7).room('Mezzanine', 3, -9).interior;
}

function foundersInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'founders',
    name: 'Founders Hall',
    width: 32,
    depth: 22,
    height: 4,
    wall: '#efe1c6',
    accent: '#9c4a38',
    floor: 'wood',
    floorColor: '#b98755',
  });
  b.wall(-16, 4, 16, 4, [
    { at: -9, label: 'Room 101' },
    { at: 4, label: 'Room 102' },
    { at: 13, label: 'Faculty office' },
  ])
    .wall(-2, -11, -2, 4)
    .wall(9, -11, 9, 4);
  b.put('whiteboard', -9, -10.8)
    .put('lectern', -5.6, -8.8, 0, {
      interact: {
        kind: 'station',
        label: 'Pop quiz podium',
        prompt: 'Take the quiz',
        minigame: 'quiz',
        tag: 'quiz',
      },
    })
    .put('desk', -9, -8.6);
  for (const z of [-5.6, -3.3, -1]) {
    for (const x of [-13.6, -11.3, -9, -6.7, -4.4])
      b.put('student-desk', x, z).put('chair', x, z + 0.72, 2, { seatTag: 'classroom' });
  }
  b.put('whiteboard', 3.5, -10.8).put('desk', 3.5, -8.6);
  for (const z of [-5.4, -2.2]) for (const x of [0.6, 6]) b.tableSet(x, z, 4, 'classroom');
  b.put('desk', 13, -5.5, 0)
    .put('chair', 13, -6.4, 0, { seatTag: 'office' })
    .put('armchair', 11.2, -1.6, 1)
    .put('bookshelf', 13, -10.6)
    .put('plant', 15.3, 3.2)
    .put('painting', 15.8, -4, 3);
  for (const x of [-13, -5, 9]) b.put('bench', x, 10.4, 2);
  b.put('locker', -15.6, 7.5, 1)
    .put('plant', 2.6, 10.4)
    .put('notice-board', -2, 4.2, 0, {
      interact: {
        kind: 'sign',
        label: 'Department board',
        prompt: 'Read',
        text: 'Room 101: Intro to Everything. Daily pop quiz at the podium, four questions, one owl sticker.',
      },
    });
  return b
    .room('Room 101', -9, -4)
    .room('Room 102', 3.5, -4)
    .room('Faculty office', 13, -4)
    .room('Hallway', 0, 7).interior;
}

function innovationInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'innovation',
    name: 'Innovation Lab',
    width: 32,
    depth: 22,
    height: 4.4,
    wall: '#e6ebea',
    accent: '#e08a3c',
    floor: 'tile',
    floorColor: '#a9b7ba',
  });
  b.wall(-16, 5, 16, 5, [
    { at: -7, label: 'Computer lab' },
    { at: 9, label: 'Maker space' },
  ]).wall(3, -11, 3, 5);
  for (const z of [-8, -4.2, -0.4])
    for (const x of [-13.4, -10.8, -8.2, -5.6, -3]) b.workstation(x, z, 0, 'debug', 'Lab computer');
  b.put('whiteboard', -7, -10.8).put('server-rack', 1.9, -9.8, 3).put('server-rack', 1.9, -8.8, 3);
  for (const z of [-6.6, -2.4]) for (const x of [7, 11.6]) b.put('workbench', x, z);
  for (const z of [-5.4, -1.2]) for (const x of [6.4, 7.6, 11, 12.2]) b.put('stool', x, z, 2);
  b.put('printer', 15.4, -9, 3, {
    interact: {
      kind: 'inspect',
      label: '3D printer',
      prompt: 'Watch it print',
      tag: 'printer',
      text: 'It is printing a tiny owl. Estimated time remaining: eleven hours.',
    },
  })
    .put('printer', 15.4, -7.6, 3)
    .put('server-rack', 4, -10.2)
    .put('low-shelf', 9, -10.6);
  b.put('counter', -12, 9.6, 2).put('plant', -15.2, 6).put('plant', 15.2, 10);
  b.put('sofa', 9, 9.9, 2, { seatTag: 'lounge' })
    .put('coffee-table', 9, 8.4)
    .put('vending', 14.8, 6, 0, {
      interact: { kind: 'food', label: 'Vending machine', prompt: 'Get a snack', item: 'chips' },
    })
    .put('tv', 1, 5.2, 0);
  return b.room('Computer lab', -7, -3).room('Maker space', 9.5, -3).room('Lobby', 0, 8).interior;
}

function diningInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'dining',
    name: 'The Nest Dining Hall',
    width: 34,
    depth: 24,
    height: 5.4,
    wall: '#f6e6c6',
    accent: '#4f7f52',
    floor: 'tile',
    floorColor: '#d9b98c',
  });
  b.wall(-17, -8.6, 17, -8.6, [{ at: 13.5, label: 'Kitchen' }]);
  const meals: [number, string, string, string][] = [
    [-11, 'Pasta bar', 'pasta', 'Fill a plate'],
    [-5, 'Grill', 'burger', 'Order'],
    [1, 'Salad bar', 'salad', 'Build a salad'],
    [7, 'Dessert case', 'pie', 'Take a slice'],
  ];
  for (const [x, label, item, prompt] of meals)
    b.put('food-counter', x, -7.4, 0, {
      interact: { kind: 'food', label, prompt, item, tag: 'meal' },
    });
  for (const z of [-3.4, 0.2, 3.8]) for (const x of [-11, -6, -1]) b.longTable(x, z, 'dining');
  for (const [x, z] of [
    [6, -2.6],
    [10, 0.2],
    [14, -2.6],
    [6, 3.4],
    [14, 3.4],
  ])
    b.tableSet(x, z, 4, 'dining');
  b.put('counter', 5.5, 9.2, 1).put('plant', -2.6, 11.2).put('plant', 2.6, 11.2);
  b.put('vending', -16.4, 7, 1, {
    interact: { kind: 'food', label: 'Juice machine', prompt: 'Pour a glass', item: 'juice' },
  })
    .put('trash', -16.6, 9)
    .put('trash', 16.6, 9)
    .put('painting', -16.8, -2, 1)
    .put('painting', 16.8, 0, 3);
  b.put('workbench', -8, -10.4).put('workbench', -2, -10.4).put('fridge', 4, -11.4);
  return b.room('Dining room', -4, 1).room('Kitchen', 0, -10.4).interior;
}

function recreationInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'recreation',
    name: 'Talon Recreation Center',
    width: 36,
    depth: 28,
    height: 7,
    wall: '#e8dfd0',
    accent: '#c8553d',
    floor: 'rubber',
    floorColor: '#596673',
    partitionHeight: 3.2,
  });
  b.wall(-18, 6, -4, 6, [{ at: -10, label: 'Locker room' }]).wall(-4, 6, -4, 14);
  b.put('counter', 5.5, 10.4, 3, {
    interact: {
      kind: 'station',
      label: 'Front desk',
      prompt: 'Check in',
      tag: 'gym-checkin',
      text: 'Beep. "Have a good workout!" The towel is slightly damp already.',
    },
  }).put('plant', -2.8, 13);
  for (const x of [-15, -13, -11, -9, -7])
    b.put('treadmill', x, -11.6, 0, {
      interact: {
        kind: 'station',
        label: 'Treadmill',
        prompt: 'Start a run',
        minigame: 'workout',
        tag: 'workout',
      },
    });
  for (const x of [-14.4, -12.6, -10.8]) b.put('bike', x, -7);
  b.put('mat', -8, -4).put('mat', -12.5, -4).put('mat', -8, -1).put('mat', -12.5, -1);
  for (const x of [0, 3, 6]) b.put('weight-bench', x, -8.6, 0, { seatTag: 'gym' });
  b.put('dumbbell-rack', 1.6, -13.4).put('dumbbell-rack', 5, -13.4);
  b.put('climbing-wall', 13.4, -13.4, 0, {
    interact: {
      kind: 'station',
      label: 'Climbing wall',
      prompt: 'Try a route',
      minigame: 'workout',
      tag: 'climb',
    },
  })
    .put('mat', 12, -11.6)
    .put('mat', 15, -11.6);
  for (const z of [0, 3]) b.put('bench', 16.6, z, 3, { seatTag: 'gym' });
  b.put('locker', -16, 13.6, 2).put('locker', -13, 13.6, 2).put('locker', -10, 13.6, 2);
  b.put('bench', -12, 10.4, 0, { seatTag: 'gym' });
  b.put('vending', 17.4, 7.5, 3, {
    interact: { kind: 'food', label: 'Water station', prompt: 'Fill a bottle', item: 'water' },
  });
  return b
    .room('Cardio', -11, -10)
    .room('Weights', 3, -10)
    .room('Studio floor', -8, -2)
    .room('Lockers', -11, 10).interior;
}

function perchInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'perch',
    name: 'Perch Hall',
    width: 32,
    depth: 22,
    height: 3.6,
    wall: '#f3e3cb',
    accent: '#4a7a8c',
    floor: 'carpet',
    floorColor: '#9d6a54',
  });
  b.wall(-16, -2, 16, -2, [
    { at: -12, label: 'Room 1A' },
    { at: -4, label: 'Room 1B' },
    { at: 4, label: 'Room 1C' },
    { at: 12, label: 'Room 1D' },
  ])
    .wall(-16, 2, 16, 2, [
      { at: -9, label: 'Laundry' },
      { at: 0, label: 'Lobby arch', open: true },
      { at: 9, label: 'Kitchen' },
    ])
    .wall(-8, -11, -8, -2)
    .wall(0, -11, 0, -2)
    .wall(8, -11, 8, -2)
    .wall(-6, 2, -6, 11)
    .wall(6, 2, 6, 11);
  [-12, -4, 4, 12].forEach((x, index) => {
    b.put('bed', x - 3.1, -9.6, 0, {
      seatTag: 'bed',
      ...(index === 1
        ? {
            interact: {
              kind: 'station' as const,
              label: 'Your bunk',
              prompt: 'Unpack a box',
              tag: 'unpack',
              text: 'Socks, a lamp, and a poster you have owned since you were nine. It is starting to feel like home.',
            },
          }
        : {}),
    })
      .put('bed', x + 3.1, -9.6, 0, { seatTag: 'bed' })
      .put('desk', x, -10.4, 0)
      .put('chair', x, -9.7, 2, { seatTag: 'dorm' })
      .put('wardrobe', x + 3.3, -3, 2)
      .put('dresser', x - 3.2, -2.6, 2)
      .put(index % 2 ? 'rug-round' : 'mat', x, -6.4);
  });
  b.put('sofa', -3, 8.4, 1, { seatTag: 'lounge' })
    .put('armchair', 3.2, 8.4, 3, { seatTag: 'lounge' })
    .put('coffee-table', -0.8, 6.2)
    .put('tv', -5.8, 5, 1)
    .put('plant', 5.2, 10.2)
    .put('notice-board', 3.6, 2.2, 0, {
      interact: {
        kind: 'sign',
        label: 'Hall noticeboard',
        prompt: 'Read',
        text: 'Movie night Thursday. Please stop microwaving fish. Your room is 1B.',
      },
    });
  for (const x of [-14.8, -13.8, -12.8, -11.8]) b.put('washer', x, 10.4, 2);
  b.put('bench', -9.2, 10.2, 2).put('counter', 12.4, 10.4, 2).put('fridge', 15.4, 3);
  b.tableSet(11, 6, 4, 'dorm');
  return b
    .room('Room 1A', -12, -6)
    .room('Room 1B', -4, -6)
    .room('Room 1C', 4, -6)
    .room('Room 1D', 12, -6)
    .room('Lobby', 0, 7)
    .room('Laundry', -11, 6)
    .room('Kitchen', 11, 6).interior;
}

function bookstoreInterior(): Interior {
  const b = new InteriorBuilder({
    id: 'bookstore',
    name: 'Campus Bookstore',
    width: 24,
    depth: 18,
    height: 4.2,
    wall: '#f4e8d2',
    accent: '#35606b',
    floor: 'wood',
    floorColor: '#a8774c',
  });
  b.put('counter', 7, 3.5, 3, {
    interact: { kind: 'shop', label: 'Register', prompt: 'Browse the shop', tag: 'shop' },
  }).put('plant', 10.8, 7.8);
  for (const x of [-9, -5.6, -2.2]) for (const z of [-8.4, -5.4]) b.put('bookshelf', x, z);
  for (const x of [2.5, 6, 9.5]) b.put('bookshelf', x, -8.4);
  for (const x of [-8, -4.6]) for (const z of [-1, 2]) b.put('clothes-rack', x, z);
  b.put('book-table', 1, -3)
    .put('book-table', 1, 0.4)
    .put('book-table', 5.5, -4)
    .put('low-shelf', -11.6, 1, 1)
    .put('armchair', -10.4, 7, 1)
    .put('painting', 11.8, -3, 3);
  return b.room('Books', -5, -6.8).room('Apparel', -6, 0.5).interior;
}

export const INTERIORS: Record<InteriorId, Interior> = {
  union: unionInterior(),
  library: libraryInterior(),
  founders: foundersInterior(),
  innovation: innovationInterior(),
  dining: diningInterior(),
  recreation: recreationInterior(),
  perch: perchInterior(),
  bookstore: bookstoreInterior(),
};

/** Rotates a local furniture offset by quarter turns, matching Three.js rotation.y. */
export function turnOffset(x: number, z: number, turn: number): [number, number] {
  switch (((turn % 4) + 4) % 4) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
}

function segmentBoxCollider(wall: WallSegment, minY: number, maxY: number): BoxCollider {
  const t = WALL_THICKNESS / 2;
  return {
    minX: Math.min(wall.x1, wall.x2) - (wall.x1 === wall.x2 ? t : 0),
    maxX: Math.max(wall.x1, wall.x2) + (wall.x1 === wall.x2 ? t : 0),
    minZ: Math.min(wall.z1, wall.z2) - (wall.z1 === wall.z2 ? t : 0),
    maxZ: Math.max(wall.z1, wall.z2) + (wall.z1 === wall.z2 ? t : 0),
    minY,
    maxY,
  };
}

/** Solid blocks under a staircase so nobody walks through it from the side. */
function stairBoxes(stairs: Stairs): BoxCollider[] {
  const boxes: BoxCollider[] = [];
  const min = stairs.axis === 'x' ? stairs.minX : stairs.minZ;
  const max = stairs.axis === 'x' ? stairs.maxX : stairs.maxZ;
  const slices = Math.ceil((max - min) / 0.5);
  for (let i = 0; i < slices; i += 1) {
    const from = min + ((max - min) * i) / slices;
    const to = min + ((max - min) * (i + 1)) / slices;
    const h0 = stairs.y0 + ((stairs.y1 - stairs.y0) * i) / slices;
    const h1 = stairs.y0 + ((stairs.y1 - stairs.y0) * (i + 1)) / slices;
    const maxY = Math.min(h0, h1);
    if (maxY < 0.05) continue;
    boxes.push(
      stairs.axis === 'x'
        ? { minX: from, maxX: to, minZ: stairs.minZ, maxZ: stairs.maxZ, minY: 0, maxY }
        : { minX: stairs.minX, maxX: stairs.maxX, minZ: from, maxZ: to, minY: 0, maxY },
    );
  }
  return boxes;
}

export function buildInteriorZone(id: InteriorId): Zone {
  const interior = INTERIORS[id];
  const building = BUILDINGS.find((candidate) => candidate.interior === id);
  if (!building) throw new Error(`Interior ${id} has no building on campus`);
  const { width, depth, height } = interior;
  const boxes: BoxCollider[] = [
    { ...boxAt(0, -depth / 2, width, WALL_THICKNESS, 0, height), seeThrough: true },
    { ...boxAt(0, depth / 2, width, WALL_THICKNESS, 0, height), seeThrough: true },
    { ...boxAt(-width / 2, 0, WALL_THICKNESS, depth, 0, height), seeThrough: true },
    { ...boxAt(width / 2, 0, WALL_THICKNESS, depth, 0, height), seeThrough: true },
  ];
  const surfaces: Surface[] = [];
  const interactables: Interactable[] = [];
  for (const wall of interior.walls)
    boxes.push(segmentBoxCollider(wall, 0, interior.partitionHeight));
  for (const door of interior.doors) {
    boxes.push(
      boxAt(
        door.x,
        door.z,
        door.axis === 'x' ? DOOR_WIDTH : 0.12,
        door.axis === 'x' ? 0.12 : DOOR_WIDTH,
        0,
        2.4,
        door.id,
      ),
    );
    interactables.push({
      id: door.id,
      kind: 'door',
      x: door.x,
      y: 0,
      z: door.z,
      radius: 1.9,
      label: door.label,
      prompt: 'Open',
    });
  }
  for (const slab of interior.slabs) boxes.push({ ...slab, minY: slab.y - 0.3, maxY: slab.y });
  for (const rail of interior.rails)
    boxes.push(segmentBoxCollider(rail, interior.railY, interior.railY + 1.05));
  for (const stairs of interior.stairs) {
    surfaces.push(stairs);
    boxes.push(...stairBoxes(stairs));
  }
  interior.furniture.forEach((piece, index) => {
    const spec = furnitureSpec(piece.kind);
    const sideways = piece.turn % 2 !== 0;
    if (spec.solid)
      boxes.push(
        boxAt(
          piece.x,
          piece.z,
          sideways ? spec.depth : spec.width,
          sideways ? spec.width : spec.depth,
          piece.y,
          piece.y + spec.height,
        ),
      );
    if (piece.interact) {
      const reach = Math.min(1.5, Math.max(spec.width, spec.depth) / 2);
      interactables.push({
        id: `${id}:${piece.kind}:${index}`,
        x: piece.x,
        y: piece.y,
        z: piece.z,
        radius: reach + 1.4,
        ...piece.interact,
      });
    }
    spec.seats?.forEach((seat, seatIndex) => {
      const [ox, oz] = turnOffset(seat.x, seat.z, piece.turn);
      interactables.push({
        id: `seat:${id}:${index}:${seatIndex}`,
        kind: 'seat',
        x: piece.x + ox,
        y: piece.y,
        z: piece.z + oz,
        radius: 1.5,
        label: SEAT_LABELS[piece.kind] ?? 'Seat',
        prompt: piece.kind === 'bed' ? 'Rest' : 'Sit',
        facing: (piece.turn * Math.PI) / 2 + Math.PI,
        seatHeight: seat.height,
        tag: piece.seatTag ?? 'seat',
      });
    });
  });
  interactables.push({
    id: `exit:${id}`,
    kind: 'exit',
    x: 0,
    y: 0,
    z: depth / 2,
    radius: 2.2,
    label: 'Campus',
    prompt: 'Leave',
    zone: 'campus',
    facing: SIDE_FACING[building.door],
  });
  return {
    id,
    name: interior.name,
    indoor: true,
    spawn: [interior.entry[0], 0, interior.entry[1]],
    spawnFacing: 0,
    bounds: { minX: -width / 2, maxX: width / 2, minZ: -depth / 2, maxZ: depth / 2 },
    boxes,
    circles: [],
    surfaces,
    interactables,
  };
}

const SEAT_LABELS: Partial<Record<FurnitureKind, string>> = {
  sofa: 'Sofa',
  armchair: 'Armchair',
  beanbag: 'Beanbag',
  bench: 'Bench',
  chair: 'Chair',
  stool: 'Stool',
  bed: 'Bed',
  'weight-bench': 'Weight bench',
};

/** Where a player reappears on campus after leaving an interior. */
export function campusExit(id: InteriorId): { position: [number, number, number]; facing: number } {
  const building = BUILDINGS.find((candidate) => candidate.interior === id);
  if (!building) return { position: [0, 0, CAMPUS_BOUNDS.maxZ - 46], facing: 0 };
  const [x, z] = doorPoint(building, 1.8);
  return { position: [x, 0, z], facing: SIDE_FACING[building.door] };
}
