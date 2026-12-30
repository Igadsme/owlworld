import { createRng } from '../core/math';
import type { MinigameId } from '../world/types';

export interface Card {
  question: string;
  options: [string, string, string];
  answer: number;
}

export const QUIZ_CARDS: Card[] = [
  {
    question: 'Where is the Globe?',
    options: ['Marietta Campus', 'Kennesaw Campus', 'The library'],
    answer: 0,
  },
  {
    question: 'How do you get to the other campus?',
    options: ['The lift', 'The shuttle', 'A tunnel'],
    answer: 1,
  },
  {
    question: 'Where do Sunset Sessions happen?',
    options: ['The Commons', 'Sturgis Library', 'Legacy Gazebo'],
    answer: 2,
  },
  {
    question: 'What is the open lawn in the middle of the Kennesaw Campus called?',
    options: ['Campus Green', 'Owl Meadow', 'North Field'],
    answer: 0,
  },
  {
    question: 'What currency does the bookstore take?',
    options: ['Acorns', 'Feathers', 'Twigs'],
    answer: 1,
  },
  {
    question: 'Who runs the kitchen at The Commons?',
    options: ['Coach Imani', 'Marisol', 'Chef Dez'],
    answer: 2,
  },
  {
    question: 'How long is one campus hour in real time?',
    options: ['Two minutes', 'Ten minutes', 'One hour'],
    answer: 0,
  },
  {
    question: 'Which hall is on the Marietta Campus?',
    options: ['University Hall', 'Norton Hall', 'Burruss Building'],
    answer: 1,
  },
  {
    question: 'What is taught beside the Globe?',
    options: ['Medicine', 'Law', 'Architecture'],
    answer: 2,
  },
  {
    question: 'Where does Rowan greet new people?',
    options: ['On the plaza', 'In the lift', 'At the shuttle stop'],
    answer: 0,
  },
  {
    question: 'How many golden feathers are hidden on campus?',
    options: ['Seven', 'Twelve', 'Twenty'],
    answer: 1,
  },
  { question: 'Who looks after the trees?', options: ['Theo', 'Kit', 'Sal'], answer: 2 },
];

const FLASHCARDS: Card[] = [
  {
    question: 'Mitochondria are best known for producing...',
    options: ['ATP', 'Chlorophyll', 'DNA'],
    answer: 0,
  },
  { question: 'A haiku has how many lines?', options: ['Five', 'Three', 'Seven'], answer: 1 },
  { question: 'The derivative of x squared is...', options: ['x', 'x cubed', '2x'], answer: 2 },
  {
    question: 'Supply rises, demand holds. Price tends to...',
    options: ['Fall', 'Rise', 'Stay fixed'],
    answer: 0,
  },
  { question: 'Binary 1010 equals decimal...', options: ['8', '10', '12'], answer: 1 },
  {
    question: 'Which planet has the shortest year?',
    options: ['Mars', 'Venus', 'Mercury'],
    answer: 2,
  },
  {
    question: 'A primary source is...',
    options: ['A firsthand account', 'A textbook', 'A review'],
    answer: 0,
  },
  { question: 'Water boils at sea level at...', options: ['90 C', '100 C', '120 C'], answer: 1 },
  {
    question: 'Which gas do plants take in for photosynthesis?',
    options: ['Oxygen', 'Nitrogen', 'Carbon dioxide'],
    answer: 2,
  },
  {
    question: 'Iambic pentameter has how many beats per line?',
    options: ['Five', 'Four', 'Eight'],
    answer: 0,
  },
];

export const MINIGAME_NAMES: Record<MinigameId, string> = {
  quiz: 'Pop Quiz',
  focus: 'Focus Session',
  debug: 'Signal Sync',
  workout: 'Tempo Run',
};

const CARD_COUNT: Record<'quiz' | 'focus', number> = { quiz: 4, focus: 5 };
export const DEBUG_START = 3;
export const DEBUG_GOAL = 6;
const BEATS = 12;
const BEAT_WINDOW_MS = 260;

export type MinigameState =
  | { game: 'quiz' | 'focus'; cards: Card[]; index: number; correct: number }
  | { game: 'debug'; sequence: number[]; round: number }
  | { game: 'workout'; startedAt: number; beats: number[]; hits: number[]; lastTap: number };

export type MinigameView =
  | {
      game: 'quiz' | 'focus';
      question: string;
      options: string[];
      index: number;
      total: number;
      /** Correct option of the previous card, for feedback. */
      previous?: { chosen: number; answer: number };
    }
  | { game: 'debug'; sequence: number[]; round: number; goal: number }
  /** Beat times are milliseconds after the message arrives. */
  | { game: 'workout'; beats: number[]; window: number };

export type MinigameInput =
  | { kind: 'answer'; option: number }
  | { kind: 'sequence'; pads: number[] }
  | { kind: 'tap'; at: number }
  | { kind: 'finish' };

export interface MinigameStep {
  state: MinigameState;
  view?: MinigameView;
  /** Present when the round is over, 0..100. */
  score?: number;
}

function cardView(
  state: Extract<MinigameState, { cards: Card[] }>,
  previous?: { chosen: number; answer: number },
): MinigameView {
  const card = state.cards[state.index];
  return {
    game: state.game,
    question: card.question,
    options: [...card.options],
    index: state.index,
    total: state.cards.length,
    ...(previous ? { previous } : {}),
  };
}

const debugView = (state: Extract<MinigameState, { game: 'debug' }>): MinigameView => ({
  game: 'debug',
  sequence: state.sequence.slice(0, state.round),
  round: state.round,
  goal: DEBUG_GOAL,
});

export function startMinigame(game: MinigameId, seed: number, now: number): MinigameStep {
  const rng = createRng(seed);
  if (game === 'quiz' || game === 'focus') {
    const deck = [...(game === 'quiz' ? QUIZ_CARDS : FLASHCARDS)];
    const cards: Card[] = [];
    while (cards.length < CARD_COUNT[game])
      cards.push(...deck.splice(Math.floor(rng() * deck.length), 1));
    const state: MinigameState = { game, cards, index: 0, correct: 0 };
    return { state, view: cardView(state) };
  }
  if (game === 'debug') {
    const sequence = Array.from({ length: DEBUG_GOAL }, () => Math.floor(rng() * 4));
    const state: MinigameState = { game, sequence, round: DEBUG_START };
    return { state, view: debugView(state) };
  }
  const beats: number[] = [];
  let time = 2500;
  for (let i = 0; i < BEATS; i += 1) {
    beats.push(Math.round(time));
    time += 1100 - i * 45 + (rng() < 0.25 ? 350 : 0);
  }
  return {
    state: { game, startedAt: now, beats, hits: [], lastTap: -1000 },
    view: { game, beats, window: BEAT_WINDOW_MS },
  };
}

/** Advances a minigame. Returns null when the input makes no sense for the current state. */
export function playMinigame(
  state: MinigameState,
  input: MinigameInput,
  now: number,
): MinigameStep | null {
  if (state.game === 'quiz' || state.game === 'focus') {
    if (input.kind !== 'answer') return null;
    const card = state.cards[state.index];
    const correct = state.correct + (input.option === card.answer ? 1 : 0);
    const next = { ...state, correct, index: state.index + 1 };
    if (next.index >= state.cards.length)
      return { state: next, score: Math.round((correct / state.cards.length) * 100) };
    return { state: next, view: cardView(next, { chosen: input.option, answer: card.answer }) };
  }
  if (state.game === 'debug') {
    if (input.kind !== 'sequence') return null;
    const expected = state.sequence.slice(0, state.round);
    const right =
      input.pads.length === expected.length && input.pads.every((pad, i) => pad === expected[i]);
    if (!right)
      return {
        state,
        score: Math.round(((state.round - DEBUG_START) / (DEBUG_GOAL - DEBUG_START + 1)) * 100),
      };
    const next = { ...state, round: state.round + 1 };
    return next.round > DEBUG_GOAL
      ? { state: next, score: 100 }
      : { state: next, view: debugView(next) };
  }
  if (state.game === 'workout') {
    if (input.kind === 'finish') {
      const last = state.beats[state.beats.length - 1];
      // Finishing early would skip the misses, so the clock must have run out.
      if (now - state.startedAt < last - 500) return null;
      const total = state.hits.reduce((sum, hit) => sum + hit, 0);
      return { state, score: Math.round((total / state.beats.length) * 100) };
    }
    if (input.kind !== 'tap') return null;
    const elapsed = now - state.startedAt;
    // The client reports when it tapped; the claim must fit the server clock plus network delay.
    if (input.at > elapsed + 250 || input.at < elapsed - 1500) return null;
    if (input.at - state.lastTap < 200) return null;
    let quality = 0;
    let target = -1;
    state.beats.forEach((beat, i) => {
      const error = Math.abs(beat - input.at);
      if (error > BEAT_WINDOW_MS || state.hits[i] !== undefined) return;
      const value = error < 110 ? 1 : 0.7;
      if (value > quality) {
        quality = value;
        target = i;
      }
    });
    const hits = [...state.hits];
    if (target >= 0) hits[target] = quality;
    return { state: { ...state, hits, lastTap: input.at } };
  }
  return null;
}
