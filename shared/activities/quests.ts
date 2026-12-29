import { AREAS, BUILDINGS } from '../world/campus';
import type { ZoneId } from '../world/types';
import { addItem, type Inventory } from './items';
import { FEATHER_COUNT } from './pickups';

/** Everything the simulation can report about a player. Quests only ever react to these. */
export type GameEvent =
  | { type: 'talk'; npc: string }
  | { type: 'discover'; place: string }
  | { type: 'enter'; zone: ZoneId }
  | { type: 'interact'; tag: string }
  | { type: 'minigame'; game: string; score: number }
  | { type: 'sit'; tag: string; seconds: number }
  | { type: 'eat'; item: string; seated: boolean; zone: ZoneId }
  | { type: 'emote'; emote: string; audience: number }
  | { type: 'attend'; event: string }
  | { type: 'collect'; pickup: string; kind: string }
  | { type: 'goal' }
  | { type: 'company' }
  | { type: 'wave' };

export interface QuestStep {
  text: string;
  on: GameEvent['type'];
  /** Fields that must equal the event's; `min` compares numerically. */
  match?: Record<string, string | boolean>;
  min?: Record<string, number>;
  count?: number;
  /** Takes progress from saved state instead of counting events. */
  derive?: 'feathers' | 'places';
  /** Map marker, in campus coordinates or inside an interior. */
  marker?: { zone: ZoneId; x: number; z: number };
}

export interface Quest {
  id: string;
  name: string;
  giver: string;
  blurb: string;
  category: 'welcome' | 'academics' | 'campus life' | 'recreation' | 'discovery';
  steps: QuestStep[];
  reward: { feathers: number; xp: number; items?: string[] };
}

const door = (zone: Exclude<ZoneId, 'campus'>): QuestStep['marker'] => ({ zone, x: 0, z: 0 });
const campus = (x: number, z: number): QuestStep['marker'] => ({ zone: 'campus', x, z });

export const PLACE_COUNT = BUILDINGS.length + AREAS.length;

export const QUESTS: Quest[] = [
  {
    id: 'orientation',
    name: 'Campus Orientation',
    giver: 'Rowan',
    blurb: 'Learn your way around on your very first day.',
    category: 'welcome',
    steps: [
      {
        text: 'Walk to the Campus Green',
        on: 'discover',
        match: { place: 'green' },
        marker: campus(0, 24),
      },
      {
        text: 'Toss a coin in the Wingspan Fountain',
        on: 'interact',
        match: { tag: 'fountain' },
        marker: campus(0, 10),
      },
      {
        text: 'Go inside the Student Union',
        on: 'enter',
        match: { zone: 'union' },
        marker: door('union'),
      },
      {
        text: 'Ask for a map at the info desk',
        on: 'interact',
        match: { tag: 'info-desk' },
        marker: door('union'),
      },
      {
        text: 'Report back to Rowan at the Welcome Gate',
        on: 'talk',
        match: { npc: 'rowan' },
        marker: campus(3.6, 77),
      },
    ],
    reward: { feathers: 60, xp: 120, items: ['student-id', 'grad-cap'] },
  },
  {
    id: 'move-in',
    name: 'Move-In Day',
    giver: 'Theo',
    blurb: 'Settle into Room 1B at Perch Hall.',
    category: 'welcome',
    steps: [
      {
        text: 'Go inside Perch Hall',
        on: 'enter',
        match: { zone: 'perch' },
        marker: door('perch'),
      },
      {
        text: 'Unpack a box at your bunk in Room 1B',
        on: 'interact',
        match: { tag: 'unpack' },
        marker: door('perch'),
      },
      {
        text: 'Rest on a bed for 5 seconds',
        on: 'sit',
        match: { tag: 'bed' },
        min: { seconds: 5 },
        marker: door('perch'),
      },
      {
        text: 'Check in with Theo in the lobby',
        on: 'talk',
        match: { npc: 'theo' },
        marker: door('perch'),
      },
    ],
    reward: { feathers: 35, xp: 70 },
  },
  {
    id: 'campus-explorer',
    name: 'Every Corner',
    giver: 'Sal',
    blurb: `Stand in all ${PLACE_COUNT} named places on campus.`,
    category: 'discovery',
    steps: [
      { text: 'Discover named places', on: 'discover', derive: 'places', count: PLACE_COUNT },
      { text: 'Tell Sal what you found', on: 'talk', match: { npc: 'sal' } },
    ],
    reward: { feathers: 120, xp: 200, items: ['postcard'] },
  },
  {
    id: 'quiet-hours',
    name: 'Quiet Hours',
    giver: 'Marisol',
    blurb: 'A proper study session at Lantern Library.',
    category: 'academics',
    steps: [
      {
        text: 'Check out a book at the circulation desk',
        on: 'interact',
        match: { tag: 'checkout' },
        marker: door('library'),
      },
      {
        text: 'Sit and read for 20 seconds',
        on: 'sit',
        match: { tag: 'study' },
        min: { seconds: 20 },
        marker: door('library'),
      },
      {
        text: 'Finish a focus session with 60 or better',
        on: 'minigame',
        match: { game: 'focus' },
        min: { score: 60 },
        marker: door('library'),
      },
    ],
    reward: { feathers: 50, xp: 110, items: ['notebook'] },
  },
  {
    id: 'pop-quiz',
    name: 'Pop Quiz',
    giver: 'Professor Okafor',
    blurb: 'Room 101. Four questions. No pressure.',
    category: 'academics',
    steps: [
      {
        text: 'Take a seat in a classroom',
        on: 'sit',
        match: { tag: 'classroom' },
        min: { seconds: 2 },
        marker: door('founders'),
      },
      {
        text: 'Score 75 or better on the quiz',
        on: 'minigame',
        match: { game: 'quiz' },
        min: { score: 75 },
        marker: door('founders'),
      },
    ],
    reward: { feathers: 45, xp: 100, items: ['sticker'] },
  },
  {
    id: 'debug-duty',
    name: 'Debug Duty',
    giver: 'Dr. Lindqvist',
    blurb: 'Re-sync the bell scheduler at the Innovation Lab.',
    category: 'academics',
    steps: [
      {
        text: 'Repeat the full signal pattern at a lab computer',
        on: 'minigame',
        match: { game: 'debug' },
        min: { score: 100 },
        marker: door('innovation'),
      },
      {
        text: 'Tell Dr. Lindqvist it is fixed',
        on: 'talk',
        match: { npc: 'lindqvist' },
        marker: door('innovation'),
      },
    ],
    reward: { feathers: 55, xp: 120 },
  },
  {
    id: 'lunch-rush',
    name: 'Lunch Rush',
    giver: 'Chef Dez',
    blurb: 'Eat two proper meals at The Nest, sitting down.',
    category: 'campus life',
    steps: [
      {
        text: 'Pick up food from the serving line',
        on: 'interact',
        match: { tag: 'meal' },
        marker: door('dining'),
      },
      {
        text: 'Sit at a table and eat',
        on: 'eat',
        match: { seated: true, zone: 'dining' },
        count: 2,
        marker: door('dining'),
      },
    ],
    reward: { feathers: 30, xp: 60 },
  },
  {
    id: 'warm-up',
    name: 'Warm-Up',
    giver: 'Coach Imani',
    blurb: 'Earn your towel at the rec center.',
    category: 'recreation',
    steps: [
      {
        text: 'Check in at the front desk',
        on: 'interact',
        match: { tag: 'gym-checkin' },
        marker: door('recreation'),
      },
      {
        text: 'Score 60 or better on a workout',
        on: 'minigame',
        match: { game: 'workout' },
        min: { score: 60 },
        marker: door('recreation'),
      },
    ],
    reward: { feathers: 40, xp: 80 },
  },
  {
    id: 'top-corner',
    name: 'Top Corner',
    giver: 'Coach Imani',
    blurb: 'Put one in the net at Northside Pitch.',
    category: 'recreation',
    steps: [
      {
        text: 'Go to Northside Pitch',
        on: 'discover',
        match: { place: 'pitch' },
        marker: campus(70, -78),
      },
      { text: 'Score a goal', on: 'goal', marker: campus(70, -93) },
    ],
    reward: { feathers: 45, xp: 90, items: ['trophy'] },
  },
  {
    id: 'lost-and-found',
    name: 'Lost and Found',
    giver: 'June',
    blurb: 'Three people are having a bad day. Fix it.',
    category: 'campus life',
    steps: [
      {
        text: 'Find the keys near West Lot',
        on: 'collect',
        match: { pickup: 'lost:keys' },
        marker: campus(-89, 66),
      },
      {
        text: 'Find the headphones by the amphitheater',
        on: 'collect',
        match: { pickup: 'lost:headphones' },
        marker: campus(94, -30),
      },
      {
        text: 'Find the sketchbook in Picnic Grove',
        on: 'collect',
        match: { pickup: 'lost:sketchbook' },
        marker: campus(-24, 68.5),
      },
      {
        text: 'Return everything to June at the Union',
        on: 'talk',
        match: { npc: 'june' },
        marker: door('union'),
      },
    ],
    reward: { feathers: 65, xp: 130 },
  },
  {
    id: 'special-delivery',
    name: 'Special Delivery',
    giver: 'Sal',
    blurb: 'Carry a letter to Founders Hall. Do not bend it.',
    category: 'campus life',
    steps: [
      {
        text: 'Deliver the letter to Professor Okafor',
        on: 'talk',
        match: { npc: 'okafor' },
        marker: door('founders'),
      },
    ],
    reward: { feathers: 30, xp: 60 },
  },
  {
    id: 'social-butterfly',
    name: 'Social Butterfly',
    giver: 'June',
    blurb: 'Half of college is just saying hi.',
    category: 'campus life',
    steps: [
      { text: 'Wave at people nearby', on: 'wave', count: 3 },
      { text: 'Sit down near someone', on: 'company' },
      { text: 'Attend any campus event for 20 seconds', on: 'attend' },
    ],
    reward: { feathers: 50, xp: 100 },
  },
  {
    id: 'front-row',
    name: 'Front Row',
    giver: 'Priya',
    blurb: 'Catch a Sunset Session, 6 PM at the amphitheater.',
    category: 'campus life',
    steps: [
      {
        text: 'Take a stone seat at Echo Amphitheater',
        on: 'sit',
        match: { tag: 'amphitheater' },
        min: { seconds: 3 },
        marker: campus(108, -34),
      },
      {
        text: 'Stay for a song during Sunset Sessions',
        on: 'attend',
        match: { event: 'sunset-sessions' },
        marker: campus(104, -42),
      },
      {
        text: 'Dance near other people',
        on: 'emote',
        match: { emote: 'dance' },
        min: { audience: 1 },
        marker: campus(104, -42),
      },
    ],
    reward: { feathers: 55, xp: 110 },
  },
  {
    id: 'golden-feathers',
    name: 'Golden Feathers',
    giver: 'Marisol',
    blurb: 'Twelve feathers, hidden since 1987.',
    category: 'discovery',
    steps: [
      { text: 'Find golden feathers', on: 'collect', derive: 'feathers', count: FEATHER_COUNT },
      {
        text: 'Show Marisol the full set',
        on: 'talk',
        match: { npc: 'marisol' },
        marker: door('library'),
      },
    ],
    reward: { feathers: 150, xp: 300, items: ['owl-wings'] },
  },
];

const questIndex = new Map(QUESTS.map((quest) => [quest.id, quest]));
export const getQuest = (id: string): Quest | undefined => questIndex.get(id);

export interface QuestProgress {
  status: 'active' | 'done';
  step: number;
  count: number;
}

export interface Progress {
  feathers: number;
  xp: number;
  quests: Record<string, QuestProgress>;
  tracked: string | null;
  places: string[];
  pickups: string[];
  achievements: string[];
  stats: Record<string, number>;
}

export const emptyProgress = (): Progress => ({
  feathers: 20,
  xp: 0,
  quests: {},
  tracked: null,
  places: [],
  pickups: [],
  achievements: [],
  stats: {},
});

export const levelFor = (xp: number): number => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 60));
export const xpForLevel = (level: number): number => (level - 1) * (level - 1) * 60;

export interface Achievement {
  id: string;
  name: string;
  blurb: string;
  earned: (progress: Progress) => boolean;
}

const stat = (progress: Progress, key: string): number => progress.stats[key] ?? 0;
const questsDone = (progress: Progress): number =>
  Object.values(progress.quests).filter((quest) => quest.status === 'done').length;

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'first-steps',
    name: 'First Steps',
    blurb: 'Finish Campus Orientation.',
    earned: (p) => p.quests.orientation?.status === 'done',
  },
  {
    id: 'cartographer',
    name: 'Cartographer',
    blurb: 'Discover ten places.',
    earned: (p) => p.places.length >= 10,
  },
  { id: 'regular', name: 'Regular', blurb: 'Eat five things.', earned: (p) => stat(p, 'eat') >= 5 },
  {
    id: 'striker',
    name: 'Striker',
    blurb: 'Score three goals.',
    earned: (p) => stat(p, 'goal') >= 3,
  },
  {
    id: 'good-company',
    name: 'Good Company',
    blurb: 'Talk to ten people.',
    earned: (p) => stat(p, 'talk') >= 10,
  },
  {
    id: 'plugged-in',
    name: 'Plugged In',
    blurb: 'Attend three campus events.',
    earned: (p) => stat(p, 'attend') >= 3,
  },
  {
    id: 'scholar',
    name: 'Scholar',
    blurb: 'Pass five minigames with 75 or better.',
    earned: (p) => stat(p, 'minigame-pass') >= 5,
  },
  {
    id: 'feather-finder',
    name: 'Feather Finder',
    blurb: 'Find six golden feathers.',
    earned: (p) => featherCount(p) >= 6,
  },
  {
    id: 'well-rounded',
    name: 'Well Rounded',
    blurb: 'Finish seven journal entries.',
    earned: (p) => questsDone(p) >= 7,
  },
  {
    id: 'legend',
    name: 'Campus Legend',
    blurb: 'Finish every journal entry.',
    earned: (p) => questsDone(p) >= QUESTS.length,
  },
];

export const featherCount = (progress: Progress): number =>
  progress.pickups.filter((id) => id.startsWith('feather:')).length;

export type ProgressEffect =
  | { type: 'step'; quest: Quest; step: QuestStep; index: number }
  | { type: 'quest-done'; quest: Quest }
  | { type: 'achievement'; achievement: Achievement };

export interface ProgressResult {
  progress: Progress;
  inventory: Inventory;
  effects: ProgressEffect[];
}

function matches(step: QuestStep, event: GameEvent): boolean {
  if (step.on !== event.type) return false;
  const fields = event as unknown as Record<string, unknown>;
  for (const [key, expected] of Object.entries(step.match ?? {}))
    if (fields[key] !== expected) return false;
  for (const [key, minimum] of Object.entries(step.min ?? {}))
    if (typeof fields[key] !== 'number' || (fields[key] as number) < minimum) return false;
  return true;
}

export function stepCount(step: QuestStep, state: QuestProgress, progress: Progress): number {
  if (step.derive === 'feathers') return featherCount(progress);
  if (step.derive === 'places') return progress.places.length;
  return state.count;
}

function settle(result: ProgressResult): ProgressResult {
  let { progress, inventory } = result;
  const { effects } = result;
  for (const quest of QUESTS) {
    let state = progress.quests[quest.id];
    while (state?.status === 'active') {
      const step = quest.steps[state.step];
      if (stepCount(step, state, progress) < (step.count ?? 1)) break;
      const next = state.step + 1;
      effects.push({ type: 'step', quest, step, index: state.step });
      if (next < quest.steps.length) state = { status: 'active', step: next, count: 0 };
      else {
        state = { status: 'done', step: next, count: 0 };
        effects.push({ type: 'quest-done', quest });
        progress = {
          ...progress,
          feathers: progress.feathers + quest.reward.feathers,
          xp: progress.xp + quest.reward.xp,
          tracked: progress.tracked === quest.id ? null : progress.tracked,
        };
        for (const item of quest.reward.items ?? []) inventory = addItem(inventory, item);
      }
      progress = { ...progress, quests: { ...progress.quests, [quest.id]: state } };
    }
  }
  for (const achievement of ACHIEVEMENTS) {
    if (progress.achievements.includes(achievement.id) || !achievement.earned(progress)) continue;
    progress = {
      ...progress,
      achievements: [...progress.achievements, achievement.id],
      feathers: progress.feathers + 10,
    };
    effects.push({ type: 'achievement', achievement });
  }
  return { progress, inventory, effects };
}

/** Pure reducer: applies one gameplay event to every active quest, then settles rewards. */
export function applyEvent(
  progress: Progress,
  inventory: Inventory,
  event: GameEvent,
): ProgressResult {
  const stats = { ...progress.stats };
  if (event.type !== 'sit') stats[event.type] = (stats[event.type] ?? 0) + 1;
  if (event.type === 'minigame' && event.score >= 75)
    stats['minigame-pass'] = (stats['minigame-pass'] ?? 0) + 1;
  let next: Progress = { ...progress, stats };
  if (event.type === 'discover' && !next.places.includes(event.place))
    next = { ...next, places: [...next.places, event.place], xp: next.xp + 10 };
  if (event.type === 'collect' && !next.pickups.includes(event.pickup))
    next = { ...next, pickups: [...next.pickups, event.pickup], xp: next.xp + 5 };
  const quests = { ...next.quests };
  for (const quest of QUESTS) {
    const state = quests[quest.id];
    if (state?.status !== 'active') continue;
    const step = quest.steps[state.step];
    if (!step.derive && matches(step, event))
      quests[quest.id] = { ...state, count: state.count + 1 };
  }
  return settle({ progress: { ...next, quests }, inventory, effects: [] });
}

export function startQuest(
  progress: Progress,
  inventory: Inventory,
  questId: string,
): ProgressResult | null {
  if (!getQuest(questId) || progress.quests[questId]) return null;
  let items = inventory;
  if (questId === 'special-delivery') items = addItem(items, 'sealed-letter');
  return settle({
    progress: {
      ...progress,
      tracked: questId,
      quests: { ...progress.quests, [questId]: { status: 'active', step: 0, count: 0 } },
    },
    inventory: items,
    effects: [],
  });
}

/** Quest items are handed over when their quest completes. */
export const QUEST_ITEMS: Record<string, string[]> = {
  'lost-and-found': ['lost-keys', 'lost-headphones', 'lost-sketchbook'],
  'special-delivery': ['sealed-letter'],
};
