import { distance2d } from '../core/math';
import { getCampus } from '../world/campus';
import type { CampusId, Point, Way } from '../world/types';

/** One lane sample per metre. */
const STEP = 1;
/** Sideways pull that feels calm in a bus, in metres per second squared. */
const CORNERING = 2;
const BRAKING = 1.6;

export interface Lane {
  campus: CampusId;
  /** A loop starts again at its end; anything else runs from one edge of the map to the other. */
  loop: boolean;
  length: number;
  x: Float32Array;
  z: Float32Array;
  /** Yaw per sample; 0 faces -Z, like people. */
  yaw: Float32Array;
  /** Highest sensible speed per sample, slowing down ahead of a bend. */
  limit: Float32Array;
}

export interface LanePoint {
  x: number;
  z: number;
  yaw: number;
}

const key = ([x, z]: Point): string => `${x},${z}`;

/** Kinds of road nobody drives a route over. */
const SKIPPED = new Set(['motorway', 'aisle', 'track', 'unknown']);

interface Edge {
  to: string;
  cost: number;
  way: Way;
}

const graphs = new Map<CampusId, { nodes: Map<string, Point>; edges: Map<string, Edge[]> }>();

function graph(id: CampusId): { nodes: Map<string, Point>; edges: Map<string, Edge[]> } {
  let found = graphs.get(id);
  if (found) return found;
  found = { nodes: new Map(), edges: new Map() };
  const { nodes, edges } = found;
  for (const way of getCampus(id).roads) {
    if (SKIPPED.has(way.kind)) continue;
    way.points.forEach((point, i) => {
      nodes.set(key(point), point);
      const before = way.points[i - 1];
      if (!before) return;
      const cost = distance2d(...before, ...point);
      for (const [a, b] of [
        [before, point],
        [point, before],
      ]) {
        const list = edges.get(key(a));
        const edge = { to: key(b), cost, way };
        if (list) list.push(edge);
        else edges.set(key(a), [edge]);
      }
    });
  }
  graphs.set(id, found);
  return found;
}

const nearestNode = (nodes: Map<string, Point>, at: Point): string => {
  let best = '';
  let nearest = Infinity;
  for (const [name, point] of nodes) {
    const distance = distance2d(...point, ...at);
    if (distance >= nearest) continue;
    nearest = distance;
    best = name;
  }
  return best;
};

/** Shortest way over the road network between two junctions. */
function connect(id: CampusId, from: string, to: string): { at: Point; way: Way }[] {
  const { nodes, edges } = graph(id);
  const cost = new Map([[from, 0]]);
  const back = new Map<string, { node: string; way: Way }>();
  const open = new Set([from]);
  while (open.size > 0) {
    let current = '';
    let least = Infinity;
    for (const node of open) {
      const value = cost.get(node) ?? Infinity;
      if (value < least) {
        least = value;
        current = node;
      }
    }
    if (current === to) break;
    open.delete(current);
    for (const edge of edges.get(current) ?? []) {
      const next = least + edge.cost;
      if (next >= (cost.get(edge.to) ?? Infinity)) continue;
      cost.set(edge.to, next);
      back.set(edge.to, { node: current, way: edge.way });
      open.add(edge.to);
    }
  }
  const legs: { at: Point; way: Way }[] = [];
  for (let node = to; node !== from;) {
    const step = back.get(node);
    const at = nodes.get(node);
    if (!step || !at) throw new Error(`No road from ${from} to ${to}`);
    legs.push({ at, way: step.way });
    node = step.node;
  }
  return legs.reverse();
}

/** Moving average along the lane, which rounds every corner. */
function smooth(values: number[], reach: number, loop: boolean): number[] {
  const n = values.length;
  return values.map((_, i) => {
    const near = loop ? reach : Math.min(reach, i, n - 1 - i);
    let sum = 0;
    for (let k = -near; k <= near; k += 1) sum += values[(i + k + n) % n];
    return sum / (2 * near + 1);
  });
}

/**
 * Drives along the real roads through a list of places, keeping to the right. Corners are rounded
 * and every bend has a speed, so whatever follows the lane only has to look after traffic.
 */
export function buildLane(
  id: CampusId,
  through: readonly Point[],
  options: { loop: boolean; speed: number; tight?: Point },
): Lane {
  const { loop } = options;
  const { nodes } = graph(id);
  const stops = through.map((point) => nearestNode(nodes, point));
  const legs = stops.flatMap((from, i) => {
    const to = stops[i + 1] ?? (loop ? stops[0] : undefined);
    return to === undefined ? [] : connect(id, from, to);
  });
  let last = nodes.get(stops[0]) as Point;
  let xs: number[] = [];
  let zs: number[] = [];
  let carry = 0;
  for (const { at, way } of legs) {
    const length = distance2d(...last, ...at);
    if (length < 1e-3) continue;
    const dx = (at[0] - last[0]) / length;
    const dz = (at[1] - last[1]) / length;
    // The right-hand lane, whether the road has two directions or is one half of a wide one.
    const { tight } = options;
    const near = tight !== undefined && distance2d(...tight, ...at) < 45;
    const side = way.width * (near ? 0.06 : 0.21);
    for (; carry < length; carry += STEP) {
      // Right of travel, on a map whose Z points south.
      xs.push(last[0] + dx * carry - dz * side);
      zs.push(last[1] + dz * carry + dx * side);
    }
    carry -= length;
    last = at;
  }
  for (const reach of [5, 4, 3]) {
    xs = smooth(xs, reach, loop);
    zs = smooth(zs, reach, loop);
  }
  // Rounding shortened the lane in the bends; space the samples evenly again.
  const cumulative = [0];
  const count = xs.length + (loop ? 1 : 0);
  for (let i = 1; i < count; i += 1)
    cumulative.push(
      cumulative[i - 1] + distance2d(xs[i - 1], zs[i - 1], xs[i % xs.length], zs[i % xs.length]),
    );
  const length = cumulative[cumulative.length - 1];
  const n = Math.floor(length / STEP);
  const lane: Lane = {
    campus: id,
    loop,
    length: n * STEP,
    x: new Float32Array(n),
    z: new Float32Array(n),
    yaw: new Float32Array(n),
    limit: new Float32Array(n),
  };
  for (let i = 0, k = 1; i < n; i += 1) {
    const s = (i / n) * length;
    while (k < cumulative.length - 1 && cumulative[k] < s) k += 1;
    const span = cumulative[k] - cumulative[k - 1];
    const t = span > 0 ? (s - cumulative[k - 1]) / span : 0;
    const a = k - 1;
    const b = k % xs.length;
    lane.x[i] = xs[a] + (xs[b] - xs[a]) * t;
    lane.z[i] = zs[a] + (zs[b] - zs[a]) * t;
  }
  const wrap = (i: number): number => (loop ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
  for (let i = 0; i < n; i += 1) {
    const a = wrap(i - 1);
    const b = wrap(i + 1);
    lane.yaw[i] = Math.atan2(-(lane.x[b] - lane.x[a]), -(lane.z[b] - lane.z[a]));
  }
  for (let i = 0; i < n; i += 1) {
    const a = wrap(i - 2);
    const b = wrap(i + 2);
    const turn = Math.abs(
      Math.atan2(Math.sin(lane.yaw[b] - lane.yaw[a]), Math.cos(lane.yaw[b] - lane.yaw[a])),
    );
    lane.limit[i] = Math.min(
      options.speed,
      Math.sqrt((CORNERING * 4 * STEP) / Math.max(1e-3, turn)),
    );
  }
  // Twice round, so that a loop slows for a bend just past its start.
  for (let pass = 0; pass < 2; pass += 1)
    for (let i = n - 1; i >= 0; i -= 1) {
      const ahead = lane.limit[wrap(i + 1)];
      lane.limit[i] = Math.min(lane.limit[i], Math.sqrt(ahead * ahead + 2 * BRAKING * STEP));
    }
  return lane;
}

export function laneAt(lane: Lane, s: number): LanePoint {
  const n = lane.x.length;
  const at = lane.loop
    ? ((s % lane.length) + lane.length) % lane.length
    : Math.max(0, Math.min(lane.length - 1.001, s));
  const i = Math.floor(at);
  const t = at - i;
  const a = Math.min(i, n - 1);
  const b = lane.loop ? (i + 1) % n : Math.min(n - 1, i + 1);
  const turn = Math.atan2(Math.sin(lane.yaw[b] - lane.yaw[a]), Math.cos(lane.yaw[b] - lane.yaw[a]));
  return {
    x: lane.x[a] + (lane.x[b] - lane.x[a]) * t,
    z: lane.z[a] + (lane.z[b] - lane.z[a]) * t,
    yaw: lane.yaw[a] + turn * t,
  };
}

export function laneLimit(lane: Lane, s: number): number {
  const at = lane.loop
    ? ((s % lane.length) + lane.length) % lane.length
    : Math.max(0, Math.min(lane.length - 1, s));
  return lane.limit[Math.min(lane.limit.length - 1, Math.floor(at))];
}

/** Distance along a lane of its sample closest to a point. */
export function nearestOnLane(lane: Lane, x: number, z: number): number {
  let best = 0;
  let nearest = Infinity;
  for (let i = 0; i < lane.x.length; i += 1) {
    const distance = (lane.x[i] - x) ** 2 + (lane.z[i] - z) ** 2;
    if (distance >= nearest) continue;
    nearest = distance;
    best = i;
  }
  return best;
}
