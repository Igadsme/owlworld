import { HOUR_MS } from '../env/clock';
import type { Route } from '../nav/route';
import { buildNpcs, type Npc, type ScheduleSlot, type Spot } from './roster';
import { findLeg, walkKey } from './routine';

export interface Roster {
  npcs: Npc[];
  walks: Record<string, Route>;
}

/** Millimetres are plenty, and keep the file the same on every machine. */
const tidy = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (_, item: unknown) =>
      typeof item === 'number' ? Math.round(item * 1000) / 1000 : item,
    ),
  ) as T;

/** Every walk one slot may begin with, whatever the weekday and the weather. */
export const waysBetween = (before: ScheduleSlot, slot: ScheduleSlot): [Spot, Spot][] =>
  [before.spot, before.other?.spot].flatMap((from) =>
    [slot.spot, slot.other?.spot].flatMap((to): [Spot, Spot][] =>
      from && to && from !== to ? [[from, to]] : [],
    ),
  );

/**
 * Plans are made from guessed distances. Now that the real walks are known, nobody may be asked to
 * be somewhere before they can get there: people leave home earlier, set off for the next place a
 * little later, or give up what they would do on a wet day.
 */
function keepPromises({ schedule, walkSpeed }: Npc): void {
  if (schedule.length < 2) return;
  const hours = (from: Spot, to: Spot, slot: ScheduleSlot): number =>
    (findLegOnce(from, to).length / (walkSpeed * (slot.hurry ?? 1))) * (1000 / HOUR_MS);
  const needed = (i: number): number =>
    Math.max(
      0,
      ...waysBetween(schedule[(i + schedule.length - 1) % schedule.length], schedule[i]).map(
        (way) => hours(...way, schedule[i]),
      ),
    );
  schedule.forEach((slot, i) => {
    const next = schedule[(i + 1) % schedule.length];
    if (i === schedule.length - 1) return;
    const spare = slot.activity === 'queueing' ? 0.2 : 0.02;
    const late = slot.at + needed(i) + spare - next.at;
    if (late <= 0) return;
    if (i === 0) slot.at -= late;
    else if (late < 0.35) next.at += late;
    else {
      for (const plan of [slot, schedule[i - 1]]) {
        delete plan.other;
        delete plan.days;
        delete plan.dry;
      }
    }
  });
}

const legs = new Map<string, Route>();
function findLegOnce(from: Spot, to: Spot): Route {
  const key = walkKey(from, to);
  const leg = legs.get(key) ?? findLeg(from, to);
  legs.set(key, leg);
  return leg;
}

/** The contents of `data/roster.json`. */
export function buildRoster(): Roster {
  const plans = tidy(buildNpcs());
  plans.forEach(keepPromises);
  const npcs = tidy(plans);
  const walks: Roster['walks'] = {};
  for (const { schedule } of npcs)
    schedule.forEach((slot, i) => {
      for (const [from, to] of waysBetween(
        schedule[(i + schedule.length - 1) % schedule.length],
        slot,
      ))
        walks[walkKey(from, to)] ??= tidy(findLegOnce(from, to));
    });
  return { npcs, walks };
}
