import type { Route } from '../nav/route';
import roster from './data/roster.json';
import { unpackRoster, type PackedRoster } from './pack';
import type { Npc, Spot } from './roster';

export type { Npc, NpcActivity, NpcRole, ScheduleSlot, Spot } from './roster';

/** Everyone on campus and every walk between two of their places. Written by `npm run npcs`. */
const { npcs, walk } = unpackRoster(roster as unknown as PackedRoster);

export const getNpcs = (): Npc[] => npcs;
export const getWalk = (from: Spot, to: Spot): Route | undefined => walk(from, to);

const npcIndex = new Map(npcs.map((npc) => [npc.id, npc]));
export const getNpc = (id: string): Npc | undefined => npcIndex.get(id);
