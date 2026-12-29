import type { CollisionWorld } from '../core/collision';
import { distance2d } from '../core/math';
import type { Bounds } from '../core/movement';
import { onPath, onRoad } from '../world/campus';
import type { ZoneId } from '../world/types';
import { createCollision, getZone } from '../world/zones';

export type Point = [number, number];

/** Wide enough that a line crossing a walkable one-metre cell at its corner still clears posts. */
const AGENT_RADIUS = 0.7;
const AGENT_HEIGHT = 1.7;
const DIAGONAL = Math.SQRT2;
const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [-1, -1, DIAGONAL],
];

/** Walkability and cost grid sampled from the same colliders players bump into. */
export class NavGrid {
  readonly columns: number;
  readonly rows: number;
  /** 0 is blocked; otherwise a relative cost of at least 1. */
  readonly cost: Float32Array;

  constructor(
    readonly bounds: Bounds,
    readonly cell: number,
    costAt: (x: number, z: number) => number,
  ) {
    this.columns = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    this.cost = new Float32Array(this.columns * this.rows);
    for (let row = 0; row < this.rows; row += 1)
      for (let column = 0; column < this.columns; column += 1) {
        const [x, z] = this.center(row * this.columns + column);
        this.cost[row * this.columns + column] = costAt(x, z);
      }
  }

  center(index: number): Point {
    return [
      this.bounds.minX + ((index % this.columns) + 0.5) * this.cell,
      this.bounds.minZ + (Math.floor(index / this.columns) + 0.5) * this.cell,
    ];
  }

  index(x: number, z: number): number {
    const column = Math.floor((x - this.bounds.minX) / this.cell);
    const row = Math.floor((z - this.bounds.minZ) / this.cell);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return -1;
    return row * this.columns + column;
  }

  isWalkable(x: number, z: number): boolean {
    const index = this.index(x, z);
    return index >= 0 && this.cost[index] > 0;
  }

  /** Closest walkable cell, searched in growing rings. */
  nearest(x: number, z: number, maxRings = 24): number {
    const column = Math.floor((x - this.bounds.minX) / this.cell);
    const row = Math.floor((z - this.bounds.minZ) / this.cell);
    let best = -1;
    let bestDistance = Infinity;
    for (let ring = 0; ring <= maxRings; ring += 1) {
      if (best >= 0 && (ring - 1) * this.cell > bestDistance) break;
      for (let dr = -ring; dr <= ring; dr += 1)
        for (let dc = -ring; dc <= ring; dc += 1) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const r = row + dr;
          const c = column + dc;
          if (r < 0 || c < 0 || r >= this.rows || c >= this.columns) continue;
          const index = r * this.columns + c;
          if (this.cost[index] <= 0) continue;
          const [cx, cz] = this.center(index);
          const distance = distance2d(cx, cz, x, z);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
          }
        }
    }
    return best;
  }

  /** Weighted length of a straight walk, or Infinity when something is in the way. */
  private lineCost(a: Point, b: Point): number {
    const length = distance2d(a[0], a[1], b[0], b[1]);
    const steps = Math.max(1, Math.ceil(length / (this.cell * 0.4)));
    let total = 0;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const index = this.index(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      if (index < 0 || this.cost[index] <= 0) return Infinity;
      total += this.cost[index];
    }
    return (total / (steps + 1)) * length;
  }

  /** A* followed by cost-aware string pulling. Returns null when no route exists. */
  findPath(from: Point, to: Point): Point[] | null {
    const start = this.nearest(from[0], from[1]);
    const goal = this.nearest(to[0], to[1]);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [from, to];
    const size = this.cost.length;
    const best = new Float32Array(size).fill(Infinity);
    const previous = new Int32Array(size).fill(-1);
    const closed = new Uint8Array(size);
    const heap = new MinHeap();
    const goalColumn = goal % this.columns;
    const goalRow = Math.floor(goal / this.columns);
    const heuristic = (index: number): number => {
      const dc = Math.abs((index % this.columns) - goalColumn);
      const dr = Math.abs(Math.floor(index / this.columns) - goalRow);
      return Math.max(dc, dr) + (DIAGONAL - 1) * Math.min(dc, dr);
    };
    best[start] = 0;
    heap.push(start, heuristic(start));
    while (heap.size > 0) {
      const current = heap.pop();
      if (current === goal) break;
      if (closed[current]) continue;
      closed[current] = 1;
      const column = current % this.columns;
      const row = Math.floor(current / this.columns);
      for (const [dc, dr, step] of NEIGHBOURS) {
        const c = column + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
        const next = r * this.columns + c;
        const cost = this.cost[next];
        if (cost <= 0 || closed[next]) continue;
        // Never squeeze diagonally between two blocked cells.
        if (
          dc !== 0 &&
          dr !== 0 &&
          (this.cost[row * this.columns + c] <= 0 || this.cost[r * this.columns + column] <= 0)
        )
          continue;
        const total = best[current] + step * cost;
        if (total >= best[next]) continue;
        best[next] = total;
        previous[next] = current;
        heap.push(next, total + heuristic(next));
      }
    }
    if (previous[goal] < 0) return null;
    const cells: Point[] = [];
    for (let index = goal; index >= 0; index = previous[index]) cells.push(this.center(index));
    cells.reverse();
    const smooth = this.simplify(cells);
    if (this.isWalkable(from[0], from[1])) smooth[0] = from;
    if (this.isWalkable(to[0], to[1])) smooth[smooth.length - 1] = to;
    return smooth;
  }

  private simplify(cells: Point[]): Point[] {
    const accumulated: number[] = [0];
    for (let i = 1; i < cells.length; i += 1)
      accumulated.push(accumulated[i - 1] + this.lineCost(cells[i - 1], cells[i]));
    const result: Point[] = [cells[0]];
    let anchor = 0;
    while (anchor < cells.length - 1) {
      let next = anchor + 1;
      for (let probe = Math.min(cells.length - 1, anchor + 60); probe > anchor + 1; probe -= 1) {
        const straight = this.lineCost(cells[anchor], cells[probe]);
        if (straight <= (accumulated[probe] - accumulated[anchor]) * 1.03) {
          next = probe;
          break;
        }
      }
      result.push(cells[next]);
      anchor = next;
    }
    return result;
  }
}

class MinHeap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    let index = this.items.length;
    this.items.push(item);
    this.keys.push(key);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.keys[parent] <= key) break;
      this.items[index] = this.items[parent];
      this.keys[index] = this.keys[parent];
      index = parent;
    }
    this.items[index] = item;
    this.keys[index] = key;
  }

  pop(): number {
    const top = this.items[0];
    const item = this.items.pop() as number;
    const key = this.keys.pop() as number;
    const length = this.items.length;
    if (length > 0) {
      let index = 0;
      for (;;) {
        let child = index * 2 + 1;
        if (child >= length) break;
        if (child + 1 < length && this.keys[child + 1] < this.keys[child]) child += 1;
        if (this.keys[child] >= key) break;
        this.items[index] = this.items[child];
        this.keys[index] = this.keys[child];
        index = child;
      }
      this.items[index] = item;
      this.keys[index] = key;
    }
    return top;
  }
}

const grids = new Map<ZoneId, NavGrid>();

function walkable(collision: CollisionWorld, x: number, z: number, radius: number): boolean {
  return (
    !collision.overlaps(x, 0, z, radius, AGENT_HEIGHT) &&
    collision.groundHeight(x, z, 0, radius * 0.5) < 0.05
  );
}

export function getNavGrid(zoneId: ZoneId): NavGrid {
  const cached = grids.get(zoneId);
  if (cached) return cached;
  const zone = getZone(zoneId);
  const collision = createCollision(zoneId);
  // Doors open for anyone who walks up to them, so routes pass through.
  for (const box of zone.boxes) if (box.id) collision.openDoors.add(box.id);
  const inset = zone.indoor ? 0.3 : 1;
  const radius = zone.indoor ? 0.42 : AGENT_RADIUS;
  const grid = new NavGrid(zone.bounds, zone.indoor ? 0.4 : 1, (x, z) => {
    if (
      x < zone.bounds.minX + inset ||
      x > zone.bounds.maxX - inset ||
      z < zone.bounds.minZ + inset ||
      z > zone.bounds.maxZ - inset ||
      !walkable(collision, x, z, radius)
    )
      return 0;
    if (zone.indoor || onPath(x, z)) return 1;
    return onRoad(x, z) ? 2.6 : 1.7;
  });
  grids.set(zoneId, grid);
  return grid;
}

export function pathLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1)
    total += distance2d(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  return total;
}

/** Position and heading after walking `distance` metres along a polyline. */
export function samplePath(
  points: readonly Point[],
  distance: number,
): { x: number; z: number; facing: number } {
  let remaining = Math.max(0, distance);
  for (let i = 1; i < points.length; i += 1) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const length = distance2d(ax, az, bx, bz);
    if (remaining <= length || i === points.length - 1) {
      const t = length > 0 ? Math.min(1, remaining / length) : 1;
      return {
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        facing: Math.atan2(-(bx - ax), -(bz - az)),
      };
    }
    remaining -= length;
  }
  return { x: points[0]?.[0] ?? 0, z: points[0]?.[1] ?? 0, facing: 0 };
}
