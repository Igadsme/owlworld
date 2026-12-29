import {
  getQuest,
  stepCount,
  type Progress,
  type QuestStep,
} from '../../../shared/activities/quests';
import { PICKUPS } from '../../../shared/activities/pickups';
import { distance2d } from '../../../shared/core/math';
import { getNavGrid, pathLength, type Point } from '../../../shared/nav/grid';
import { getNpc, type Npc } from '../../../shared/npc/npcs';
import type { NpcPose } from '../../../shared/npc/routine';
import { BUILDINGS, doorPoint } from '../../../shared/world/campus';
import type { ZoneId } from '../../../shared/world/types';
import { getZone } from '../../../shared/world/zones';

export interface Target {
  zone: ZoneId;
  x: number;
  z: number;
}

/** Where to walk right now to reach a target that may be in another zone. */
export function localGoal(from: ZoneId, target: Target): Point {
  if (from === target.zone) return [target.x, target.z];
  if (from !== 'campus') return [0, getZone(from).bounds.maxZ - 0.9];
  const building = BUILDINGS.find((candidate) => candidate.interior === target.zone);
  return building ? doorPoint(building, 1.4) : [target.x, target.z];
}

/** Target in campus coordinates, for map pins and distance labels. */
export function campusPoint(target: Target): Point {
  if (target.zone === 'campus') return [target.x, target.z];
  const building = BUILDINGS.find((candidate) => candidate.interior === target.zone);
  return building ? doorPoint(building, 1.4) : [0, 0];
}

export interface Route {
  zone: ZoneId;
  points: Point[];
  length: number;
  goal: Point;
}

/** Walkable route on the navigation grid, or null when no way exists. */
export function planRoute(zone: ZoneId, from: Point, target: Target): Route | null {
  const goal = localGoal(zone, target);
  const points = getNavGrid(zone).findPath(from, goal);
  if (!points || points.length === 0) return null;
  return { zone, points, length: pathLength(points), goal };
}

/** Trims the part of a route already walked, or reports that the player has left it. */
export function advanceRoute(route: Route, x: number, z: number): Route | null {
  let best = Infinity;
  let index = 0;
  let closest: Point = route.points[0];
  for (let i = 0; i < route.points.length - 1; i += 1) {
    const [ax, az] = route.points[i];
    const [bx, bz] = route.points[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz)),
    );
    const point: Point = [ax + dx * t, az + dz * t];
    const distance = distance2d(x, z, point[0], point[1]);
    if (distance <= best) {
      best = distance;
      index = i;
      closest = point;
    }
  }
  if (best > 5) return null;
  const points = [closest, ...route.points.slice(index + 1)];
  return { ...route, points, length: pathLength(points) + best };
}

/** The exact thing a quest step is about: a person, a seat, a machine, or a lost item. */
export function stepTarget(
  step: QuestStep,
  zone: ZoneId,
  from: Point,
  poseOf: (npc: Npc) => NpcPose | null,
): Target | null {
  const { npc: npcId, tag, game, pickup: pickupId } = step.match ?? {};
  if (typeof npcId === 'string') {
    const npc = getNpc(npcId);
    const pose = npc && poseOf(npc);
    if (pose) return { zone: pose.zone, x: pose.x, z: pose.z };
  }
  if (typeof pickupId === 'string') {
    const pickup = PICKUPS.find((candidate) => candidate.id === pickupId);
    if (pickup) return { zone: pickup.zone, x: pickup.x, z: pickup.z };
  }
  if (step.marker && step.marker.zone !== zone) return step.marker;
  const seated = step.on === 'eat';
  const matching = getZone(zone).interactables.filter(
    (item) =>
      (typeof tag === 'string' && item.tag === tag) ||
      (typeof game === 'string' && item.minigame === game) ||
      (seated && item.tag === 'dining'),
  );
  let best: Target | null = null;
  let nearest = Infinity;
  for (const item of matching) {
    const distance = distance2d(from[0], from[1], item.x, item.z);
    if (distance >= nearest) continue;
    nearest = distance;
    best = { zone, x: item.x, z: item.z };
  }
  return best ?? step.marker ?? null;
}

export function trackedStep(
  progress: Progress,
): { quest: string; name: string; step: QuestStep; count: number; goal: number } | null {
  const id =
    progress.tracked ??
    Object.keys(progress.quests).find((key) => progress.quests[key].status === 'active');
  const state = id ? progress.quests[id] : undefined;
  const quest = id ? getQuest(id) : undefined;
  if (!quest || state?.status !== 'active') return null;
  const step = quest.steps[state.step];
  return {
    quest: quest.id,
    name: quest.name,
    step,
    count: stepCount(step, state, progress),
    goal: step.count ?? 1,
  };
}
