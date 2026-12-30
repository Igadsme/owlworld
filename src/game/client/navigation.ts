import {
  getQuest,
  stepCount,
  type Progress,
  type QuestStep,
} from '../../../shared/activities/quests';
import { PICKUPS } from '../../../shared/activities/pickups';
import { distance2d } from '../../../shared/core/math';
import { pathLength, type Point } from '../../../shared/nav/grid';
import { findRoute, floorAt, legHeight, type Waypoint } from '../../../shared/nav/route';
import { getNpc, type Npc } from '../../../shared/npc/npcs';
import type { NpcPose } from '../../../shared/npc/routine';
import {
  buildingOf,
  campusOf,
  doorPoint,
  getCampus,
  isOutdoors,
} from '../../../shared/world/campus';
import type { CampusId, ZoneId } from '../../../shared/world/types';
import { getZone } from '../../../shared/world/zones';

export type Target = Waypoint;

const shuttleStop = (id: CampusId): Target => {
  const { x, z } = getCampus(id).anchors.shuttle;
  return { zone: id, x, z, floor: 0 };
};

/** Where to go on this campus to reach a target: the target, or the shuttle when it is elsewhere. */
export const onThisCampus = (zone: ZoneId, target: Target): Target =>
  campusOf(zone) === campusOf(target.zone) ? target : shuttleStop(campusOf(zone));

/** Target in the coordinates of its campus, for map pins and distances. */
export function campusPoint(target: { zone: ZoneId; x: number; z: number }): Point {
  if (isOutdoors(target.zone)) return [target.x, target.z];
  const building = buildingOf(target.zone);
  return building ? doorPoint(building, 1.4) : [target.x, target.z];
}

export interface Route {
  zone: ZoneId;
  /** The part that lies in the current zone. */
  points: Point[];
  /** Height at each point indoors, where one spot can be on several floors. */
  rise: number[] | null;
  /** Metres left, all the way to the target. */
  length: number;
  /** Metres that lie past the current zone. */
  beyond: number;
  goal: Point;
  goalY: number;
}

/** Walkable route from here, through doors and up stairs, or null when no way exists. */
export function planRoute(from: Waypoint, target: Target): Route | null {
  const route = findRoute(from, onThisCampus(from.zone, target));
  if (!route) return null;
  const points: Point[] = [];
  const rise: number[] = [];
  let beyond = 0;
  let here = true;
  for (const leg of route.legs) {
    here &&= leg.zone === from.zone;
    if (!here) {
      beyond += leg.length;
      continue;
    }
    let walked = 0;
    leg.points.forEach((point, i) => {
      if (i > 0) walked += distance2d(...leg.points[i - 1], ...point);
      points.push(point);
      rise.push(legHeight(leg, point[0], point[1], walked));
    });
  }
  if (points.length === 0) return null;
  return {
    zone: from.zone,
    points,
    rise: isOutdoors(from.zone) ? null : rise,
    length: route.length,
    beyond,
    goal: points[points.length - 1],
    goalY: rise[rise.length - 1],
  };
}

/** Trims the part of a route already walked, or reports that the player has left it. */
export function advanceRoute(route: Route, x: number, y: number, z: number): Route | null {
  let best = Infinity;
  let index = 0;
  let closest: Point = route.points[0];
  let height = route.rise?.[0] ?? 0;
  for (let i = 0; i < route.points.length - 1; i += 1) {
    const [ax, az] = route.points[i];
    const [bx, bz] = route.points[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz)),
    );
    const level = route.rise ? route.rise[i] + (route.rise[i + 1] - route.rise[i]) * t : y;
    if (Math.abs(level - y) > 2) continue;
    const point: Point = [ax + dx * t, az + dz * t];
    const distance = distance2d(x, z, point[0], point[1]);
    if (distance <= best) {
      best = distance;
      index = i;
      closest = point;
      height = level;
    }
  }
  if (best > 5) return null;
  const points = [closest, ...route.points.slice(index + 1)];
  return {
    ...route,
    points,
    rise: route.rise ? [height, ...route.rise.slice(index + 1)] : null,
    length: pathLength(points) + best + route.beyond,
  };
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
    if (pose) return { zone: pose.zone, x: pose.x, z: pose.z, floor: floorAt(pose.zone, pose.y) };
  }
  if (typeof pickupId === 'string') {
    const pickup = PICKUPS.find((candidate) => candidate.id === pickupId);
    if (pickup) return { zone: pickup.zone, x: pickup.x, z: pickup.z, floor: pickup.floor };
  }
  const marker = step.marker ? { floor: 0, ...step.marker } : null;
  if (marker && marker.zone !== zone) return marker;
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
    const distance = distance2d(from[0], from[1], item.x, item.z) + item.y * 4;
    if (distance >= nearest) continue;
    nearest = distance;
    best = { zone, x: item.x, z: item.z, floor: floorAt(zone, item.y) };
  }
  return best ?? marker;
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
