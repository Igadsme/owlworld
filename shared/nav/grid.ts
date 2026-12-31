import { distance2d } from '../core/math';
import type { Bounds } from '../core/movement';
import type { Point } from '../world/types';

export type { Point };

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

const UNKNOWN = -1;

/**
 * Notes of the search that is running, one entry a cell. Searches never overlap, so all grids share
 * them, and a new number for each search saves wiping them.
 */
const notes = {
  run: 0,
  /** Twice the number of the search that reached a cell, and one more once it is done with it. */
  seen: new Uint32Array(0),
  best: new Float64Array(0),
  previous: new Int32Array(0),
};

function freshNotes(cells: number): typeof notes {
  if (notes.seen.length < cells) {
    notes.seen = new Uint32Array(cells);
    notes.best = new Float64Array(cells);
    notes.previous = new Int32Array(cells);
    notes.run = 0;
  }
  if (notes.run > 2 ** 31 - 2) {
    notes.seen.fill(0);
    notes.run = 0;
  }
  notes.run += 1;
  return notes;
}

/**
 * Walkability and cost grid sampled from the same colliders players bump into. A campus is over a
 * million cells, so each one is worked out the first time a search touches it.
 */
export class NavGrid {
  readonly columns: number;
  readonly rows: number;
  private readonly known: Float32Array;

  constructor(
    readonly bounds: Bounds,
    readonly cell: number,
    private readonly costAt: (x: number, z: number) => number,
  ) {
    this.columns = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    this.known = new Float32Array(this.columns * this.rows).fill(UNKNOWN);
  }

  /** 0 is blocked; otherwise a relative cost of at least 1. */
  cost(index: number): number {
    let value = this.known[index];
    if (value === UNKNOWN) {
      const [x, z] = this.center(index);
      value = this.costAt(x, z);
      this.known[index] = value;
    }
    return value;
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
    return index >= 0 && this.cost(index) > 0;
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
          if (this.cost(index) <= 0) continue;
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
    let before = -1;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const index = this.index(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      if (index < 0 || this.cost(index) <= 0) return Infinity;
      if (before >= 0 && this.squeezes(before, index)) return Infinity;
      before = index;
      total += this.cost(index);
    }
    return (total / (steps + 1)) * length;
  }

  /** True for a diagonal step that cuts the corner of a blocked cell. */
  private squeezes(from: number, to: number): boolean {
    const [c0, c1] = [from % this.columns, to % this.columns];
    if (c0 === c1) return false;
    const [start, end] = [from - c0, to - c1];
    return start !== end && (this.cost(start + c1) <= 0 || this.cost(end + c0) <= 0);
  }

  /** A* followed by cost-aware string pulling. Returns null when no route exists. */
  findPath(from: Point, to: Point, limit = 60_000): Point[] | null {
    const start = this.nearest(from[0], from[1]);
    const goal = this.nearest(to[0], to[1]);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [from, to];
    const goalColumn = goal % this.columns;
    const goalRow = Math.floor(goal / this.columns);
    const cells = this.search(
      start,
      (index) => index === goal,
      (index) => {
        const dc = Math.abs((index % this.columns) - goalColumn);
        const dr = Math.abs(Math.floor(index / this.columns) - goalRow);
        return Math.max(dc, dr) + (DIAGONAL - 1) * Math.min(dc, dr);
      },
      limit,
    );
    if (!cells) return null;
    const smooth = this.simplify(cells.map((index) => this.center(index)));
    if (this.isWalkable(from[0], from[1])) smooth[0] = from;
    if (this.isWalkable(to[0], to[1])) smooth[smooth.length - 1] = to;
    return smooth;
  }

  /** Cheapest way from a point to the closest cell that `goal` accepts, for joining a route. */
  approach(from: Point, goal: (index: number) => boolean, limit: number): Point[] | null {
    const start = this.nearest(from[0], from[1]);
    if (start < 0) return null;
    const cells = this.search(start, goal, () => 0, limit);
    if (!cells) return null;
    const smooth = this.simplify(cells.map((index) => this.center(index)));
    if (this.isWalkable(from[0], from[1])) smooth[0] = from;
    return smooth;
  }

  private search(
    start: number,
    goal: (index: number) => boolean,
    heuristic: (index: number) => number,
    limit: number,
  ): number[] | null {
    const { run, seen, best, previous } = freshNotes(this.known.length);
    const reachedNow = run * 2;
    const done = reachedNow + 1;
    let closed = 0;
    seen[start] = reachedNow;
    best[start] = 0;
    previous[start] = -1;
    const heap = new MinHeap();
    heap.push(start, heuristic(start));
    while (heap.size > 0 && closed < limit) {
      const current = heap.pop();
      if (seen[current] === done) continue;
      if (goal(current)) {
        const cells = [current];
        for (let index = previous[current]; index >= 0; index = previous[index]) cells.push(index);
        return cells.reverse();
      }
      seen[current] = done;
      closed += 1;
      const reached = best[current];
      const column = current % this.columns;
      const row = Math.floor(current / this.columns);
      for (let side = 0; side < NEIGHBOURS.length; side += 1) {
        const [dc, dr, step] = NEIGHBOURS[side];
        const c = column + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
        const next = r * this.columns + c;
        if (seen[next] === done) continue;
        const cost = this.cost(next);
        if (cost <= 0) continue;
        const total = reached + step * cost;
        if (seen[next] === reachedNow && total >= best[next]) continue;
        // Never squeeze diagonally between two blocked cells.
        if (
          dc !== 0 &&
          dr !== 0 &&
          (this.cost(row * this.columns + c) <= 0 || this.cost(r * this.columns + column) <= 0)
        )
          continue;
        seen[next] = reachedNow;
        best[next] = total;
        previous[next] = current;
        heap.push(next, total + heuristic(next));
      }
    }
    return null;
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

export class MinHeap {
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
