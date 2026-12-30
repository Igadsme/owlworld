import { describe, expect, it } from 'vitest';
import { addItem, getItem, ITEMS, removeItem } from '../../shared/activities/items';
import {
  ACHIEVEMENTS,
  applyEvent,
  emptyProgress,
  EXPLORER_GOAL,
  getQuest,
  levelFor,
  QUESTS,
  startQuest,
  xpForLevel,
  type GameEvent,
  type Progress,
} from '../../shared/activities/quests';
import { playMinigame, startMinigame, type MinigameState } from '../../shared/activities/minigames';
import { DIALOGUE } from '../../shared/npc/dialogue';
import { getZone, ZONE_IDS } from '../../shared/world/zones';
import { CAMPUS_IDS, getPlaces } from '../../shared/world/campus';
import { EVENTS } from '../../shared/env/events';

const PLACES = CAMPUS_IDS.flatMap((id) => getPlaces(id).map((place) => place.id));

describe('inventory', () => {
  it('stacks up to the limit and removes only what exists', () => {
    let bag = addItem({}, 'coffee', 3);
    bag = addItem(bag, 'coffee', 9);
    expect(bag.coffee).toBe(getItem('coffee')!.maxStack);
    expect(removeItem(bag, 'coffee', 99)).toBeNull();
    expect(removeItem(bag, 'coffee', 5)).toEqual({});
    expect(removeItem(bag, 'coffee', 0)).toBeNull();
    expect(addItem(bag, 'made-up')).toBe(bag);
    expect(addItem(bag, 'pie', -4)).toBe(bag);
  });
});

describe('quests', () => {
  const start = (id: string, progress = emptyProgress()) => startQuest(progress, {}, id)!;

  it('advance in order, count repeats, and pay out exactly once', () => {
    let { progress, inventory } = start('orientation');
    const events: GameEvent[] = [
      { type: 'enter', zone: 'kennesaw/carmichael-student-center' },
      { type: 'discover', place: 'kennesaw:campus-green' },
      { type: 'interact', tag: 'board' },
      { type: 'enter', zone: 'kennesaw/carmichael-student-center' },
      { type: 'interact', tag: 'info-desk' },
      { type: 'talk', npc: 'rowan' },
      { type: 'talk', npc: 'rowan' },
    ];
    for (const event of events) ({ progress, inventory } = applyEvent(progress, inventory, event));
    expect(progress.quests.orientation.status).toBe('done');
    expect(inventory['grad-cap']).toBe(1);
    expect(progress.feathers).toBe(20 + 60 + 10);
    expect(progress.achievements).toEqual(['first-steps']);
    expect(progress.tracked).toBeNull();
  });
  it('ignore events that miss a requirement', () => {
    let { progress } = start('warm-up');
    progress = applyEvent(progress, {}, { type: 'interact', tag: 'gym-checkin' }).progress;
    progress = applyEvent(progress, {}, { type: 'minigame', game: 'workout', score: 59 }).progress;
    expect(progress.quests['warm-up']).toMatchObject({ status: 'active', step: 1 });
    progress = applyEvent(progress, {}, { type: 'minigame', game: 'workout', score: 60 }).progress;
    expect(progress.quests['warm-up'].status).toBe('done');
  });
  it('credit discoveries made before the quest began', () => {
    let progress: Progress = { ...emptyProgress(), places: PLACES.slice(0, EXPLORER_GOAL - 1) };
    progress = start('campus-explorer', progress).progress;
    expect(progress.quests['campus-explorer'].step).toBe(0);
    progress = applyEvent(
      progress,
      {},
      { type: 'discover', place: PLACES[EXPLORER_GOAL] },
    ).progress;
    expect(progress.places).toHaveLength(EXPLORER_GOAL);
    expect(progress.quests['campus-explorer'].step).toBe(1);
  });
  it('cannot be started twice or invented', () => {
    const { progress } = start('pop-quiz');
    expect(startQuest(progress, {}, 'pop-quiz')).toBeNull();
    expect(startQuest(progress, {}, 'free-money')).toBeNull();
  });
  it('do not mutate their input', () => {
    const progress = Object.freeze(emptyProgress());
    applyEvent(progress, Object.freeze({}), { type: 'discover', place: 'kennesaw:campus-green' });
    expect(progress.places).toEqual([]);
  });
  it('only ask for things that exist in the world', () => {
    const tags = new Set<string | undefined>(
      ZONE_IDS.flatMap((id) => getZone(id).interactables.map((item) => item.tag)),
    );
    const games = new Set(
      ZONE_IDS.flatMap((id) => getZone(id).interactables.map((i) => i.minigame)),
    );
    const places = new Set(PLACES);
    for (const quest of QUESTS) {
      for (const item of quest.reward.items ?? []) expect(getItem(item), item).toBeDefined();
      for (const step of quest.steps) {
        const match = step.match ?? {};
        if (match.tag) expect(tags.has(String(match.tag)), `${quest.id}: ${match.tag}`).toBe(true);
        if (match.game) expect(games.has(match.game as never), `${quest.id}`).toBe(true);
        if (match.npc) expect(DIALOGUE[String(match.npc)], `${quest.id}`).toBeDefined();
        if (match.place) expect(places.has(String(match.place))).toBe(true);
        if (match.event) expect(EVENTS.some((event) => event.id === match.event)).toBe(true);
      }
    }
    expect(new Set(ITEMS.map((item) => item.id)).size).toBe(ITEMS.length);
  });
  it('awards every achievement for a finished save', () => {
    const progress: Progress = {
      ...emptyProgress(),
      places: PLACES,
      pickups: Array.from({ length: 12 }, (_, i) => `feather:${i + 1}`),
      stats: {
        eat: 5,
        goal: 3,
        basket: 5,
        talk: 10,
        attend: 3,
        'minigame-pass': 5,
        ride: 10,
        gesture: 10,
        hosted: 3,
        'course:cities': 3,
      },
      quests: Object.fromEntries(
        QUESTS.map((quest) => [
          quest.id,
          { status: 'done' as const, step: quest.steps.length, count: 0 },
        ]),
      ),
    };
    const result = applyEvent(progress, {}, { type: 'wave' });
    expect(result.progress.achievements).toHaveLength(ACHIEVEMENTS.length);
  });
  it('maps XP to levels monotonically', () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(-5)).toBe(1);
    for (let level = 1; level < 12; level += 1) {
      expect(levelFor(xpForLevel(level))).toBe(level);
      expect(levelFor(xpForLevel(level + 1) - 1)).toBe(level);
    }
    expect(getQuest('nope')).toBeUndefined();
  });
});

describe('minigames', () => {
  it('scores a quiz without ever sending the answer ahead of time', () => {
    let step = startMinigame('quiz', 5, 0);
    expect(JSON.stringify(step.view)).not.toContain('answer');
    let turns = 0;
    while (step.score === undefined) {
      const state = step.state as Extract<MinigameState, { game: 'quiz' | 'focus' }>;
      const { answer } = state.cards[state.index];
      const option = turns === 0 ? (answer + 1) % 3 : answer;
      step = playMinigame(step.state, { kind: 'answer', option }, 0)!;
      turns += 1;
    }
    expect(turns).toBe(4);
    expect(step.score).toBe(75);
  });
  it('requires the whole debug pattern', () => {
    let step = startMinigame('debug', 9, 0);
    while (step.score === undefined) {
      const { sequence, round } = step.state as Extract<MinigameState, { game: 'debug' }>;
      step = playMinigame(step.state, { kind: 'sequence', pads: sequence.slice(0, round) }, 0)!;
    }
    expect(step.score).toBe(100);
    const wrong = startMinigame('debug', 9, 0);
    expect(playMinigame(wrong.state, { kind: 'sequence', pads: [0] }, 0)?.score).toBe(0);
  });
  it('scores rhythm by accuracy and rejects impossible timing', () => {
    const start = startMinigame('workout', 3, 1000);
    const { beats } = start.state as Extract<MinigameState, { game: 'workout' }>;
    let { state } = start;
    // Claiming a future tap is refused.
    expect(playMinigame(state, { kind: 'tap', at: beats[3] }, 1000 + beats[0])).toBeNull();
    // Finishing before the song ends is refused.
    expect(playMinigame(state, { kind: 'finish' }, 1500)).toBeNull();
    for (const beat of beats)
      state = playMinigame(state, { kind: 'tap', at: beat + 20 }, 1000 + beat + 90)!.state;
    expect(playMinigame(state, { kind: 'finish' }, 1000 + 60_000)?.score).toBe(100);
    // Mashing is refused by the minimum gap, so it cannot beat playing properly.
    let mash = start.state;
    for (let t = 0; t < beats[beats.length - 1]; t += 50) {
      const next = playMinigame(mash, { kind: 'tap', at: t }, 1000 + t);
      if (next) mash = next.state;
    }
    expect(playMinigame(mash, { kind: 'finish' }, 60_000)!.score!).toBeLessThanOrEqual(100);
    expect(playMinigame(mash, { kind: 'answer', option: 1 }, 0)).toBeNull();
    expect(playMinigame(startMinigame('quiz', 1, 0).state, { kind: 'finish' }, 0)).toBeNull();
    expect(playMinigame(startMinigame('debug', 1, 0).state, { kind: 'finish' }, 0)).toBeNull();
  });
});
