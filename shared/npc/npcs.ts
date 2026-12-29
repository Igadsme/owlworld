import { randomAppearance, type Appearance } from '../core/appearance';
import { createRng, hashString } from '../core/math';
import { HOUR_MS } from '../env/clock';
import { EVENTS } from '../env/events';
import { BUILDINGS } from '../world/campus';
import type { ZoneId } from '../world/types';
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
  role: NpcRole;
  title: string;
  appearance: Appearance;
  schedule: ScheduleSlot[];
  walkSpeed: number;
  /** Key into the dialogue table; crowd members use generated small talk. */
  dialogue?: string;
  named: boolean;
}

const stand = (zone: ZoneId, x: number, z: number, facing: number, place: string): Spot => ({
  zone,
  x,
  y: 0,
  z,
  facing,
  pose: 'stand',
  place,
});

function seatSpots(zone: ZoneId, tags: string[], place: string): Spot[] {
  return getZone(zone)
    .interactables.filter(
      (item) => item.kind === 'seat' && item.y === 0 && tags.includes(item.tag ?? ''),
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

type Venue =
  | 'dining'
  | 'class'
  | 'study'
  | 'lab'
  | 'lounge'
  | 'dorm'
  | 'gym'
  | 'green'
  | 'picnic'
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

function buildVenues(): Record<Venue, Spot[]> {
  const treadmills = getZone('recreation')
    .interactables.filter((item) => item.tag === 'workout')
    .map((item) => stand('recreation', item.x, item.z + 1.7, 0, 'Talon Recreation Center'));
  return {
    dining: seatSpots('dining', ['dining'], 'The Nest'),
    class: seatSpots('founders', ['classroom'], 'Founders Hall'),
    study: seatSpots('library', ['study', 'computer'], 'Lantern Library'),
    lab: seatSpots('innovation', ['computer', 'lounge'], 'Innovation Lab'),
    lounge: seatSpots('union', ['lounge'], 'the Student Union'),
    dorm: seatSpots('perch', ['bed', 'dorm', 'lounge'], 'Perch Hall'),
    gym: [
      ...seatSpots('recreation', ['gym'], 'the rec center'),
      ...treadmills,
      ...spread('recreation', 'the rec center', [2, 0], 3, 6, 'in'),
    ],
    green: seatSpots('campus', ['seat'], 'the green'),
    picnic: seatSpots('campus', ['picnic', 'hammock'], 'Picnic Grove'),
    amphitheater: seatSpots('campus', ['amphitheater'], 'Echo Amphitheater'),
    pitch: [
      ...seatSpots('campus', ['seat'], 'the pitch').filter((spot) => spot.z < -70),
      ...Array.from({ length: 8 }, (_, i) =>
        stand('campus', 56 + i * 3.4, -73.4, 0, 'Northside Pitch'),
      ).filter((spot) => Math.abs(spot.x - 54) > 6.4 && Math.abs(spot.x - 86) > 6.4),
    ],
    shop: [
      stand('bookstore', -6.3, 0.5, Math.PI / 2, 'the bookstore'),
      stand('bookstore', 1, -1.4, Math.PI, 'the bookstore'),
      stand('bookstore', -7.4, -7, 0, 'the bookstore'),
      stand('bookstore', 4, -7.2, 0, 'the bookstore'),
    ],
    stretch: spread('campus', 'the gazebo', [16, 33], 3.6, 9, 'in'),
    market: spread('campus', 'the fountain', [0, 10], 7.4, 12, 'in'),
    stars: spread('campus', 'the green', [-16, 28], 4, 9, 'in'),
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

const homes: Spot[] = [
  { ...stand('campus', 6, -78.8, 0, 'Roost Hall'), pose: 'hidden' },
  { ...stand('campus', 34, -78, 0, 'the north bus stop'), pose: 'hidden' },
  { ...stand('campus', -92, -38, Math.PI / 2, 'Kestrel Science Hall'), pose: 'hidden' },
  { ...stand('campus', -92, 10, Math.PI / 2, 'the Learning Commons'), pose: 'hidden' },
];

class SeatBook {
  private readonly bookings = new Map<string, [number, number][]>();

  take(spots: Spot[], from: number, to: number, rng: () => number): Spot | null {
    const offset = Math.floor(rng() * spots.length);
    for (let i = 0; i < spots.length; i += 1) {
      const spot = spots[(offset + i * 7) % spots.length];
      const key = `${spot.zone}:${spot.x.toFixed(2)}:${spot.z.toFixed(2)}`;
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
          ['shop', 'browsing'],
          ['picnic', 'chatting'],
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
    const spot = book.take(venues[entry.venue], at, end + 0.8, rng) ?? homes[index % homes.length];
    slots.push({ at, spot, activity: entry.activity });
  });
  return slots;
}

/** Generous estimate of walking time in campus hours, detours included. */
function walkHours(from: Spot, to: Spot): number {
  const outside = (spot: Spot): [number, number] => {
    const building = BUILDINGS.find((candidate) => candidate.interior === spot.zone);
    return building ? [building.x, building.z] : [spot.x, spot.z];
  };
  const [ax, az] = outside(from);
  const [bx, bz] = outside(to);
  const indoors = (from.zone === 'campus' ? 0 : 35) + (to.zone === 'campus' ? 0 : 35);
  const metres = (Math.abs(ax - bx) + Math.abs(az - bz)) * 1.2 + indoors + 20;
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
  const deskSeat = getZone('founders').interactables.find((item) => item.tag === 'office');
  const office: Spot = {
    zone: 'founders',
    x: deskSeat?.x ?? 13,
    y: 0,
    z: deskSeat?.z ?? -6.4,
    facing: deskSeat?.facing ?? 0,
    pose: 'sit',
    ...(deskSeat ? { seatId: deskSeat.id } : {}),
    place: 'the faculty office',
  };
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
    role,
    title,
    appearance,
    schedule,
    walkSpeed: 1.5,
    dialogue: id,
    named: true,
  });
  const lobby = stand('perch', -1.6, 4, Math.PI, 'Perch Hall');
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
          spot: stand('campus', 3.6, 77, Math.PI * 0.85, 'the Welcome Gate'),
          activity: 'working',
        },
      ],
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
        { at: 10, spot: stand('founders', -9, -9.5, Math.PI, 'Room 101'), activity: 'teaching' },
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
          spot: stand('innovation', -7, -9.8, Math.PI, 'the computer lab'),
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
          spot: stand('library', 6.8, 8.6, Math.PI / 2, 'the circulation desk'),
          activity: 'working',
        },
      ],
    ),
    make(
      'dez',
      'Chef Dez',
      'staff',
      'Runs The Nest',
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
      [{ at: 5, spot: stand('dining', 4, -7.4, Math.PI, 'The Nest'), activity: 'working' }],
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
          spot: stand('recreation', 6.8, 8.2, Math.PI / 2, 'the rec center'),
          activity: 'working',
        },
        { at: 14.4, spot: stand('campus', 70, -72.6, 0, 'Northside Pitch'), activity: 'teaching' },
        {
          at: 17.2,
          spot: stand('recreation', 6.8, 8.2, Math.PI / 2, 'the rec center'),
          activity: 'working',
        },
      ],
    ),
    make(
      'theo',
      'Theo',
      'student',
      'Resident assistant, Perch Hall',
      look('theo', {
        hair: 'curly',
        hairColor: 2,
        skin: 4,
        top: 'hoodie',
        topColor: 7,
        bottom: 'joggers',
        bottomColor: 2,
      }),
      [{ at: 6, spot: lobby, activity: 'working' }],
    ),
    make(
      'june',
      'June',
      'student',
      'Union info desk',
      look('june', {
        hair: 'ponytail',
        hairColor: 0,
        skin: 1,
        top: 'tee',
        topColor: 11,
        bottom: 'jeans',
      }),
      [{ at: 6, spot: stand('union', 0, 3.4, Math.PI, 'the info desk'), activity: 'working' }],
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
          spot: stand('campus', 22, 34.6, Math.PI * 0.9, 'the gazebo'),
          activity: 'performing',
        },
        {
          at: 16.8,
          spot: { ...stand('campus', 98.6, -42, -Math.PI / 2, 'Echo Amphitheater'), y: 0.9 },
          activity: 'performing',
        },
        {
          at: 20.6,
          spot: stand('campus', 22, 34.6, Math.PI * 0.9, 'the gazebo'),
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
        { at: 6, spot: stand('campus', -8, 21, -0.6, 'the fountain'), activity: 'working' },
        { at: 10, spot: stand('campus', -24, 52, Math.PI, 'Picnic Grove'), activity: 'working' },
        { at: 14, spot: stand('campus', 26, 58, 0, 'the Hammock Garden'), activity: 'working' },
        { at: 18, spot: stand('campus', -30, 36, -0.8, 'the green'), activity: 'working' },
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
          spot: stand('bookstore', 8.3, 3.5, Math.PI / 2, 'the register'),
          activity: 'working',
        },
      ],
    ),
  ];
}

export const CROWD_SIZE = 64;

let cached: Npc[] | null = null;

export function getNpcs(): Npc[] {
  if (cached) return cached;
  const venues = buildVenues();
  const book = new SeatBook();
  const crowd: Npc[] = Array.from({ length: CROWD_SIZE }, (_, i) => {
    const rng = createRng(900 + i * 77);
    const role: NpcRole = i % 13 === 7 ? 'faculty' : i % 17 === 9 ? 'staff' : 'student';
    return {
      id: `crowd-${i}`,
      name: FIRST_NAMES[i % FIRST_NAMES.length],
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
    };
  });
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
