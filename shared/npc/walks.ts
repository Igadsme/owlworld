import { HOUR_MS } from '../env/clock';
import type { Route } from '../nav/route';
import { keyOf, packRoster, walkKey, type PackedRoster, type Roster } from './pack';
import { buildNpcs, queues, type Npc, type ScheduleSlot, type Spot } from './roster';
import { findLeg, homeOf } from './routine';

/** Millimetres are plenty, and keep the file the same on every machine. */
const tidy = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (_, item: unknown) =>
      typeof item === 'number' ? Math.round(item * 1000) / 1000 : item,
    ),
  ) as T;

/** Every kind of day somebody has. */
export const plansOf = ({ schedule, plans }: Npc): ScheduleSlot[][] => [
  schedule,
  ...Object.values(plans ?? {}),
];

/** What comes before a slot. Whatever the day is like, it starts at home. */
export const slotBefore = (npc: Npc, plan: ScheduleSlot[], index: number): ScheduleSlot =>
  index > 0 ? plan[index - 1] : homeOf(npc);

/** Every walk one slot may begin with, whatever the weekday and the weather. */
export const waysBetween = (before: ScheduleSlot, slot: ScheduleSlot): [Spot, Spot][] =>
  [before.front ?? before.spot, before.other?.spot].flatMap((from) =>
    [slot.spot, slot.other?.spot].flatMap((to): [Spot, Spot][] =>
      from && to && keyOf(from) !== keyOf(to) ? [[from, to]] : [],
    ),
  );

const legs = new Map<string, Route>();
function findLegOnce(from: Spot, to: Spot): Route {
  const key = walkKey(from, to);
  const leg = legs.get(key) ?? findLeg(from, to);
  legs.set(key, leg);
  return leg;
}

/** Hours the longest of a slot's possible walks takes. */
const hoursTo = (npc: Npc, before: ScheduleSlot, slot: ScheduleSlot): number =>
  Math.max(
    0,
    ...waysBetween(before, slot).map(
      ([from, to]) =>
        (findLegOnce(from, to).length / (npc.walkSpeed * (slot.hurry ?? 1))) * (1000 / HOUR_MS),
    ),
  );

/**
 * Plans are made from guessed distances. Now that the real walks are known, nobody may be asked to
 * be somewhere before they can get there: people leave home earlier, set off for the next place a
 * little later, or give up what they would do on a wet day.
 */
function keepPromises(npc: Npc, plan: ScheduleSlot[]): void {
  if (plan.length < 2) return;
  plan.forEach((slot, i) => {
    const next = plan[i + 1];
    if (!next) return;
    const before = slotBefore(npc, plan, i);
    const spare = slot.activity === 'queueing' ? 0.2 : 0.02;
    const late = slot.at + hoursTo(npc, before, slot) + spare - next.at;
    if (late <= 0) return;
    if (i === 0) slot.at -= late;
    else if (late < 0.35) next.at += late;
    else {
      for (const item of [slot, plan[i - 1]]) {
        delete item.other;
        delete item.days;
        delete item.dry;
      }
    }
  });
}

/** Hours at the counter for one person. */
const SERVED = 0.1;

/**
 * Lets the lines at the counters move. Whoever comes joins the end, everybody closes up when the
 * first is served, and who finds the line full goes straight to a table.
 */
function serve(plans: { npc: Npc; plan: ScheduleSlot[] }[]): void {
  const lines = new Map<string, Spot[]>();
  const lineOf = (spot: Spot): Spot[] | undefined => {
    const at = ({ zone, x, z }: Spot): string => `${zone} ${x.toFixed(1)} ${z.toFixed(1)}`;
    if (!lines.has(at(spot)))
      for (const line of queues(spot.zone, spot.place).map(tidy))
        for (const place of line) lines.set(at(place), line);
    return lines.get(at(spot));
  };
  const guests = plans.flatMap(({ npc, plan }) =>
    plan.flatMap((slot, i) => {
      if (slot.activity !== 'queueing') return [];
      const arrives = slot.at + hoursTo(npc, slotBefore(npc, plan, i), slot);
      return [{ npc, plan, slot, arrives }];
    }),
  );
  guests.sort((a, b) => a.arrives - b.arrives);
  const done = new Map<Spot[], number[]>();
  for (const { npc, plan, slot, arrives } of guests) {
    const line = lineOf(slot.spot);
    if (!line) throw new Error(`Nobody can line up at ${keyOf(slot.spot)}`);
    const before = done.get(line) ?? [];
    const waiting = before.filter((hour) => hour > arrives - 0.02);
    const table = plan[plan.indexOf(slot) + 1];
    if (waiting.length >= line.length) {
      table.at = slot.at;
      plan.splice(plan.indexOf(slot), 1);
      continue;
    }
    const finished = Math.max(arrives, before.at(-1) ?? 0) + SERVED;
    done.set(line, [...before, finished]);
    slot.spot = line[waiting.length];
    slot.due = slot.at + hoursTo(npc, slotBefore(npc, plan, plan.indexOf(slot)), slot);
    if (waiting.length > 0) {
      // A moment after somebody has left with their tray.
      slot.moves = waiting.map((hour) => hour + 0.01);
      slot.front = line[0];
    }
    table.at = finished;
  }
}

/** Everybody's days and every walk in them. */
export function planRoster(): Roster {
  const plans = tidy(buildNpcs());
  for (const npc of plans) for (const plan of plansOf(npc)) keepPromises(npc, plan);
  serve(plans.map((npc) => ({ npc, plan: npc.schedule })));
  for (const kind of ['exams', 'break'] as const)
    serve(plans.flatMap((npc) => (npc.plans?.[kind] ? [{ npc, plan: npc.plans[kind] }] : [])));
  const npcs = tidy(plans);
  const walks = new Map<string, Roster['walks'][number]>();
  for (const npc of npcs)
    for (const plan of plansOf(npc))
      plan.forEach((slot, i) => {
        for (const [from, to] of waysBetween(slotBefore(npc, plan, i), slot)) {
          const key = walkKey(from, to);
          if (!walks.has(key)) walks.set(key, { from, to, route: findLegOnce(from, to) });
        }
      });
  return { npcs, walks: [...walks.values()] };
}

/** The contents of `data/roster.json`. */
export const buildRoster = (): PackedRoster => packRoster(planRoster());
