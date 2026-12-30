import type { CollisionWorld } from '../core/collision';
import { distance2d } from '../core/math';
import { getCampus, onPath, onRoad } from '../world/campus';
import type { CampusId, Point, ZoneId } from '../world/types';
import { createCollision, getZone } from '../world/zones';
import { getInterior, riserHeight, TIER } from '../world/interiors';
import { MinHeap, NavGrid } from './grid';

/** Wide enough that a line crossing a walkable one-metre cell at its corner still clears posts. */
const AGENT_RADIUS = 0.62;
const AGENT_HEIGHT = 1.7;
/** Steeper ground than this is a bank or a drop, not a way to walk. */
const MAX_RISE = 0.75;

const grids = new Map<string, NavGrid>();

function open(
  collision: CollisionWorld,
  x: number,
  y: number,
  z: number,
  radius: number,
  slack = 0.05,
): boolean {
  return (
    !collision.overlaps(x, y, z, radius, AGENT_HEIGHT) &&
    Math.abs(collision.groundHeight(x, z, y, radius * 0.5) - y) < slack
  );
}

/** Walkable cells of a campus, or of one floor of a building. */
export function getNavGrid(zoneId: ZoneId, floor = 0): NavGrid {
  const key = `${zoneId}:${floor}`;
  const cached = grids.get(key);
  if (cached) return cached;
  const zone = getZone(zoneId);
  const collision = createCollision(zoneId);
  // Doors open for anyone who walks up to them, so routes pass through.
  for (const box of zone.boxes) if (box.id) collision.openDoors.add(box.id);
  const { bounds } = zone;
  let grid: NavGrid;
  if (zone.indoor) {
    const interior = getInterior(zoneId);
    const { core, floorHeight, ring, risers } = interior;
    const y = floor * floorHeight;
    // The outline is a wall, not a solid, so the search must be told which side is inside.
    const inside = createInside(ring);
    grid = new NavGrid(bounds, 0.4, (x, z) => {
      const up = riserHeight(interior, floor, x, z);
      // One step up between rows of seats is part of the way through.
      const near = risers.some(
        (riser) =>
          riser.floor === floor &&
          x > riser.minX - 0.5 &&
          x < riser.maxX + 0.5 &&
          z > riser.minZ - 0.5 &&
          z < riser.maxZ + 0.5,
      );
      if (!inside(x, z) || !open(collision, x, y + up, z, 0.42, near ? TIER + 0.05 : 0.05))
        return 0;
      const stairs = core?.stairs;
      const onStairs =
        stairs &&
        x > stairs.minX - 0.1 &&
        x < stairs.maxX + 0.1 &&
        z > stairs.minZ - 0.1 &&
        z < stairs.maxZ + 0.1;
      return onStairs ? 0 : 1;
    });
  } else {
    const { height, id } = getCampus(zone.campus);
    grid = new NavGrid(bounds, 1, (x, z) => {
      if (x < bounds.minX + 1 || x > bounds.maxX - 1 || z < bounds.minZ + 1 || z > bounds.maxZ - 1)
        return 0;
      const y = height(x, z);
      if (Math.max(Math.abs(height(x + 1, z) - y), Math.abs(height(x, z + 1) - y)) > MAX_RISE)
        return onPath(id, x, z) ? 1 : 0;
      if (!open(collision, x, y, z, AGENT_RADIUS)) return 0;
      if (onPath(id, x, z)) return 1;
      return onRoad(id, x, z) ? 2.6 : 1.7;
    });
  }
  grids.set(key, grid);
  return grid;
}

function createInside(ring: readonly Point[]): (x: number, z: number) => boolean {
  return (x, z) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[j];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
    }
    return hit;
  };
}

// The campus as a network of sidewalks and streets ---------------------------------------------

interface Link {
  to: number;
  length: number;
  cost: number;
}

export interface WalkGraph {
  points: Point[];
  links: Link[][];
  /** Nav grid cell of each node, so a search across open ground knows when it has arrived. */
  cells: Map<number, number>;
}

const graphs = new Map<CampusId, WalkGraph>();
const NODE_SPACING = 8;

export function getWalkGraph(id: CampusId): WalkGraph {
  const cached = graphs.get(id);
  if (cached) return cached;
  const campus = getCampus(id);
  const collision = createCollision(id);
  const grid = getNavGrid(id);
  const points: Point[] = [];
  const links: Link[][] = [];
  const index = new Map<string, number>();
  const nodeAt = (x: number, z: number): number => {
    const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    let node = index.get(key);
    if (node === undefined) {
      node = points.length;
      points.push([x, z]);
      links.push([]);
      index.set(key, node);
    }
    return node;
  };
  const clear = (a: Point, b: Point): boolean => {
    const steps = Math.max(1, Math.ceil(distance2d(a[0], a[1], b[0], b[1]) / 0.8));
    for (let i = 0; i <= steps; i += 1) {
      const x = a[0] + ((b[0] - a[0]) * i) / steps;
      const z = a[1] + ((b[1] - a[1]) * i) / steps;
      const y = campus.height(x, z);
      if (collision.overlaps(x, y, z, 0.35, AGENT_HEIGHT)) return false;
    }
    return true;
  };
  const { bounds } = campus;
  const inside = ([x, z]: Point): boolean =>
    x > bounds.minX + 1 && x < bounds.maxX - 1 && z > bounds.minZ + 1 && z < bounds.maxZ - 1;
  for (const way of [...campus.paths, ...campus.roads]) {
    const weight = way.road ? (way.kind === 'service' ? 1.4 : 1.9) : 1;
    for (let i = 1; i < way.points.length; i += 1) {
      const a = way.points[i - 1];
      const b = way.points[i];
      const pieces = Math.max(1, Math.ceil(distance2d(a[0], a[1], b[0], b[1]) / NODE_SPACING));
      for (let p = 0; p < pieces; p += 1) {
        const from: Point = [
          a[0] + ((b[0] - a[0]) * p) / pieces,
          a[1] + ((b[1] - a[1]) * p) / pieces,
        ];
        const to: Point = [
          a[0] + ((b[0] - a[0]) * (p + 1)) / pieces,
          a[1] + ((b[1] - a[1]) * (p + 1)) / pieces,
        ];
        if (!inside(from) || !inside(to) || !clear(from, to)) continue;
        const length = distance2d(from[0], from[1], to[0], to[1]);
        if (length < 0.01) continue;
        const u = nodeAt(...from);
        const v = nodeAt(...to);
        links[u].push({ to: v, length, cost: length * weight });
        links[v].push({ to: u, length, cost: length * weight });
      }
    }
  }
  stitch(points, links, clear);
  // Only the main network counts: a search that joined a stranded piece could never leave it.
  const main = largestPart(links);
  const cells = new Map<number, number>();
  for (const node of main) {
    const cell = grid.index(points[node][0], points[node][1]);
    if (cell >= 0) cells.set(cell, node);
  }
  const graph = { points, links, cells };
  graphs.set(id, graph);
  return graph;
}

/** Joins path ends that stop just short of another path or cross a street without a mapped link. */
function stitch(points: Point[], links: Link[][], clear: (a: Point, b: Point) => boolean): void {
  const cell = 26;
  const buckets = new Map<string, number[]>();
  points.forEach(([x, z], node) => {
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    buckets.set(key, [...(buckets.get(key) ?? []), node]);
  });
  const ends = points.map((_, node) => node).filter((node) => links[node].length === 1);
  for (const node of ends) {
    const [x, z] = points[node];
    const near = new Set([node, ...links[node].map((link) => link.to)]);
    let best = -1;
    let distance = 26;
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dz = -1; dz <= 1; dz += 1)
        for (const other of buckets.get(
          `${Math.floor(x / cell) + dx},${Math.floor(z / cell) + dz}`,
        ) ?? []) {
          if (near.has(other)) continue;
          const gap = distance2d(x, z, points[other][0], points[other][1]);
          if (gap < distance && clear(points[node], points[other])) {
            distance = gap;
            best = other;
          }
        }
    if (best < 0) continue;
    links[node].push({ to: best, length: distance, cost: distance * 1.7 });
    links[best].push({ to: node, length: distance, cost: distance * 1.7 });
  }
}

function largestPart(links: Link[][]): number[] {
  const seen = new Uint8Array(links.length);
  let best: number[] = [];
  for (let start = 0; start < links.length; start += 1) {
    if (seen[start]) continue;
    const part = [start];
    seen[start] = 1;
    for (let i = 0; i < part.length; i += 1)
      for (const { to } of links[part[i]])
        if (!seen[to]) {
          seen[to] = 1;
          part.push(to);
        }
    if (part.length > best.length) best = part;
  }
  return best;
}

export function shortestWalk(
  { points, links }: WalkGraph,
  from: number,
  to: number,
): Point[] | null {
  if (from === to) return [points[from]];
  const best = new Float64Array(points.length).fill(Infinity);
  const previous = new Int32Array(points.length).fill(-1);
  const heap = new MinHeap();
  const [gx, gz] = points[to];
  const ahead = (node: number): number => distance2d(points[node][0], points[node][1], gx, gz);
  best[from] = 0;
  heap.push(from, ahead(from));
  while (heap.size > 0) {
    const node = heap.pop();
    if (node === to) break;
    for (const link of links[node]) {
      const total = best[node] + link.cost;
      if (total >= best[link.to] - 1e-9) continue;
      best[link.to] = total;
      previous[link.to] = node;
      heap.push(link.to, total + ahead(link.to));
    }
  }
  if (previous[to] < 0) return null;
  const route: Point[] = [];
  for (let node = to; node >= 0; node = previous[node]) route.push(points[node]);
  return route.reverse();
}
