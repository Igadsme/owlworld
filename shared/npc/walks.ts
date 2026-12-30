import type { Route } from '../nav/route';
import { buildNpcs, type Npc } from './roster';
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

/** The contents of `data/roster.json`. */
export function buildRoster(): Roster {
  const npcs = tidy(buildNpcs());
  const walks: Roster['walks'] = {};
  for (const { schedule } of npcs)
    schedule.forEach(({ spot }, i) => {
      const from = schedule[(i + schedule.length - 1) % schedule.length].spot;
      if (from === spot) return;
      walks[walkKey(from, spot)] ??= tidy(findLeg(from, spot));
    });
  return { npcs, walks };
}
