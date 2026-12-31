import { randomAppearance, type Appearance } from '../core/appearance';
import { createRng, distance2d, hashString } from '../core/math';
import { PERIODS } from '../activities/classes';
import { HOUR_MS, WORKDAYS } from '../env/clock';
import type { Term } from '../env/calendar';
import { EVENTS, type CampusEvent } from '../env/events';
import { floorAt } from '../nav/route';
import { PITCH } from '../world/anchors';
import {
  buildingOf,
  CAMPUS_IDS,
  campusOf,
  getCampus,
  isOutdoors,
  terraceSeats,
} from '../world/campus';
import { FLOOR_HEIGHT, getInterior, type RoomKind } from '../world/interiors';
import type { CampusId, ZoneId } from '../world/types';
import { getFleet } from '../traffic/fleet';
import { LINE_GAP } from './line';
import { createCollision, getZone } from '../world/zones';

export type NpcRole = 'student' | 'faculty' | 'staff';
export type NpcActivity =
  | 'studying'
  | 'eating'
  | 'relaxing'
  | 'chatting'
  | 'teaching'
  | 'taking an exam'
  | 'graduating'
  | 'in class'
  | 'working out'
  | 'watching'
  | 'working'
  | 'coding'
  | 'sleeping'
  | 'stretching'
  | 'performing'
  | 'browsing'
  | 'queueing'
  | 'waiting';

export interface Spot {
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  facing: number;
  /** Hidden spots are doorways to buildings without interiors: NPCs walk in and disappear. */
  pose: 'stand' | 'sit' | 'hidden';
  seatId?: string;
  place: string;
}

export interface ScheduleSlot {
  /** Hour of day when the NPC sets off for this spot. */
  at: number;
  spot: Spot;
  activity: NpcActivity;
  /** Days of the week this happens on, 0 for Monday. Every day when left out. */
  days?: readonly number[];
  /** Only in dry weather: rain, storms, and snow send people somewhere else. */
  dry?: true;
  /** Where they are instead when it is the wrong day or too wet. */
  other?: { spot: Spot; activity: NpcActivity };
  /** How much faster than usual they walk there, for people who are cutting it fine. */
  hurry?: number;
  /** When they join a line. Whoever comes from nearby strolls, so that nobody is there too soon. */
  due?: number;
  /** Hours when the line moves and they come one place forward. */
  moves?: number[];
  /** The head of the line, where they leave it. */
  front?: Spot;
}

/** Days unlike the others. Everybody still leaves from and returns to the same door. */
export type Occasion = Extract<Term, 'exams' | 'graduation' | 'break'>;

export interface Npc {
  id: string;
  name: string;
  /** Nobody commutes: everyone keeps to one campus. */
  campus: CampusId;
  role: NpcRole;
  title: string;
  appearance: Appearance;
  schedule: ScheduleSlot[];
  /** Other plans for special days. */
  plans?: Partial<Record<Occasion, ScheduleSlot[]>>;
  /** Parts of the year they spend somewhere else. */
  away?: Term[];
  /** Whom they do most things with. */
  friend?: string;
  /** Wears the cap on graduation day. */
  graduates?: true;
  walkSpeed: number;
  /** Key into the dialogue table; crowd members use generated small talk. */
  dialogue?: string;
  named: boolean;
}

const stand = (
  zone: ZoneId,
  x: number,
  z: number,
  facing: number,
  place: string,
  floor = 0,
): Spot => ({
  zone,
  x,
  y: isOutdoors(zone) ? getCampus(zone).height(x, z) : floor * FLOOR_HEIGHT,
  z,
  facing,
  pose: 'stand',
  place,
});

function seatSpots(
  zone: ZoneId,
  tags: string[],
  place: string,
  near?: { x: number; z: number; radius: number },
): Spot[] {
  return getZone(zone)
    .interactables.filter(
      (item) =>
        item.kind === 'seat' &&
        tags.includes(item.tag ?? '') &&
        (isOutdoors(zone) || floorAt(zone, item.y) < 2) &&
        (!near || distance2d(item.x, item.z, near.x, near.z) < near.radius),
    )
    .map((item) => ({
      zone,
      x: item.x,
      y: item.y + (item.seatHeight ?? 0.46) - 0.46,
      z: item.z,
      facing: item.facing ?? 0,
      pose: 'sit' as const,
      seatId: item.id,
      place,
    }));
}

/** Spot behind a desk or in front of a machine, found by its tag. */
function beside(zone: ZoneId, tag: string, place: string, offset: number): Spot {
  const piece = getInterior(zone).furniture.find((item) => item.interact?.tag === tag);
  if (!piece) throw new Error(`${zone} has nothing tagged ${tag}`);
  const yaw = (piece.turn * Math.PI) / 2;
  const x = piece.x + Math.sin(yaw) * offset;
  const z = piece.z + Math.cos(yaw) * offset;
  return stand(zone, x, z, offset < 0 ? yaw + Math.PI : yaw, place, piece.floor);
}

function inRoom(zone: ZoneId, kind: RoomKind, place: string): Spot {
  const room = getInterior(zone).rooms.find((entry) => entry.kind === kind && !entry.locked);
  if (!room) throw new Error(`${zone} has no ${kind}`);
  const { rect, front, center } = room;
  // Just inside the door side, where every kind of room keeps its floor clear.
  const x = front === 1 ? rect.maxX - 0.8 : front === 3 ? rect.minX + 0.8 : center[0] + 1.6;
  const z = front === 0 ? rect.maxZ - 0.8 : front === 2 ? rect.minZ + 0.8 : center[1] + 1.6;
  return stand(zone, x, z, (front * Math.PI) / 2 + Math.PI, place, room.floor);
}

type Venue =
  | 'dining'
  | 'class'
  | 'study'
  | 'lab'
  | 'lounge'
  | 'gym'
  | 'green'
  | 'amphitheater'
  | 'pitch'
  | 'shop'
  | 'stretch'
  | 'market'
  | 'huddle'
  | 'queue'
  | 'stop'
  | 'fair'
  | 'hack'
  | 'club'
  | 'stars'
  | 'photos';

function spread(
  zone: ZoneId,
  place: string,
  center: [number, number],
  radius: number,
  count: number,
  look: 'in' | 'out',
): Spot[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + 0.3;
    const distance = radius * (0.75 + 0.25 * ((i * 7) % 3));
    return stand(
      zone,
      center[0] + Math.sin(angle) * distance,
      center[1] + Math.cos(angle) * distance,
      look === 'in' ? angle : angle + Math.PI,
      place,
    );
  });
}

/** Lines at the serving counters: one behind the other, facing the food. */
export const queues = (zone: ZoneId, place: string): Spot[][] => {
  const world = createCollision(zone);
  return getInterior(zone)
    .furniture.filter((piece) => piece.interact?.tag === 'meal')
    .map((piece) => {
      const yaw = (piece.turn * Math.PI) / 2;
      const line: Spot[] = [];
      // The first place is left for the player and the cook.
      for (let n = 0; n < 5; n += 1) {
        const away = 2.2 + n * LINE_GAP;
        const x = piece.x + Math.sin(yaw) * away;
        const z = piece.z + Math.cos(yaw) * away;
        const y = piece.floor * FLOOR_HEIGHT;
        if (world.overlaps(x, y, z, 0.3, 1.8)) break;
        line.push(stand(zone, x, z, yaw, place, piece.floor));
      }
      return line;
    });
};

/** Three friends facing each other, wherever there is room for them. */
function huddles(campus: CampusId, centers: [number, number, string][]): Spot[] {
  const world = createCollision(campus);
  return centers.flatMap(([cx, cz, place], n) => {
    const spots = [0, 1, 2].map((i) => {
      const angle = (i / 3) * Math.PI * 2 + n * 0.9;
      const [x, z] = [cx + Math.sin(angle) * 0.62, cz + Math.cos(angle) * 0.62];
      return stand(campus, x, z, angle, place);
    });
    return spots.some(({ x, y, z }) => world.overlaps(x, y, z, 0.3, 1.8)) ? [] : spots;
  });
}

/** Room for families to stand together around the ceremony, off the seats. */
const photos = (campus: CampusId, [x, z]: [number, number], place: string): Spot[] =>
  huddles(
    campus,
    [20, 25, 30].flatMap((away) =>
      Array.from({ length: 12 }, (_, i): [number, number, string] => [
        x + Math.sin((i / 12) * Math.PI * 2 + away) * away,
        z + Math.cos((i / 12) * Math.PI * 2 + away) * away,
        place,
      ]),
    ),
  );

/** Beside every shuttle stop, looking at the road. */
function stops(campus: CampusId): Spot[] {
  const world = createCollision(campus);
  return getFleet(campus).stops.flatMap(({ x, z, facing, name }) =>
    [-1.6, -0.7, 0.6, 1.5]
      .map((side) =>
        stand(
          campus,
          x + Math.cos(facing) * side,
          z - Math.sin(facing) * side,
          facing + side * 0.12,
          `the ${name} stop`,
        ),
      )
      .filter((spot) => !world.overlaps(spot.x, spot.y, spot.z, 0.3, 1.8)),
  );
}

const treadmills = (zone: ZoneId, place: string): Spot[] =>
  getZone(zone)
    .interactables.filter((item) => item.tag === 'workout')
    .slice(0, 12)
    .map((item) => {
      const piece = getInterior(zone).furniture.find((f) => f.x === item.x && f.z === item.z);
      const yaw = ((piece?.turn ?? 0) * Math.PI) / 2;
      return stand(zone, item.x + Math.sin(yaw) * 1.7, item.z + Math.cos(yaw) * 1.7, yaw, place);
    });

function shoppers(zone: ZoneId): Spot[] {
  return getInterior(zone)
    .furniture.filter((piece) => piece.kind === 'clothes-rack' || piece.kind === 'book-table')
    .slice(0, 6)
    .map((piece) => {
      const yaw = (piece.turn * Math.PI) / 2;
      const x = piece.x + Math.sin(yaw) * 0.95;
      const z = piece.z + Math.cos(yaw) * 0.95;
      return stand(zone, x, z, yaw, 'the bookstore', piece.floor);
    });
}

/** Front doors people can vanish behind: residence halls, decks they parked in, and offices. */
const homes = (campus: CampusId): Spot[] =>
  getCampus(campus)
    .buildings.filter(({ name, context }) => name && !context)
    .map(({ door, name }) => ({
      ...stand(campus, door.x + door.nx, door.z + door.nz, 0, name ?? 'home'),
      pose: 'hidden' as const,
    }));

function buildVenues(campus: CampusId): Record<Venue, Spot[]> {
  if (campus === 'kennesaw') {
    const { spawn } = getCampus(campus).anchors;
    const terrace = new Set(terraceSeats(getCampus(campus)).map(({ x, z }) => `${x},${z}`));
    const tables = seatSpots('kennesaw/the-commons', ['dining'], 'The Commons');
    return {
      dining: tables,
      class: [
        ...seatSpots('kennesaw/kennesaw-hall', ['classroom'], 'Kennesaw Hall'),
        ...seatSpots('kennesaw/english-building', ['classroom'], 'the English Building'),
        ...seatSpots('kennesaw/burruss-building', ['classroom'], 'the Burruss Building'),
        ...seatSpots('kennesaw/social-sciences-building', ['classroom'], 'Social Sciences'),
        ...seatSpots('kennesaw/science-building', ['classroom'], 'the Science Building'),
      ],
      study: seatSpots('kennesaw/sturgis-library', ['study', 'computer'], 'Sturgis Library'),
      lab: seatSpots(
        'kennesaw/academic-learning-center',
        ['computer', 'study'],
        'the Academic Learning Center',
      ),
      lounge: seatSpots(
        'kennesaw/carmichael-student-center',
        ['lounge'],
        'Carmichael Student Center',
      ),
      gym: [
        ...treadmills('kennesaw/siegel-recreation-center', 'the recreation center'),
        ...seatSpots('kennesaw/siegel-recreation-center', ['gym'], 'the recreation center'),
      ],
      green: seatSpots(campus, ['bench'], 'the Campus Green', {
        x: spawn[0] + 20,
        z: spawn[1],
        radius: 130,
      }),
      amphitheater: seatSpots(campus, ['amphitheater'], 'the Legacy Gazebo').filter((spot) =>
        terrace.has(`${spot.x},${spot.z}`),
      ),
      pitch: spread(campus, 'the plaza', spawn, 6.5, 9, 'in'),
      shop: shoppers('kennesaw/carmichael-student-center'),
      stretch: spread(campus, 'the Campus Green', [88, -6], 5, 12, 'in'),
      market: spread(campus, 'the plaza', spawn, 8, 14, 'in'),
      stars: tables,
      huddle: huddles(campus, [
        [spawn[0] + 15, spawn[1] - 6, 'the plaza'],
        [spawn[0] + 24, spawn[1] + 5, 'the Campus Green'],
        [70, 2, 'the Campus Green'],
        [84, -20, 'the Campus Green'],
        [100, 6, 'the Campus Green'],
        [24, -30, 'the path by the green'],
        [-150, -112, 'the Legacy Gazebo'],
      ]),
      photos: photos(campus, [-184, -112], 'the Legacy Gazebo'),
      queue: queues('kennesaw/the-commons', 'The Commons').flat(),
      stop: stops(campus),
      fair: seatSpots(
        'kennesaw/carmichael-student-center',
        ['lounge', 'study'],
        'Carmichael Student Center',
      ),
      hack: [],
      club: seatSpots(
        'kennesaw/social-sciences-building',
        ['classroom'],
        'the Social Sciences Building',
      ),
    };
  }
  const tables = seatSpots('marietta/stingers', ['dining'], 'Stingers');
  return {
    dining: [
      ...tables,
      ...seatSpots('marietta/wilson-student-center', ['dining'], 'the student center'),
    ],
    class: [
      ...seatSpots('marietta/academic-building', ['classroom'], 'the Academic Building'),
      ...seatSpots('marietta/atrium-building', ['classroom'], 'the Atrium Building'),
    ],
    study: seatSpots('marietta/johnson-library', ['study', 'computer'], 'Johnson Library'),
    lab: seatSpots('marietta/atrium-building', ['computer', 'study'], 'the Atrium Building'),
    lounge: seatSpots('marietta/wilson-student-center', ['lounge'], 'the student center'),
    gym: [
      ...treadmills('marietta/recreation-wellness-center', 'the recreation center'),
      ...seatSpots('marietta/recreation-wellness-center', ['gym'], 'the recreation center'),
    ],
    green: seatSpots(campus, ['bench'], 'the quad', { x: 20, z: -120, radius: 150 }),
    amphitheater: spread(campus, 'the Amphitheater', [50, -98], 7, 14, 'in'),
    pitch: Array.from({ length: 10 }, (_, i) =>
      stand(campus, PITCH.x - 18 + i * 4, PITCH.z - PITCH.width / 2 - 1.6, Math.PI, 'the pitch'),
    ),
    shop: shoppers('marietta/wilson-student-center'),
    stretch: spread(campus, 'the Globe', [47, -253], 6, 9, 'in'),
    market: spread(campus, 'the Globe', [47, -253], 8, 12, 'in'),
    stars: spread(campus, 'New Alumni Field', [-60, 65], 5, 12, 'in'),
    huddle: huddles(campus, [
      [22, -128, 'the quad'],
      [34, -112, 'the quad'],
      [8, -140, 'the quad'],
      [44, -240, 'the Globe'],
      [52, -262, 'the Globe'],
      [50, -88, 'the Amphitheater'],
    ]),
    photos: photos(campus, [50, -98], 'the Amphitheater'),
    queue: queues('marietta/stingers', 'Stingers').flat(),
    stop: stops(campus),
    fair: [],
    hack: seatSpots('marietta/atrium-building', ['computer', 'study'], 'the Atrium Building'),
    club: seatSpots(
      'marietta/engineering-technology-center',
      ['classroom', 'computer'],
      'the Engineering Technology Center',
    ),
  };
}

const EVENT_VENUES: Record<string, [Venue, NpcActivity]> = {
  'sunrise-stretch': ['stretch', 'stretching'],
  'midday-market': ['market', 'chatting'],
  'pickup-game': ['pitch', 'watching'],
  'sunset-sessions': ['amphitheater', 'watching'],
  stargazing: ['stars', 'watching'],
  'career-fair': ['fair', 'chatting'],
  'study-circle': ['study', 'studying'],
  'open-gym': ['gym', 'working out'],
  'film-night': ['club', 'watching'],
  'morning-ramble': ['stretch', 'stretching'],
  'robot-night': ['club', 'coding'],
  hackathon: ['hack', 'coding'],
  commencement: ['amphitheater', 'graduating'],
  'commencement-marietta': ['amphitheater', 'graduating'],
  'finals-breakfast': ['dining', 'eating'],
  'finals-coffee': ['study', 'studying'],
  'lantern-evening': ['market', 'chatting'],
};

const FIRST_NAMES =
  'Amara,Bao,Cleo,Dario,Elif,Farah,Gus,Hana,Ivo,Jonah,Kaya,Leif,Mina,Nico,Ola,Paz,Quinn,Rhea,Sami,Tala,Uma,Vik,Wren,Ximena,Yusuf,Zadie,Arlo,Bree,Caleb,Dina,Emeka,Fern,Gio,Hollis,Imran,Jada,Kofi,Lena,Mateo,Noor,Otis,Pilar,Remy,Sable,Tomas,Umi,Veda,Wes,Yara,Zeke,Asha,Beck,Coral,Dev,Esme,Finn,Greta,Hugo,Isla,Juno,Kellan,Lotte,Marek,Nyla'.split(
    ',',
  );
const MAJORS = [
  'Biology',
  'Computer Science',
  'Nursing',
  'Mechanical Engineering',
  'Art History',
  'Marketing',
  'Music',
  'Psychology',
  'Architecture',
  'Game Design',
  'Education',
  'Chemistry',
];

type Booking = [start: number, end: number, owner: number];

class SeatBook {
  private readonly bookings = new Map<string, Booking[]>();
  /** Who is making plans now. */
  owner = -1;

  /** The same bookings, but only of some people: everybody who keeps to their usual day. */
  keeping(who: (owner: number) => boolean): SeatBook {
    const copy = new SeatBook();
    for (const [key, booked] of this.bookings)
      copy.bookings.set(
        key,
        booked.filter(([, , owner]) => who(owner)).map((item) => [...item]),
      );
    return copy;
  }

  private of(spot: Spot): Booking[] {
    const key = `${spot.zone}:${spot.x.toFixed(2)}:${spot.z.toFixed(2)}:${Math.round(spot.y)}`;
    let booked = this.bookings.get(key);
    if (!booked) {
      booked = [];
      this.bookings.set(key, booked);
    }
    return booked;
  }

  /** `inOrder` fills spots from the first, so that groups and lines have no gaps. */
  take(spots: Spot[], from: number, to: number, rng: () => number, inOrder = false): Spot | null {
    const offset = inOrder ? 0 : Math.floor(rng() * spots.length);
    for (let i = 0; i < spots.length; i += 1) {
      const spot = spots[(offset + i) % spots.length];
      const booked = this.of(spot);
      if (booked.some(([start, end]) => from < end && to > start)) continue;
      booked.push([from, to, this.owner]);
      return spot;
    }
    return null;
  }

  /** The free spot nearest to somebody, if one is within a few steps of them. */
  beside(spots: Spot[], friend: Spot, from: number, to: number): Spot | null {
    const away = (spot: Spot): number => distance2d(spot.x, spot.z, friend.x, friend.z);
    const close = spots
      .filter(
        (spot) => spot.zone === friend.zone && Math.abs(spot.y - friend.y) < 1.5 && away(spot) < 7,
      )
      .sort((a, b) => away(a) - away(b));
    return this.take(close, from, to, () => 0, true);
  }

  /** Seats in the rooms with the most people first, so that a lesson has a class and not one listener. */
  crowded(spots: Spot[], from: number, to: number): Spot[] {
    const taken = spots.filter((spot) =>
      this.of(spot).some(([start, end]) => from < end && to > start),
    );
    const others = new Map(
      spots.map((spot) => [
        spot,
        taken.filter(
          (other) =>
            other.zone === spot.zone &&
            Math.abs(other.y - spot.y) < 1 &&
            distance2d(spot.x, spot.z, other.x, other.z) < 5,
        ).length,
      ]),
    );
    return [...spots].sort((a, b) => others.get(b)! - others.get(a)!);
  }

  /** Spots where friends are already standing first, so that people join groups. */
  companionable(spots: Spot[], from: number, to: number): Spot[] {
    const taken = spots.filter((spot) =>
      this.of(spot).some(([start, end]) => from < end && to > start),
    );
    const friends = (spot: Spot): number =>
      taken.filter((other) => distance2d(spot.x, spot.z, other.x, other.z) < 1.5).length;
    return [...spots].sort((a, b) => friends(b) - friends(a));
  }

  /** Keeps a spot for longer, if nobody else has it next. */
  extend(spot: Spot, from: number, to: number): boolean {
    const booked = this.of(spot);
    const own = booked.find(([start]) => start === from);
    if (!own || booked.some((other) => other !== own && from < other[1] && to > other[0]))
      return false;
    own[1] = to;
    return true;
  }
}

/** How far from the middle of their day someone will walk, in metres. */
const PATCH = 240;
/** Longest that a planned start may slip because the walk before it took longer. */
const SLIP = 0.4;

interface Outing {
  at: number;
  end: number;
  venue: Venue;
  activity: NpcActivity;
  days?: readonly number[];
}
interface Plan {
  at: number;
  venue: Venue;
  activity: NpcActivity;
  days?: readonly number[];
  hurry?: number;
}

/** Between which hours somebody has a seat, and which others they could have had. */
interface Stay {
  among: Spot[];
  refuge?: Spot[];
  from: number;
  until: number;
}
/** A day, and what it takes to plan the same day for a friend. The last slot is the way home. */
interface Planned {
  slots: ScheduleSlot[];
  stays: Stay[];
  hub: Spot;
}
interface Planner {
  index: number;
  role: NpcRole;
  venues: Record<Venue, Spot[]>;
  doors: Spot[];
  events: {
    daily: Outing[];
    weekly: Outing[];
    special: Record<Occasion, (Outing & { start: number })[]>;
  };
  book: SeatBook;
}

/** Places without a roof, which empty when it rains. Events go ahead, under umbrellas. */
const OPEN_AIR: readonly Venue[] = ['green', 'huddle', 'stop'];

/**
 * One person's day. A campus hour lasts two minutes, so real distances take hours to cross: people
 * keep to one part of campus, and leave out a stop they could not reach in time.
 */
function crowdSchedule(
  { index, role, venues, doors, events, book }: Planner,
  occasion?: { kind: 'exams' | 'break'; base: Planned },
): Planned {
  const rng = createRng(5000 + index * 131 + (occasion ? 7 : 0));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
  // Exams leave less time for fun, but nobody studies through free pancakes.
  const special = occasion ? events.special[occasion.kind] : events.weekly;
  const event = rng() < (occasion ? 0.3 : 0.6) ? events.daily[index % events.daily.length] : null;
  const weekly = rng() < 0.45 && special.length > 0 ? special[index % special.length] : null;
  // Whoever has a weekly plan lives near it; the daily one only happens if it is close as well.
  const anchor = weekly ?? event;
  const hub =
    occasion?.base.hub ??
    pick(venues[anchor?.venue ?? pick(['study', 'lounge', 'class', 'dining', 'green'])]);
  const [hubX, hubZ] = outsideOf(hub);
  const found = new Map<Spot[], Spot[]>();
  const near = (spots: Spot[]): Spot[] => {
    const known = found.get(spots);
    if (known) return known;
    const close = spots.filter((spot) => distance2d(...outsideOf(spot), hubX, hubZ) < PATCH);
    found.set(spots, close);
    return close;
  };
  const day: [Venue, NpcActivity][] =
    occasion?.kind === 'exams'
      ? [
          ['class', 'taking an exam'],
          ['study', 'studying'],
          ['study', 'studying'],
          ['lab', 'studying'],
          ['lounge', 'studying'],
          ['green', 'studying'],
          ['gym', 'working out'],
        ]
      : occasion
        ? [
            ['study', 'studying'],
            ['lounge', 'relaxing'],
            ['green', 'relaxing'],
            ['gym', 'working out'],
            ['huddle', 'chatting'],
          ]
        : role === 'faculty'
          ? [
              ['class', 'teaching'],
              ['study', 'studying'],
              ['lounge', 'chatting'],
            ]
          : [
              ['class', 'in class'],
              ['study', 'studying'],
              ['lab', 'coding'],
              ['lounge', 'relaxing'],
              ['green', 'relaxing'],
              ['gym', 'working out'],
              ['huddle', 'chatting'],
              ['huddle', 'chatting'],
              ['shop', 'browsing'],
            ];
  const local = day.filter(([venue]) => near(venues[venue]).length > 0);
  const lessons = local.filter(([venue]) => venue === 'class');
  const meetups = local.filter(([venue]) => venue === 'huddle');
  const block = (at: number): Plan => {
    // Before the evening, half of what people do is go to class. After it, friends meet.
    const evening = at >= 19 && meetups.length > 0 && rng() < 0.2;
    const study = at < 16.6 && lessons.length > 0 && rng() < 0.45;
    const choice = evening ? meetups : study ? lessons : local;
    const [venue, activity] = choice.length > 0 ? pick(choice) : (['green', 'relaxing'] as const);
    // Friends agree on a time.
    if (venue === 'huddle') return { at: Math.round(at / 1.5) * 1.5 - 0.6, venue, activity };
    if (venue !== 'class') return { at, venue, activity };
    // Classes begin together, which is what fills the paths. Some people cut it fine.
    const bell = PERIODS.reduce((best, period) =>
      Math.abs(period - at) < Math.abs(best - at) ? period : best,
    );
    const late = rng() < 0.3;
    return {
      at: bell - (late ? 0.35 : 0.7) - rng() * 0.15,
      venue,
      activity,
      days: WORKDAYS,
      ...(late ? { hurry: 1.45 } : {}),
    };
  };
  const wake = 6 + rng() * 2.6;
  const meal = (at: number): Plan => ({ at, venue: 'dining', activity: 'eating' });
  let plan: Plan[] = [
    meal(wake),
    block(wake + 2.6 + rng()),
    meal(11.6 + rng() * 1.2),
    block(14 + rng()),
    block(16.4 + rng()),
    meal(18.4 + rng() * 0.8),
    block(20.6 + rng() * 0.6),
  ];
  const outings = [event, weekly].filter((outing) => outing !== null);
  const [first, second] = outings;
  // Nobody can be in two places.
  const busy = second && first.at < second.end + 1 && second.at < first.end + 1;
  for (const outing of busy ? [weekly ?? first] : outings)
    plan = [...plan.filter(({ at }) => at < outing.at - 1.7 || at > outing.end - 0.2), outing];
  plan.sort((a, b) => a.at - b.at);
  const elsewhere = (
    from: number,
    to: number,
  ): (ScheduleSlot['other'] & { among: Spot[] }) | undefined => {
    for (const [venue, activity] of [
      ['lounge', 'relaxing'],
      ['study', 'studying'],
      ['dining', 'relaxing'],
      ['club', 'relaxing'],
    ] as const) {
      const spot = book.take(near(venues[venue]), from, to, rng);
      if (spot) return { spot, activity, among: near(venues[venue]) };
    }
    return undefined;
  };
  const slots: ScheduleSlot[] = [];
  const stays: Stay[] = [];
  let arrival = -Infinity;
  plan.forEach((entry, i) => {
    const previous = slots.at(-1);
    const at = Math.max(entry.at, arrival + 0.3);
    const until = (plan[i + 1]?.at ?? 23.4) + SLIP;
    const outing = outings.find((item) => item.at === entry.at);
    const spot =
      at - entry.at > SLIP
        ? null
        : entry.venue === 'huddle'
          ? book.take(book.companionable(near(venues.huddle), at, until), at, until, rng, true)
          : entry.venue === 'class'
            ? book.take(book.crowded(near(venues.class), at, until), at, until, rng, true)
            : book.take(near(venues[entry.venue]), at, until, rng);
    const from = previous ? [previous.spot, previous.other?.spot] : [];
    const walkTo = (to: Spot | undefined): number =>
      Math.max(0, ...from.map((start) => (start && to ? walkHours(start, to) : 0)));
    const walk = spot ? walkTo(spot) : 0;
    if (!spot || walk >= (outing ? 2.6 : 2)) {
      if (!previous || previous.spot.pose === 'hidden') return;
      // Stay where they are, or step out of sight if somebody else has the seat next.
      const longer =
        book.extend(previous.spot, previous.at, until) &&
        (!previous.other || book.extend(previous.other.spot, previous.at, until));
      if (longer) stays[stays.length - 1].until = until;
      else {
        slots.push({ at, spot: closest(doors, previous.spot), activity: 'relaxing' });
        stays.push({ among: [], from: at, until });
      }
      return;
    }
    const dry = OPEN_AIR.includes(entry.venue);
    const refuge = entry.days || dry ? elsewhere(at, until) : undefined;
    const other = refuge && { spot: refuge.spot, activity: refuge.activity };
    let sits = at;
    if (entry.venue === 'dining') {
      const there = at + walk;
      const line = near(venues.queue).filter(({ zone }) => zone === spot.zone);
      const lines = role === 'student' && rng() < 0.75;
      const queue = lines ? book.take(line, at + walk * 0.6, there + 0.35, rng, true) : null;
      if (queue) {
        slots.push({ at, spot: queue, activity: 'queueing' });
        stays.push({ among: line, from: at + walk * 0.6, until: there + 0.35 });
        sits = there + 0.3;
      }
    }
    stays.push({
      among: near(venues[entry.venue]),
      ...(refuge ? { refuge: refuge.among } : {}),
      from: at,
      until,
    });
    slots.push({
      at: sits,
      spot,
      activity: entry.activity,
      ...(other ? { other, ...(entry.days ? { days: entry.days } : {}) } : {}),
      ...(other && dry ? { dry } : {}),
      ...(entry.hurry ? { hurry: entry.hurry } : {}),
    });
    arrival = sits + Math.max(sits > at ? 0.2 : walk, walkTo(other?.spot));
  });
  const last = slots.at(-1)?.spot ?? hub;
  const home = occasion?.base.slots.at(-1)?.spot ?? closest(doors, last);
  const ends = outings.find((outing) => outing.at === slots.at(-1)?.at)?.end ?? 0;
  const leave = Math.max(22.4 + rng() * 0.9, arrival + 0.3, ends);
  // A few wait for the last shuttle before they give up and walk.
  const stop = rng() < 0.3 ? book.take(near(venues.stop), leave - 1.4, leave + 0.1, rng) : null;
  const far = [last, slots.at(-1)?.other?.spot].some(
    (from) => from && walkHours(from, stop ?? home) > 1.2,
  );
  if (stop && !far && leave - 1.4 > arrival + 0.3) {
    slots.push({ at: leave - 1.4, spot: stop, activity: 'waiting' });
    stays.push({ among: venues.stop, from: leave - 1.4, until: leave + 0.1 });
  }
  slots.push({ at: leave, spot: home, activity: 'sleeping' });
  return { slots, stays, hub };
}

/**
 * The same day for a friend: the seat beside, the next place in the line, the same walk at the same
 * time. That is what makes two people walk next to each other.
 */
function alongside({ slots, stays, hub }: Planned, { doors, book }: Planner): Planned {
  const mine: Planned = { slots: [], stays: [], hub };
  slots.forEach((slot, i) => {
    const stay = stays[i];
    if (!stay) return mine.slots.push(slot);
    const { among, refuge, from, until } = stay;
    const lines = slot.activity === 'queueing';
    const spot = lines
      ? book.take(among, from, until, () => 0, true)
      : book.beside(among, slot.spot, from, until);
    if (!spot && lines) return undefined;
    const aside = slot.other && refuge && book.beside(refuge, slot.other.spot, from, until);
    mine.stays.push(stay);
    const { other, days, dry, ...rest } = slot;
    return mine.slots.push(
      spot
        ? {
            ...rest,
            spot,
            ...(other && aside
              ? {
                  other: { spot: aside, activity: other.activity },
                  ...(days ? { days } : {}),
                  ...(dry ? { dry } : {}),
                }
              : {}),
          }
        : { at: slot.at, spot: closest(doors, slot.spot), activity: 'relaxing' },
    );
  });
  return mine;
}

/** Graduation: to the ceremony, pictures with everybody afterwards, and home for a big dinner. */
function ceremony(
  { venues, events, book }: Planner,
  { slots }: Planned,
  graduates: boolean,
): ScheduleSlot[] | null {
  const [occasion] = events.special.graduation;
  const home = slots[slots.length - 1];
  const { start, end } = occasion;
  const seat = book.take(venues.amphitheater, start - 1, end + 0.5, () => 0, true);
  if (!seat) return null;
  const from = Math.max(5, start - walkHours(home.spot, seat) - 0.3);
  const until = end + 3;
  const group = book.take(book.companionable(venues.photos, end, until), end, until, () => 0, true);
  return [
    { at: from, spot: seat, activity: graduates ? 'graduating' : 'watching' },
    ...(group ? [{ at: end + 0.05, spot: group, activity: 'chatting' as const }] : []),
    { at: group ? end + 2 : end + 0.05, spot: home.spot, activity: 'sleeping' },
  ];
}

/** Where someone at a spot would be if they stepped outside. */
const outsideOf = (spot: Spot): [number, number] => {
  const door = buildingOf(spot.zone)?.door;
  return door ? [door.x, door.z] : [spot.x, spot.z];
};

function closest(doors: Spot[], from: Spot): Spot {
  const [x, z] = outsideOf(from);
  return doors.reduce((best, door) =>
    distance2d(door.x, door.z, x, z) < distance2d(best.x, best.z, x, z) ? door : best,
  );
}

/** Generous estimate of walking time in campus hours, detours included. */
function walkHours(from: Spot, to: Spot): number {
  const [ax, az] = outsideOf(from);
  const [bx, bz] = outsideOf(to);
  const indoors = (isOutdoors(from.zone) ? 0 : 60) + (isOutdoors(to.zone) ? 0 : 60);
  const metres = distance2d(ax, az, bx, bz) * 1.5 + indoors + 20;
  return (metres / 1.35) * (1000 / HOUR_MS);
}

function namedNpcs(): Npc[] {
  const look = (seed: string, patch: Partial<Appearance>): Appearance => ({
    ...randomAppearance(hashString(seed)),
    detail: 'none',
    head: 'none',
    eyewear: 'none',
    back: 'none',
    ...patch,
  });
  const [office] = seatSpots('kennesaw/kennesaw-hall', ['office'], 'the faculty office');
  const quizRoom = beside('kennesaw/kennesaw-hall', 'quiz', 'the classroom', -0.8);
  const make = (
    id: string,
    name: string,
    role: NpcRole,
    title: string,
    appearance: Appearance,
    schedule: ScheduleSlot[],
  ): Npc => ({
    id,
    name,
    campus: campusOf(schedule[0].spot.zone),
    role,
    title,
    appearance,
    schedule,
    walkSpeed: 1.5,
    dialogue: id,
    named: true,
  });
  return [
    make(
      'rowan',
      'Rowan',
      'student',
      'Orientation guide',
      look('rowan', {
        frame: 'masculine',
        age: 'young',
        face: 0,
        hair: 'swept',
        hairColor: 6,
        top: 'varsity',
        topColor: 5,
        accentColor: 7,
        skin: 2,
        mouth: 'grin',
      }),
      [
        {
          at: 5,
          spot: stand('kennesaw', 36, -2, Math.PI / 4, 'the plaza'),
          activity: 'working',
        },
      ],
    ),
    make(
      'nadia',
      'Nadia',
      'student',
      'Marietta campus guide',
      look('nadia', {
        frame: 'feminine',
        age: 'young',
        face: 1,
        hair: 'long',
        hairColor: 1,
        top: 'jacket',
        topColor: 3,
        accentColor: 5,
        skin: 4,
        bottom: 'jeans',
      }),
      [{ at: 5, spot: stand('marietta', 41, -240, 0.6, 'the Globe'), activity: 'working' }],
    ),
    make(
      'okafor',
      'Professor Okafor',
      'faculty',
      'Dean of Curious Questions',
      look('okafor', {
        frame: 'masculine',
        age: 'older',
        face: 2,
        hair: 'short',
        hairColor: 7,
        skin: 8,
        top: 'sweater',
        topColor: 3,
        bottom: 'chinos',
        eyewear: 'glasses',
        detail: 'beard',
      }),
      [
        { at: 7.5, spot: office, activity: 'working' },
        { at: 10, spot: quizRoom, activity: 'teaching' },
        { at: 12, spot: office, activity: 'working' },
      ],
    ),
    make(
      'lindqvist',
      'Dr. Lindqvist',
      'faculty',
      'Computing lab lead',
      look('lindqvist', {
        frame: 'feminine',
        age: 'older',
        face: 3,
        hair: 'bob',
        hairColor: 5,
        skin: 0,
        top: 'button-up',
        topColor: 8,
        bottom: 'chinos',
        eyewear: 'round-glasses',
      }),
      [
        {
          at: 7,
          spot: inRoom('marietta/atrium-building', 'computer-lab', 'the computer lab'),
          activity: 'teaching',
        },
      ],
    ),
    make(
      'marisol',
      'Marisol',
      'staff',
      'Head librarian',
      look('marisol', {
        frame: 'feminine',
        age: 'older',
        face: 4,
        hair: 'bun',
        hairColor: 1,
        skin: 5,
        top: 'long-sleeve',
        topColor: 10,
        bottom: 'long-skirt',
        eyewear: 'glasses',
      }),
      [
        {
          at: 6,
          spot: beside('kennesaw/sturgis-library', 'checkout', 'the circulation desk', -0.9),
          activity: 'working',
        },
      ],
    ),
    make(
      'dez',
      'Chef Dez',
      'staff',
      'Runs the kitchen at The Commons',
      look('dez', {
        frame: 'masculine',
        age: 'young',
        face: 5,
        hair: 'locs',
        hairColor: 0,
        skin: 7,
        top: 'button-up',
        topColor: 0,
        bottom: 'chinos',
        bottomColor: 1,
        head: 'headband',
        body: 'broad',
      }),
      [
        {
          at: 5,
          spot: beside('kennesaw/the-commons', 'meal', 'The Commons', 1.3),
          activity: 'working',
        },
      ],
    ),
    make(
      'imani',
      'Coach Imani',
      'staff',
      'Recreation and athletics',
      look('imani', {
        frame: 'feminine',
        age: 'older',
        face: 6,
        hair: 'braids',
        hairColor: 0,
        skin: 7,
        top: 'jacket',
        topColor: 3,
        bottom: 'joggers',
        bottomColor: 1,
        body: 'athletic',
      }),
      [
        {
          at: 6,
          spot: beside(
            'marietta/recreation-wellness-center',
            'gym-checkin',
            'the front desk',
            -0.9,
          ),
          activity: 'working',
        },
      ],
    ),
    make(
      'theo',
      'Theo',
      'student',
      'Resident assistant, Norton Hall',
      look('theo', {
        frame: 'masculine',
        age: 'young',
        face: 7,
        hair: 'curly',
        hairColor: 2,
        skin: 4,
        top: 'hoodie',
        topColor: 7,
        bottom: 'joggers',
        bottomColor: 2,
      }),
      [
        {
          at: 6,
          spot: inRoom('marietta/norton-hall', 'lounge', 'the common room'),
          activity: 'working',
        },
      ],
    ),
    make(
      'june',
      'June',
      'student',
      'Student center info desk',
      look('june', {
        frame: 'feminine',
        age: 'young',
        face: 8,
        hair: 'ponytail',
        hairColor: 0,
        skin: 1,
        top: 'tee',
        topColor: 11,
        bottom: 'jeans',
      }),
      [
        {
          at: 6,
          spot: beside('kennesaw/carmichael-student-center', 'info-desk', 'the info desk', -0.9),
          activity: 'working',
        },
      ],
    ),
    make(
      'priya',
      'Priya',
      'student',
      'Plays every Sunset Session',
      look('priya', {
        frame: 'feminine',
        age: 'young',
        face: 9,
        hair: 'long',
        hairColor: 0,
        skin: 5,
        top: 'jacket',
        topColor: 1,
        accentColor: 5,
        bottom: 'jeans',
        bottomColor: 1,
        shoes: 'boots',
      }),
      [
        {
          at: 8,
          spot: stand('kennesaw', -186.5, -108, -Math.PI / 2, 'the gazebo'),
          activity: 'performing',
        },
        {
          at: 16.8,
          spot: stand('kennesaw', -188, -112, -Math.PI / 2, 'the Legacy Gazebo'),
          activity: 'performing',
        },
        {
          at: 20.6,
          spot: stand('kennesaw', -186.5, -108, -Math.PI / 2, 'the gazebo'),
          activity: 'performing',
        },
      ],
    ),
    make(
      'sal',
      'Sal',
      'staff',
      'Groundskeeper since forever',
      look('sal', {
        frame: 'masculine',
        age: 'older',
        face: 10,
        hair: 'none',
        skin: 3,
        detail: 'moustache',
        hairColor: 8,
        top: 'button-up',
        topColor: 6,
        bottom: 'jeans',
        shoes: 'boots',
        head: 'cap',
      }),
      [
        {
          at: 6,
          spot: stand('kennesaw', 62, -8, -Math.PI / 2, 'the Campus Green'),
          activity: 'working',
        },
        {
          at: 10,
          spot: stand('kennesaw', 24, -38, Math.PI, 'the path by the green'),
          activity: 'working',
        },
        { at: 14, spot: stand('kennesaw', 96, 12, 0, 'the Campus Green'), activity: 'working' },
        { at: 18, spot: stand('kennesaw', 41, 10, -0.8, 'the plaza'), activity: 'working' },
      ],
    ),
    make(
      'kit',
      'Kit',
      'staff',
      'Bookstore clerk',
      look('kit', {
        frame: 'neutral',
        age: 'young',
        face: 11,
        hair: 'buzz',
        hairColor: 9,
        skin: 6,
        top: 'tee',
        topColor: 7,
        bottom: 'chinos',
        head: 'none',
        eyewear: 'round-glasses',
      }),
      [
        {
          at: 6,
          spot: beside('kennesaw/carmichael-student-center', 'shop', 'the register', -0.9),
          activity: 'working',
        },
      ],
    ),
  ];
}

export const CROWD: Record<CampusId, number> = { kennesaw: 240, marietta: 160 };

/**
 * Works out who lives on campus and where they are at every hour. This reads the seats of a dozen
 * buildings, so the game uses the finished result in `data/roster.json` instead.
 */
export function buildNpcs(): Npc[] {
  const crowd: Npc[] = [];
  for (const campus of CAMPUS_IDS) {
    const first = crowd.length;
    const venues = buildVenues(campus);
    const doors = homes(campus);
    const held = EVENTS.filter((event) => event.campus === campus);
    const outing = ({ id, start, end, days }: CampusEvent): Outing & { start: number } => {
      const [venue, activity] = EVENT_VENUES[id];
      return { start, at: start - 1.2, end, venue, activity, ...(days ? { days } : {}) };
    };
    const during = (term: Occasion) =>
      held.filter(({ terms }) => terms?.includes(term)).map(outing);
    const events: Planner['events'] = {
      daily: held.filter(({ days, terms }) => !days && !terms).map(outing),
      weekly: held.filter(({ days }) => days).map(outing),
      special: {
        exams: during('exams'),
        graduation: during('graduation'),
        break: during('break'),
      },
    };
    const book = new SeatBook();
    const planner = (npc: Npc, index: number, seats: SeatBook): Planner => {
      seats.owner = index;
      return { index, role: npc.role, venues, doors, events, book: seats };
    };
    const everybody = Array.from({ length: CROWD[campus] }, (_, n) => first + n);
    const usual = new Map<number, Planned>();
    for (const i of everybody) {
      const rng = createRng(900 + i * 77);
      const role = roleOf(i);
      const leader = leaderOf(i, first);
      const npc: Npc = {
        id: `crowd-${i}`,
        name: FIRST_NAMES[i % FIRST_NAMES.length],
        campus,
        role,
        title:
          role === 'student'
            ? `${MAJORS[Math.floor(rng() * MAJORS.length)]} major`
            : role === 'faculty'
              ? `${MAJORS[Math.floor(rng() * MAJORS.length)]} faculty`
              : 'Campus staff',
        appearance: randomAppearance(3100 + i * 211),
        schedule: [],
        away: awayIn(i, role),
        walkSpeed: leader === null ? 1.35 + rng() * 0.5 : crowd[leader].walkSpeed,
        named: false,
      };
      const plan = planner(npc, i, book);
      const day = leader === null ? crowdSchedule(plan) : alongside(usual.get(leader)!, plan);
      usual.set(i, day);
      npc.schedule = day.slots;
      if (leader !== null) {
        npc.friend = `crowd-${leader}`;
        crowd[leader].friend = npc.id;
      }
      crowd.push(npc);
    }
    // Whoever has other plans gives up their usual seats that day.
    const special = (kind: Occasion, who: (i: number) => boolean): void => {
      const here = (i: number): boolean => !crowd[i].away?.includes(kind);
      const seats = book.keeping((i) => here(i) && !who(i));
      const days = new Map<number, Planned>();
      for (const i of everybody.filter((n) => here(n) && who(n))) {
        const npc = crowd[i];
        const base = usual.get(i)!;
        const plan = planner(npc, i, seats);
        const leader = leaderOf(i, first);
        if (kind === 'graduation') {
          const slots = ceremony(plan, base, i % 2 === 0);
          if (!slots) continue;
          npc.plans = { ...npc.plans, graduation: slots };
          if (i % 2 === 0) npc.graduates = true;
          continue;
        }
        const day =
          leader === null
            ? crowdSchedule(plan, { kind, base })
            : alongside(days.get(leader)!, plan);
        days.set(i, day);
        npc.plans = { ...npc.plans, [kind]: day.slots };
      }
    };
    special('exams', (i) => roleOf(i) === 'student');
    special('break', () => true);
    special('graduation', (i) => Math.floor(i / 2) % 5 < 2);
  }
  return [...namedNpcs(), ...crowd];
}

const roleOf = (i: number): NpcRole =>
  i % 13 === 7 ? 'faculty' : i % 17 === 9 ? 'staff' : 'student';
/** Every other pair of students spends the day together. */
const leaderOf = (i: number, first: number): number | null =>
  i % 4 === 3 && i > first && roleOf(i) === 'student' && roleOf(i - 1) === 'student' ? i - 1 : null;
/** Half the students go home for the summer, and nearly everybody over the breaks. */
function awayIn(i: number, role: NpcRole): Term[] {
  const pair = Math.floor(i / 2);
  return [
    ...(role === 'student' && pair % 2 === 0 ? (['summer'] as const) : []),
    ...(role !== 'student' || pair % 5 > 0 ? (['break'] as const) : []),
  ];
}

/** Which crowd venue belongs to a shared event; exported so tests can check they line up. */
export const eventVenue = (eventId: string): [Venue, NpcActivity] | undefined =>
  EVENTS.some((event) => event.id === eventId) ? EVENT_VENUES[eventId] : undefined;
