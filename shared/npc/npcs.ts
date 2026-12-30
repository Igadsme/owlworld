import type { Route } from '../nav/route';
import roster from './data/roster.json';
import type { Npc } from './roster';

export type { Npc, NpcActivity, NpcRole, ScheduleSlot, Spot } from './roster';

/** Everyone on campus and every walk between two of their places. Written by `npm run npcs`. */
const { npcs, walks } = roster as unknown as { npcs: Npc[]; walks: Record<string, Route> };

export const getNpcs = (): Npc[] => npcs;
export const getWalk = (key: string): Route | undefined => walks[key];

const npcIndex = new Map(npcs.map((npc) => [npc.id, npc]));
export const getNpc = (id: string): Npc | undefined => npcIndex.get(id);
