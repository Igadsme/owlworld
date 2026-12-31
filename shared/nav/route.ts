import { distance2d } from '../core/math';
import { buildingOf, campusExit, campusOf, getCampus, isOutdoors } from '../world/campus';
import { getInterior, riserHeight } from '../world/interiors';
import type { CampusId, Point, ZoneId } from '../world/types';
import { getNavGrid, getWalkGraph, shortestWalk } from './graph';
import { pathLength, samplePath } from './grid';

export interface Waypoint {
  zone: ZoneId;
  x: number;
  z: number;
  /** Storey indoors; 0 outside. */
  floor: number;
}

export interface RouteLeg {
  zone: ZoneId;
  points: Point[];
  length: number;
  floor: number;
  /** Set on a stair flight, which ends one floor up or down. */
  toFloor?: number;
}

export interface Route {
  legs: RouteLeg[];
  length: number;
}

/** Below this distance, cutting across open ground is compared with keeping to the paths. */
const DIRECT = 140;

/** A walk across campus: over open ground to the nearest path, along the paths, and off again. */
export function walkOutside(id: CampusId, from: Point, to: Point): Point[] | null {
  const grid = getNavGrid(id);
  const straight = distance2d(from[0], from[1], to[0], to[1]);
  const direct = straight < DIRECT ? grid.findPath(from, to, 14_000) : null;
  if (direct && pathLength(direct) < straight * 1.12 + 4) return direct;
  const graph = getWalkGraph(id);
  const join = (point: Point): { points: Point[]; node: number } | null => {
    const points = grid.approach(point, (cell) => graph.cells.has(cell), 40_000);
    if (!points) return null;
    const [x, z] = points[points.length - 1];
    const node = graph.cells.get(grid.index(x, z));
    return node === undefined ? null : { points, node };
  };
  const start = join(from);
  const end = join(to);
  if (!start || !end) return direct ?? grid.findPath(from, to);
  const middle = shortestWalk(graph, start.node, end.node);
  if (!middle) return direct ?? grid.findPath(from, to);
  const onPaths = dedupe([
    ...start.points.slice(0, -1),
    ...middle,
    ...end.points.slice(0, -1).reverse(),
  ]);
  return direct && pathLength(direct) < pathLength(onPaths) * 0.75 ? direct : onPaths;
}

const dedupe = (points: Point[]): Point[] =>
  points.filter(
    ([x, z], i) =>
      i === 0 || Math.abs(x - points[i - 1][0]) + Math.abs(z - points[i - 1][1]) > 0.01,
  );

function leg(zone: ZoneId, floor: number, from: Point, to: Point): RouteLeg {
  const route = isOutdoors(zone)
    ? walkOutside(zone, from, to)
    : getNavGrid(zone, floor).findPath(from, to);
  // The spot itself, such as a chair, may not be walkable, so the last step onto it is explicit.
  const points = dedupe([from, ...(route ?? []), to]);
  if (points.length === 1) points.push(to);
  return { zone, floor, points, length: pathLength(points) };
}

/** Bottom and top of the flight that starts on every floor. */
export function stairEnds(zone: ZoneId): { bottom: Point; top: Point } | null {
  const { core } = getInterior(zone);
  if (!core) return null;
  const { stairs, axis } = core;
  if (axis === 'x') {
    const z = (stairs.minZ + stairs.maxZ) / 2;
    return { bottom: [stairs.minX - 0.7, z], top: [stairs.maxX + 0.7, z] };
  }
  const x = (stairs.minX + stairs.maxX) / 2;
  return { bottom: [x, stairs.minZ - 0.7], top: [x, stairs.maxZ + 0.7] };
}

function inside(zone: ZoneId, from: Waypoint, to: Waypoint): RouteLeg[] {
  const legs: RouteLeg[] = [];
  let { floor } = from;
  let at: Point = [from.x, from.z];
  const ends = floor === to.floor ? null : stairEnds(zone);
  while (ends && floor !== to.floor) {
    const up = to.floor > floor;
    const enter = up ? ends.bottom : ends.top;
    const leave = up ? ends.top : ends.bottom;
    legs.push(leg(zone, floor, at, enter));
    const next = floor + (up ? 1 : -1);
    const points = [enter, leave];
    legs.push({ zone, floor, toFloor: next, points, length: pathLength(points) });
    floor = next;
    at = leave;
  }
  legs.push(leg(zone, floor, at, [to.x, to.z]));
  return legs;
}

/** Route between any two spots on one campus, through front doors and up stairs. */
export function findRoute(from: Waypoint, to: Waypoint): Route | null {
  if (campusOf(from.zone) !== campusOf(to.zone)) return null;
  const legs: RouteLeg[] = [];
  if (from.zone === to.zone && !isOutdoors(from.zone)) legs.push(...inside(from.zone, from, to));
  else {
    const campus = campusOf(from.zone);
    let start: Point = [from.x, from.z];
    let end: Point = [to.x, to.z];
    if (!isOutdoors(from.zone)) {
      const [x, z] = getInterior(from.zone).entry;
      legs.push(...inside(from.zone, from, { zone: from.zone, x, z, floor: 0 }));
      start = outside(from.zone);
    }
    if (!isOutdoors(to.zone)) end = outside(to.zone);
    legs.push(leg(campus, 0, start, end));
    if (!isOutdoors(to.zone)) {
      const [x, z] = getInterior(to.zone).entry;
      legs.push(...inside(to.zone, { zone: to.zone, x, z, floor: 0 }, to));
    }
  }
  return { legs, length: legs.reduce((total, part) => total + part.length, 0) };
}

function outside(zone: ZoneId): Point {
  const { position } = campusExit(zone);
  return [position[0], position[2]];
}

/** Ground height part way along a leg. */
export function legHeight(part: RouteLeg, x: number, z: number, walked: number): number {
  if (isOutdoors(part.zone)) return getCampus(part.zone).height(x, z);
  const interior = getInterior(part.zone);
  const { floorHeight } = interior;
  if (part.toFloor === undefined)
    return part.floor * floorHeight + riserHeight(interior, part.floor, x, z);
  // The flight itself starts and ends 0.7 m inside the leg.
  const t = Math.max(0, Math.min(1, (walked - 0.7) / (part.length - 1.4)));
  return (part.floor + (part.toFloor - part.floor) * t) * floorHeight;
}

export function sampleRoute(
  route: Route,
  distance: number,
): { zone: ZoneId; x: number; y: number; z: number; facing: number } {
  let remaining = Math.max(0, distance);
  const { legs } = route;
  for (let i = 0; i < legs.length; i += 1) {
    const part = legs[i];
    if (remaining <= part.length || i === legs.length - 1) {
      const walked = Math.min(remaining, part.length);
      const at = samplePath(part.points, walked);
      return {
        zone: part.zone,
        ...at,
        // Worked out when somebody asks: the height indoors needs the whole building laid out.
        get y() {
          return legHeight(part, at.x, at.z, walked);
        },
      };
    }
    remaining -= part.length;
  }
  throw new Error('A route needs at least one leg');
}

/** Which floor of its zone a height is on. */
export const floorAt = (zone: ZoneId, y: number): number =>
  isOutdoors(zone) || !buildingOf(zone)
    ? 0
    : Math.max(0, Math.round((y - 0.3) / getInterior(zone).floorHeight));
