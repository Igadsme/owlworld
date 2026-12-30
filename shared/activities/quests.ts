import { CLASSES_NEEDED, COURSES, courseKey } from './classes';
import { PITCH } from '../world/anchors';
import { CAMPUS_IDS, getPlaces } from '../world/campus';
import type { CampusId, ZoneId } from '../world/types';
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
  | { type: 'travel'; campus: CampusId }
  | { type: 'ride'; kind: string }
  | { type: 'gesture' }
  | { type: 'join'; what: string; id: string }
  | { type: 'lesson'; course: string; times: number }
  | { type: 'gather'; kind: string; hosting: boolean }
  | { type: 'photo'; people: number }
  | { type: 'goal' }
  | { type: 'basket' }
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
  /** Map marker, outdoors or at the front door of a building. */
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

const door = (zone: ZoneId): QuestStep['marker'] => ({ zone, x: 0, z: 0 });
const at = (zone: CampusId, x: number, z: number): QuestStep['marker'] => ({ zone, x, z });

export const PLACE_COUNT = CAMPUS_IDS.reduce((total, id) => total + getPlaces(id).length, 0);
/** Places to find for Every Corner: a good walk around both campuses, not a door-to-door survey. */
export const EXPLORER_GOAL = 40;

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
        match: { place: 'kennesaw:campus-green' },
        marker: at('kennesaw', 62, -8),
      },
      {
        text: 'Read the event board on the plaza',
        on: 'interact',
        match: { tag: 'board' },
        marker: at('kennesaw', 26.4, 1.4),
      },
      {
        text: 'Go inside Carmichael Student Center',
        on: 'enter',
        match: { zone: 'kennesaw/carmichael-student-center' },
        marker: door('kennesaw/carmichael-student-center'),
      },
      {
        text: 'Ask for a map at the info desk',
        on: 'interact',
        match: { tag: 'info-desk' },
        marker: door('kennesaw/carmichael-student-center'),
      },
      {
        text: 'Report back to Rowan on the plaza',
        on: 'talk',
        match: { npc: 'rowan' },
        marker: at('kennesaw', 36, -2),
      },
    ],
    reward: { feathers: 60, xp: 120, items: ['student-id', 'grad-cap'] },
  },
  {
    id: 'move-in',
    name: 'Move-In Day',
    giver: 'Theo',
    blurb: 'Settle into the show room at Norton Hall in Marietta.',
    category: 'welcome',
    steps: [
      {
        text: 'Go inside Norton Hall on the Marietta Campus',
        on: 'enter',
        match: { zone: 'marietta/norton-hall' },
        marker: door('marietta/norton-hall'),
      },
      {
        text: 'Unpack a box at your bunk in the show room',
        on: 'interact',
        match: { tag: 'unpack' },
        marker: door('marietta/norton-hall'),
      },
      {
        text: 'Rest on a bed for 5 seconds',
        on: 'sit',
        match: { tag: 'bed' },
        min: { seconds: 5 },
        marker: door('marietta/norton-hall'),
      },
      {
        text: 'Check in with Theo in the lobby',
        on: 'talk',
        match: { npc: 'theo' },
        marker: door('marietta/norton-hall'),
      },
    ],
    reward: { feathers: 35, xp: 70 },
  },
  {
    id: 'campus-explorer',
    name: 'Every Corner',
    giver: 'Sal',
    blurb: `Find ${EXPLORER_GOAL} of the ${PLACE_COUNT} named places on the two campuses.`,
    category: 'discovery',
    steps: [
      { text: 'Discover named places', on: 'discover', derive: 'places', count: EXPLORER_GOAL },
      { text: 'Tell Sal what you found', on: 'talk', match: { npc: 'sal' } },
    ],
    reward: { feathers: 120, xp: 200, items: ['postcard'] },
  },
  {
    id: 'quiet-hours',
    name: 'Quiet Hours',
    giver: 'Marisol',
    blurb: 'A proper study session at Sturgis Library.',
    category: 'academics',
    steps: [
      {
        text: 'Check out a book at the circulation desk',
        on: 'interact',
        match: { tag: 'checkout' },
        marker: door('kennesaw/sturgis-library'),
      },
      {
        text: 'Sit and read for 20 seconds',
        on: 'sit',
        match: { tag: 'study' },
        min: { seconds: 20 },
        marker: door('kennesaw/sturgis-library'),
      },
      {
        text: 'Finish a focus session with 60 or better',
        on: 'minigame',
        match: { game: 'focus' },
        min: { score: 60 },
        marker: door('kennesaw/sturgis-library'),
      },
    ],
    reward: { feathers: 50, xp: 110, items: ['notebook'] },
  },
  {
    id: 'pop-quiz',
    name: 'Pop Quiz',
    giver: 'Professor Okafor',
    blurb: 'Kennesaw Hall. Four questions. No pressure.',
    category: 'academics',
    steps: [
      {
        text: 'Take a seat in a classroom',
        on: 'sit',
        match: { tag: 'classroom' },
        min: { seconds: 2 },
        marker: door('kennesaw/kennesaw-hall'),
      },
      {
        text: 'Score 75 or better on the quiz',
        on: 'minigame',
        match: { game: 'quiz' },
        min: { score: 75 },
        marker: door('kennesaw/kennesaw-hall'),
      },
    ],
    reward: { feathers: 45, xp: 100, items: ['sticker'] },
  },
  {
    id: 'debug-duty',
    name: 'Debug Duty',
    giver: 'Dr. Lindqvist',
    blurb: 'Re-sync the bell scheduler in the Atrium Building.',
    category: 'academics',
    steps: [
      {
        text: 'Repeat the full signal pattern at a lab computer',
        on: 'minigame',
        match: { game: 'debug' },
        min: { score: 100 },
        marker: door('marietta/atrium-building'),
      },
      {
        text: 'Tell Dr. Lindqvist it is fixed',
        on: 'talk',
        match: { npc: 'lindqvist' },
        marker: door('marietta/atrium-building'),
      },
    ],
    reward: { feathers: 55, xp: 120 },
  },
  {
    id: 'lunch-rush',
    name: 'Lunch Rush',
    giver: 'Chef Dez',
    blurb: 'Eat two proper meals at The Commons, sitting down.',
    category: 'campus life',
    steps: [
      {
        text: 'Pick up food from the serving line',
        on: 'interact',
        match: { tag: 'meal' },
        marker: door('kennesaw/the-commons'),
      },
      {
        text: 'Sit at a table and eat',
        on: 'eat',
        match: { seated: true, zone: 'kennesaw/the-commons' },
        count: 2,
        marker: door('kennesaw/the-commons'),
      },
    ],
    reward: { feathers: 30, xp: 60 },
  },
  {
    id: 'warm-up',
    name: 'Warm-Up',
    giver: 'Coach Imani',
    blurb: 'Earn your towel at the Recreation and Wellness Center.',
    category: 'recreation',
    steps: [
      {
        text: 'Check in at the front desk',
        on: 'interact',
        match: { tag: 'gym-checkin' },
        marker: door('marietta/recreation-wellness-center'),
      },
      {
        text: 'Score 60 or better on a workout',
        on: 'minigame',
        match: { game: 'workout' },
        min: { score: 60 },
        marker: door('marietta/recreation-wellness-center'),
      },
    ],
    reward: { feathers: 40, xp: 80 },
  },
  {
    id: 'top-corner',
    name: 'Top Corner',
    giver: 'Coach Imani',
    blurb: 'Put one in the net on the Marietta pitch.',
    category: 'recreation',
    steps: [{ text: 'Score a goal', on: 'goal', marker: at('marietta', PITCH.x, PITCH.z) }],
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
        text: 'Find the keys by University Hall',
        on: 'collect',
        match: { pickup: 'lost:keys' },
        marker: at('kennesaw', -149.5, -94.5),
      },
      {
        text: 'Find the headphones by the Legacy Gazebo',
        on: 'collect',
        match: { pickup: 'lost:headphones' },
        marker: at('kennesaw', -189.5, -99.5),
      },
      {
        text: 'Find the sketchbook on the Campus Green',
        on: 'collect',
        match: { pickup: 'lost:sketchbook' },
        marker: at('kennesaw', 60.5, -13.5),
      },
      {
        text: 'Return everything to June at the info desk',
        on: 'talk',
        match: { npc: 'june' },
        marker: door('kennesaw/carmichael-student-center'),
      },
    ],
    reward: { feathers: 65, xp: 130 },
  },
  {
    id: 'special-delivery',
    name: 'Special Delivery',
    giver: 'Sal',
    blurb: 'Carry a letter to Kennesaw Hall. Do not bend it.',
    category: 'campus life',
    steps: [
      {
        text: 'Deliver the letter to Professor Okafor',
        on: 'talk',
        match: { npc: 'okafor' },
        marker: door('kennesaw/kennesaw-hall'),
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
    blurb: 'Catch a Sunset Session, 6 PM at the Legacy Gazebo.',
    category: 'campus life',
    steps: [
      {
        text: 'Take a stone seat at the Legacy Gazebo',
        on: 'sit',
        match: { tag: 'amphitheater' },
        min: { seconds: 3 },
        marker: at('kennesaw', -172, -112),
      },
      {
        text: 'Stay for a song during Sunset Sessions',
        on: 'attend',
        match: { event: 'sunset-sessions' },
        marker: at('kennesaw', -184, -112),
      },
      {
        text: 'Dance near other people',
        on: 'emote',
        match: { emote: 'dance' },
        min: { audience: 1 },
        marker: at('kennesaw', -184, -112),
      },
    ],
    reward: { feathers: 55, xp: 110 },
  },
  {
    id: 'two-campuses',
    name: 'Two Campuses',
    giver: 'Rowan',
    blurb: 'Ride the shuttle and meet the other half of the university.',
    category: 'welcome',
    steps: [
      {
        text: 'Ride the shuttle to the Marietta Campus',
        on: 'travel',
        match: { campus: 'marietta' },
        marker: at('kennesaw', 32, -167),
      },
      {
        text: 'Find the Globe',
        on: 'discover',
        match: { place: 'marietta:artwork-0' },
        marker: at('marietta', 47, -249),
      },
      {
        text: 'Go inside the Atrium Building',
        on: 'enter',
        match: { zone: 'marietta/atrium-building' },
        marker: door('marietta/atrium-building'),
      },
      {
        text: 'Say hello to Nadia near the Globe',
        on: 'talk',
        match: { npc: 'nadia' },
        marker: at('marietta', 41, -240),
      },
    ],
    reward: { feathers: 60, xp: 130 },
  },
  {
    id: 'getting-around',
    name: 'Getting Around',
    giver: 'Rowan',
    blurb: 'Your feet are not the only way across campus.',
    category: 'discovery',
    steps: [
      {
        text: 'Ride a bicycle. Two stand beside the road next to Carmichael',
        on: 'ride',
        match: { kind: 'bike' },
        marker: at('kennesaw', 9, 8),
      },
      {
        text: 'Board a campus shuttle at a stop',
        on: 'ride',
        match: { kind: 'shuttle' },
        marker: at('kennesaw', 7, -14),
      },
    ],
    reward: { feathers: 40, xp: 90 },
  },
  {
    id: 'first-class',
    name: 'First Day of Class',
    giver: 'Professor Okafor',
    blurb: 'Pick something you know nothing about, and turn up.',
    category: 'academics',
    steps: [
      {
        text: 'Sign up for a class on your phone, under Calendar',
        on: 'join',
        match: { what: 'class' },
      },
      { text: 'Take a seat in the building while your class is on', on: 'lesson' },
    ],
    reward: { feathers: 50, xp: 110 },
  },
  {
    id: 'join-in',
    name: 'Join In',
    giver: 'June',
    blurb: 'Clubs are how strangers turn into the people you eat lunch with.',
    category: 'campus life',
    steps: [
      {
        text: 'Join a club on your phone, under Calendar',
        on: 'join',
        match: { what: 'club' },
      },
      {
        text: 'Take a group picture with at least two others in it',
        on: 'photo',
        min: { people: 2 },
      },
    ],
    reward: { feathers: 45, xp: 90 },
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
        marker: door('kennesaw/sturgis-library'),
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

/**
 * Reads progress saved by any release. Places from the fictional campus are dropped, and a quest
 * that has fewer steps than it used to resumes at its last one.
 */
export function readProgress(saved: Partial<Progress> | null | undefined): Progress {
  const progress = { ...emptyProgress(), ...saved };
  const quests = Object.fromEntries(
    Object.entries(progress.quests).flatMap(([id, state]) => {
      const quest = getQuest(id);
      if (!quest) return [];
      const last = quest.steps.length - 1;
      return [
        [
          id,
          state.status === 'active' && state.step > last
            ? { ...state, step: last, count: 0 }
            : state,
        ],
      ];
    }),
  );
  return { ...progress, quests, places: progress.places.filter((id) => id.includes(':')) };
}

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
    id: 'nothing-but-net',
    name: 'Nothing but Net',
    blurb: 'Score five baskets.',
    earned: (p) => stat(p, 'basket') >= 5,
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
    id: 'enrolled',
    name: 'Course Complete',
    blurb: 'Go to every class of a course you signed up for.',
    earned: (p) => COURSES.some(({ id }) => stat(p, courseKey(id)) >= CLASSES_NEEDED),
  },
  {
    id: 'good-host',
    name: 'Good Host',
    blurb: 'Bring people together three times.',
    earned: (p) => stat(p, 'hosted') >= 3,
  },
  {
    id: 'well-met',
    name: 'Well Met',
    blurb: 'Shake hands, high five, or hug ten times.',
    earned: (p) => stat(p, 'gesture') >= 10,
  },
  {
    id: 'commuter',
    name: 'Commuter',
    blurb: 'Ride or drive ten times.',
    earned: (p) => stat(p, 'ride') >= 10,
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
  if (event.type === 'gather' && event.hosting) stats.hosted = (stats.hosted ?? 0) + 1;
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
