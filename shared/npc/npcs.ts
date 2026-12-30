import { randomAppearance, type Appearance } from '../core/appearance';
import { createRng, distance2d, hashString } from '../core/math';
import { HOUR_MS } from '../env/clock';
import { EVENTS } from '../env/events';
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
import { getZone } from '../world/zones';

export type NpcRole = 'student' | 'faculty' | 'staff';
export type NpcActivity =
  | 'studying'
  | 'eating'
  | 'relaxing'
  | 'chatting'
  | 'teaching'
  | 'in class'
  | 'working out'
  | 'watching'
  | 'working'
  | 'coding'
  | 'sleeping'
  | 'stretching'
  | 'performing'
  | 'browsing';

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
}

export interface Npc {
  id: string;
  name: string;
  /** Nobody commutes: everyone keeps to one campus. */
  campus: CampusId;
  role: NpcRole;
  title: string;
  appearance: Appearance;
  schedule: ScheduleSlot[];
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
  | 'dorm'
  | 'gym'
  | 'green'
  | 'amphitheater'
  | 'pitch'
  | 'shop'
  | 'stretch'
  | 'market'
  | 'stars';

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

/** People vanish into a private room and come back out in the morning. */
const residence = (zone: CampusId, id: string): Spot[] => {
  const building = getCampus(zone).buildings.find((entry) => entry.id === id);
  if (!building) throw new Error(`No residence ${id}`);
  const { door } = building;
  const spot = stand(zone, door.x + door.nx, door.z + door.nz, 0, building.name ?? 'home');
  return Array.from({ length: 80 }, () => ({ ...spot, pose: 'hidden' as const }));
};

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
      dorm: residence(campus, 'summit-ii'),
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
    dorm: residence(campus, 'howell-hall'),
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
  };
}

const EVENT_VENUES: Record<string, [Venue, NpcActivity]> = {
  'sunrise-stretch': ['stretch', 'stretching'],
  'midday-market': ['market', 'chatting'],
  'pickup-game': ['pitch', 'watching'],
  'sunset-sessions': ['amphitheater', 'watching'],
  stargazing: ['stars', 'watching'],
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

class SeatBook {
  private readonly bookings = new Map<string, [number, number][]>();

  take(spots: Spot[], from: number, to: number, rng: () => number): Spot | null {
    const offset = Math.floor(rng() * spots.length);
    for (let i = 0; i < spots.length; i += 1) {
      const spot = spots[(offset + i * 7) % spots.length];
      if (spot.pose === 'hidden') return spot;
      const key = `${spot.zone}:${spot.x.toFixed(2)}:${spot.z.toFixed(2)}:${Math.round(spot.y)}`;
      const booked = this.bookings.get(key) ?? [];
      if (booked.some(([start, end]) => from < end + 0.6 && to + 0.6 > start)) continue;
      this.bookings.set(key, [...booked, [from, to]]);
      return spot;
    }
    return null;
  }
}

function crowdSchedule(
  index: number,
  role: NpcRole,
  venues: Record<Venue, Spot[]>,
  book: SeatBook,
): ScheduleSlot[] {
  const rng = createRng(5000 + index * 131);
  const plan: { at: number; venue: Venue; activity: NpcActivity }[] = [];
  const wake = 6.2 + rng() * 2.4;
  const morningEvent = rng() < 0.12;
  plan.push(
    morningEvent
      ? { at: 6.9, venue: 'stretch', activity: 'stretching' }
      : { at: wake, venue: 'dining', activity: 'eating' },
  );
  const day: [Venue, NpcActivity][] =
    role === 'faculty'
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
          ['green', 'chatting'],
          ['shop', 'browsing'],
        ];
  const block = (at: number): void => {
    const [venue, activity] = day[Math.floor(rng() * day.length)];
    plan.push({ at, venue, activity });
  };
  block(wake + 1.6 + rng() * 0.6);
  plan.push(
    rng() < 0.35
      ? { at: 11 + rng() * 0.5, venue: 'market', activity: 'chatting' }
      : { at: 11.4 + rng() * 1.2, venue: 'dining', activity: 'eating' },
  );
  block(13.4 + rng() * 0.8);
  if (rng() < 0.3) plan.push({ at: 14.9 + rng() * 0.4, venue: 'pitch', activity: 'watching' });
  else block(15.4 + rng() * 0.6);
  plan.push(
    rng() < 0.55
      ? { at: 17.6 + rng() * 0.5, venue: 'amphitheater', activity: 'watching' }
      : { at: 17.4 + rng() * 0.8, venue: 'dining', activity: 'eating' },
  );
  plan.push(
    rng() < 0.3
      ? { at: 20.8, venue: 'stars', activity: 'watching' }
      : { at: 20.6 + rng() * 0.6, venue: rng() < 0.5 ? 'study' : 'lounge', activity: 'studying' },
  );
  plan.push({ at: 23.2 + rng() * 0.5, venue: 'dorm', activity: 'sleeping' });
  const slots: ScheduleSlot[] = [];
  plan.forEach((entry, i) => {
    const previous = slots[slots.length - 1];
    const earlier = slots[slots.length - 2];
    // Nobody leaves for the next place before they could have reached the current one.
    const at = previous
      ? Math.max(entry.at, previous.at + (earlier ? walkHours(earlier.spot, previous.spot) : 0.8))
      : entry.at;
    const end = i + 1 < plan.length ? Math.max(plan[i + 1].at, at + 1) : plan[0].at + 24;
    const spot = book.take(venues[entry.venue], at, end + 0.8, rng) ?? venues.dorm[0];
    slots.push({ at, spot, activity: entry.activity });
  });
  return slots;
}

/** Generous estimate of walking time in campus hours, detours included. */
function walkHours(from: Spot, to: Spot): number {
  const outside = (spot: Spot): [number, number] =>
    buildingOf(spot.zone)?.center ?? [spot.x, spot.z];
  const [ax, az] = outside(from);
  const [bx, bz] = outside(to);
  const indoors = (isOutdoors(from.zone) ? 0 : 80) + (isOutdoors(to.zone) ? 0 : 80);
  const metres = (Math.abs(ax - bx) + Math.abs(az - bz)) * 1.35 + indoors + 20;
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
        {
          at: 14.4,
          spot: stand(
            'marietta',
            PITCH.x - 24,
            PITCH.z - PITCH.width / 2 - 1.6,
            Math.PI,
            'the pitch',
          ),
          activity: 'teaching',
        },
        {
          at: 17.2,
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

export const CROWD: Record<CampusId, number> = { kennesaw: 60, marietta: 44 };

let cached: Npc[] | null = null;

export function getNpcs(): Npc[] {
  if (cached) return cached;
  const crowd: Npc[] = [];
  let i = 0;
  for (const campus of CAMPUS_IDS) {
    const venues = buildVenues(campus);
    const book = new SeatBook();
    for (let n = 0; n < CROWD[campus]; n += 1, i += 1) {
      const rng = createRng(900 + i * 77);
      const role: NpcRole = i % 13 === 7 ? 'faculty' : i % 17 === 9 ? 'staff' : 'student';
      crowd.push({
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
        schedule: crowdSchedule(i, role, venues, book),
        walkSpeed: 1.35 + rng() * 0.5,
        named: false,
      });
    }
  }
  cached = [...namedNpcs(), ...crowd];
  return cached;
}

const npcIndex = new Map<string, Npc>();
export function getNpc(id: string): Npc | undefined {
  if (npcIndex.size === 0) for (const npc of getNpcs()) npcIndex.set(npc.id, npc);
  return npcIndex.get(id);
}

/** Which crowd venue belongs to a shared event; exported so tests can check they line up. */
export const eventVenue = (eventId: string): [Venue, NpcActivity] | undefined =>
  EVENTS.some((event) => event.id === eventId) ? EVENT_VENUES[eventId] : undefined;
