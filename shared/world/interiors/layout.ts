import type { Bounds } from '../../core/movement';
import { insideRing, ringBounds, ringDistance } from '../polygon';
import type { Building, Point } from '../types';
import {
  FINISHES,
  LOCKED_ROOMS,
  OPEN_ROOMS,
  PROGRAMS,
  ROOM_NAMES,
  type Program,
  type RoomSpec,
} from './programs';
import type { Core, Interior, InteriorDoor, Room, RoomKind, WallSegment } from './types';

export const FLOOR_HEIGHT = 4;
export const DOOR_WIDTH = 1.4;
export const WALL_THICKNESS = 0.2;
const OUTSIDE = -1;
const EMPTY = 0;

/** Metre grid over the outline. Column 0 starts half a metre off so the front door is centred. */
class Grid {
  readonly x0: number;
  readonly z0: number;
  readonly columns: number;
  readonly rows: number;
  /** 0 outside, 1 touches the outline, 2 well inside it. */
  readonly fit: Uint8Array;

  constructor(ring: readonly Point[]) {
    const bounds = ringBounds(ring);
    this.x0 = Math.floor(bounds.minX) - 0.5;
    this.z0 = Math.floor(bounds.minZ);
    this.columns = Math.ceil(bounds.maxX - this.x0);
    this.rows = Math.ceil(bounds.maxZ - this.z0);
    this.fit = new Uint8Array(this.columns * this.rows);
    for (let index = 0; index < this.fit.length; index += 1) {
      const [x, z] = this.center(index);
      const inside = insideRing(ring, x, z);
      const edge = ringDistance(ring, x, z);
      if (inside && edge > 0.8) this.fit[index] = 2;
      else if (inside || edge < 0.72) this.fit[index] = 1;
    }
  }

  center(index: number): Point {
    return [
      this.x0 + (index % this.columns) + 0.5,
      this.z0 + Math.floor(index / this.columns) + 0.5,
    ];
  }

  at(column: number, row: number): number {
    return column < 0 || row < 0 || column >= this.columns || row >= this.rows
      ? -1
      : row * this.columns + column;
  }

  find(x: number, z: number): number {
    return this.at(Math.floor(x - this.x0), Math.floor(z - this.z0));
  }

  neighbours(index: number): number[] {
    const column = index % this.columns;
    const row = Math.floor(index / this.columns);
    return [
      this.at(column + 1, row),
      this.at(column - 1, row),
      this.at(column, row + 1),
      this.at(column, row - 1),
    ].filter((next) => next >= 0);
  }

  /** Connected group of cells that `test` accepts, breadth first from `starts`. */
  flood(starts: readonly number[], test: (index: number) => boolean): number[] {
    const seen = new Set(starts);
    const queue = [...starts];
    for (let i = 0; i < queue.length; i += 1)
      for (const next of this.neighbours(queue[i]))
        if (!seen.has(next) && test(next)) {
          seen.add(next);
          queue.push(next);
        }
    return queue;
  }
}

interface Plan {
  grid: Grid;
  corridors: Uint8Array;
  /** Which corridor side a cell belongs to, so rooms never run through a corridor line. */
  strips: Int16Array;
  core?: Core;
}

/** Turns a footprint so its front door sits at the origin and faces +Z. */
export function localRing({ ring, door }: Building): Point[] {
  return ring.map(([x, z]) => {
    const px = x - door.x;
    const pz = z - door.z;
    return [px * door.nz - pz * door.nx, px * door.nx + pz * door.nz];
  });
}

function corridorRows(ring: readonly Point[], program: Program): number[] {
  const { minZ, maxZ } = ringBounds(ring);
  const depth = maxZ - minZ;
  if (program.hall) return depth < 14 ? [] : [-8.5];
  if (depth < 9) return [];
  const count = Math.max(1, Math.round(depth / program.spacing));
  return Array.from({ length: count }, (_, i) => maxZ - ((i + 0.5) * depth) / count);
}

/** Corridors: rows across the building, a spine from the front door, and links to stray parts. */
function plan(ring: readonly Point[], program: Program, floors: number): Plan {
  const grid = new Grid(ring);
  const size = grid.fit.length;
  const corridors = new Uint8Array(size);
  const strips = new Int16Array(size);
  const rows = corridorRows(ring, program);
  const lowest = Math.min(-3, ...rows);
  for (let index = 0; index < size; index += 1) {
    const [x, z] = grid.center(index);
    let band = 0;
    rows.forEach((row, i) => {
      if (z < row) band = i * 2 + 1;
      if (i + 1 < rows.length && z < (row + rows[i + 1]) / 2) band = i * 2 + 2;
    });
    strips[index] = band;
    if (grid.fit[index] < 2) continue;
    if (rows.some((row) => Math.abs(z - row) < 1.5)) corridors[index] = 1;
    if (Math.abs(x) < 1.5 && z < 0 && z > lowest) corridors[index] = 1;
  }
  // The first steps inside the door count even when the wall is close.
  for (const x of [-1, 0, 1])
    for (const z of [-0.5, -1.5, -2.5]) {
      const index = grid.find(x, z);
      if (index >= 0 && grid.fit[index] > 0) corridors[index] = 1;
    }
  connect(grid, corridors);
  const core = floors > 1 ? placeCore(grid, corridors) : undefined;
  return { grid, corridors, strips, ...(core ? { core } : {}) };
}

/** Corridor cells you can walk to from `start` without squeezing through a one-metre gap. */
function walkFrom(grid: Grid, corridors: Uint8Array, start: number): Set<number> {
  const { columns } = grid;
  const block = (index: number): number[] => [
    index,
    index + 1,
    index + columns,
    index + columns + 1,
  ];
  const fits = (index: number): boolean =>
    index >= 0 &&
    index % columns < columns - 1 &&
    index + columns + 1 < corridors.length &&
    block(index).every((cell) => corridors[cell] === 1);
  const starts = [start, start - 1, start - columns, start - columns - 1].filter(fits);
  return new Set(grid.flood(starts, fits).flatMap(block));
}

function connect(grid: Grid, corridors: Uint8Array): void {
  const start = grid.find(0, -0.5);
  for (let guard = 0; guard < 40; guard += 1) {
    const known = walkFrom(grid, corridors, start);
    if (known.size === 0) known.add(start);
    const stray = corridors.findIndex((value, index) => value === 1 && !known.has(index));
    if (stray < 0) return;
    const targets = walkFrom(grid, corridors, stray);
    if (targets.size < 9) {
      corridors[stray] = 0;
      for (const index of targets) if (!known.has(index)) corridors[index] = 0;
      continue;
    }
    // Dig the shortest way through the building to the stray corridor.
    const previous = new Map<number, number>();
    const queue = [...known];
    let hit = -1;
    for (let i = 0; i < queue.length && hit < 0; i += 1)
      for (const next of grid.neighbours(queue[i])) {
        if (known.has(next) || previous.has(next) || grid.fit[next] < 2) continue;
        previous.set(next, queue[i]);
        queue.push(next);
        if (targets.has(next)) {
          hit = next;
          break;
        }
      }
    if (hit < 0) {
      for (const index of targets) if (!known.has(index)) corridors[index] = 0;
      continue;
    }
    const widen = (index: number): void => {
      corridors[index] = 1;
      const column = index % grid.columns;
      const row = Math.floor(index / grid.columns);
      for (let dc = -1; dc <= 1; dc += 1)
        for (let dr = -1; dr <= 1; dr += 1) {
          const next = grid.at(column + dc, row + dr);
          if (next >= 0 && grid.fit[next] === 2) corridors[next] = 1;
        }
    };
    let index = hit;
    while (!known.has(index)) {
      widen(index);
      index = previous.get(index) ?? start;
    }
    widen(index);
  }
}

/** Stairwell sizes from roomy to tight. The tight ones borrow walking space from the corridor. */
const CORE_SIZES = [
  { long: 14, deep: 5, lift: true },
  { long: 14, deep: 4, lift: true },
  { long: 14, deep: 3, lift: true },
  { long: 12, deep: 3, lift: false },
];

function placeCore(grid: Grid, corridors: Uint8Array): Core | undefined {
  for (const size of CORE_SIZES) {
    const core = fitCore(grid, corridors, size);
    if (core) return core;
  }
  return undefined;
}

/** Finds the free spot nearest the entrance where the stairwell fits beside a corridor. */
function fitCore(
  grid: Grid,
  corridors: Uint8Array,
  { long, deep, lift }: (typeof CORE_SIZES)[number],
): Core | undefined {
  let best: { score: number; column: number; row: number; axis: 'x' | 'z'; side: number } | null =
    null;
  for (const axis of ['x', 'z'] as const) {
    const w = axis === 'x' ? long : deep;
    const d = axis === 'x' ? deep : long;
    for (let row = 0; row + d <= grid.rows; row += 1)
      for (let column = 0; column + w <= grid.columns; column += 1) {
        const x = grid.x0 + column + w / 2;
        const z = grid.z0 + row + d / 2;
        const score = Math.abs(x) + Math.abs(z) * 1.2;
        const inLobby = Math.abs(x) - w / 2 < (deep > 3 ? 5 : 2) && z + d / 2 > -5;
        if ((best && score >= best.score) || inLobby) continue;
        for (const side of [-1, 1]) {
          let touching = 0;
          for (let i = 0; i < long; i += 1) {
            const next =
              axis === 'x'
                ? grid.at(column + i, side < 0 ? row - 1 : row + d)
                : grid.at(side < 0 ? column - 1 : column + w, row + i);
            if (next >= 0 && corridors[next] === 1) touching += 1;
          }
          if (touching < long - 1) continue;
          let free = true;
          for (let r = row; r < row + d && free; r += 1)
            for (let c = column; c < column + w && free; c += 1) {
              const index = grid.at(c, r);
              free = grid.fit[index] === 2 && corridors[index] === 0;
            }
          if (free) best = { score, column, row, axis, side };
        }
      }
  }
  if (!best) return undefined;
  const { column, row, axis, side } = best;
  const minX = grid.x0 + column;
  const minZ = grid.z0 + row;
  const alongX = axis === 'x';
  const bounds: Bounds = {
    minX,
    maxX: minX + (alongX ? long : deep),
    minZ,
    maxZ: minZ + (alongX ? deep : long),
  };
  // Stairs and lift stand against the side away from the corridor.
  const [near, far] = alongX ? [bounds.minZ, bounds.maxZ] : [bounds.minX, bounds.maxX];
  const [from, to] = side < 0 ? [far - 2.5, far - 0.1] : [near + 0.1, near + 2.5];
  const start = alongX ? minX : minZ;
  const strip = (a: number, b: number): Bounds =>
    alongX
      ? { minX: start + a, maxX: start + b, minZ: from, maxZ: to }
      : { minX: from, maxX: to, minZ: start + a, maxZ: start + b };
  const front = side < 0 ? from - 0.9 : to + 0.9;
  return {
    bounds,
    axis,
    stairs: strip(1.8, 9.8),
    ...(lift
      ? {
          lift: strip(11.8, 13.9),
          liftFront: alongX ? [start + 12.85, front] : [front, start + 12.85],
          liftFacing: alongX ? (side < 0 ? Math.PI : 0) : side < 0 ? -Math.PI / 2 : Math.PI / 2,
        }
      : {}),
  };
}

const HALLS = new Set<RoomKind>(['theatre', 'arena', 'court']);

interface Draft {
  kind: RoomKind;
  name: string;
  cells: number[];
}

/** Cuts the space between corridors into rooms, nearest to the entrance first. */
function drafts(
  { grid, corridors, strips, core }: Plan,
  program: Program,
  floor: number,
  labels: Int16Array,
): Draft[] {
  const list = floor > 0 ? (program.upper ?? program.ground) : program.ground;
  const rooms: Draft[] = [];
  const claim = (kind: RoomKind, name: string, cells: number[]): void => {
    rooms.push({ kind, name, cells });
    for (const index of cells) labels[index] = rooms.length;
  };
  labels.fill(EMPTY);
  for (let index = 0; index < labels.length; index += 1)
    if (grid.fit[index] === 0) labels[index] = OUTSIDE;
  const all = Array.from(labels.keys());
  claim(
    'corridor',
    ROOM_NAMES.corridor,
    all.filter((index) => corridors[index] === 1),
  );
  if (core)
    claim(
      'core',
      ROOM_NAMES.core,
      all.filter((index) => {
        const [x, z] = grid.center(index);
        const { minX, maxX, minZ, maxZ } = core.bounds;
        return x > minX && x < maxX && z > minZ && z < maxZ;
      }),
    );
  if (floor === 0) {
    const front = grid.find(0, -0.5);
    const lobby = grid
      .flood([front], (index) => {
        const [x, z] = grid.center(index);
        return Math.abs(x) < 7 && z < 1 && z > -8 && labels[index] !== OUTSIDE;
      })
      .filter((index) => labels[index] === EMPTY && strips[index] === strips[front]);
    claim('lobby', ROOM_NAMES.lobby, lobby);
  }
  const first = [...list.first];
  let turn = 0;
  const groups: { cells: number[]; distance: number }[] = [];
  for (const index of all) {
    if (labels[index] !== EMPTY || groups.some((group) => group.cells.includes(index))) continue;
    const cells = grid.flood(
      [index],
      (next) => labels[next] === EMPTY && strips[next] === strips[index],
    );
    const distance = Math.min(
      ...cells.map((cell) => {
        const [x, z] = grid.center(cell);
        return Math.abs(x) + Math.abs(z);
      }),
    );
    groups.push({ cells, distance });
  }
  groups.sort((a, b) => a.distance - b.distance);
  for (const { cells } of groups) {
    let rest = cells;
    while (rest.length > 0) {
      const xs = rest.map((index) => grid.center(index)[0]);
      const zs = rest.map((index) => grid.center(index)[1]);
      const minX = Math.min(...xs) - 0.5;
      const maxX = Math.max(...xs) + 0.5;
      const minZ = Math.min(...zs) - 0.5;
      const maxZ = Math.max(...zs) + 0.5;
      const width = maxX - minX;
      const depth = maxZ - minZ;
      // Tall leftover pieces beside a cross corridor are cut the other way.
      const across = width >= 4 || width >= depth;
      const span = across ? width : depth;
      const solid = rest.filter((index) => grid.fit[index] === 2).length;
      if (solid < 7 || Math.min(width, depth) < 2) {
        claim('storage', ROOM_NAMES.storage, rest);
        break;
      }
      const wanted = first.findIndex(
        (spec) => spec.width <= span + 2.5 && roomy(spec, across ? depth : width),
      );
      let spec: RoomSpec;
      if (wanted >= 0) [spec] = first.splice(wanted, 1);
      else {
        spec = { kind: span < 3.4 ? 'storage' : 'office', width: 4, name: '' };
        for (let i = 0; i < list.then.length; i += 1) {
          const candidate = list.then[(turn + i) % list.then.length];
          if (candidate.width > span + 1.5 || !roomy(candidate, across ? depth : width)) continue;
          spec = candidate;
          turn += i + 1;
          break;
        }
      }
      // Behind a hall, whatever is left over is backstage and stays shut.
      if (program.hall && depth > 14 && !HALLS.has(spec.kind)) {
        claim('storage', 'Backstage', rest);
        break;
      }
      const take =
        (program.hall && HALLS.has(spec.kind)) || span - spec.width < 3 || span <= spec.width * 1.25
          ? span
          : Math.round(spec.width);
      const fromLow = across ? Math.abs(minX) <= Math.abs(maxX) : Math.abs(minZ) <= Math.abs(maxZ);
      const cut = across
        ? fromLow
          ? minX + take
          : maxX - take
        : fromLow
          ? minZ + take
          : maxZ - take;
      const inside = (index: number): boolean => {
        const value = grid.center(index)[across ? 0 : 1];
        return fromLow ? value < cut : value > cut;
      };
      const taken = rest.filter(inside);
      rest = rest.filter((index) => !inside(index));
      // Behind a slanted wall there may be floor but no usable rectangle. The planned room waits
      // for a better place and this one becomes a cupboard.
      const { minX: left, maxX: right, minZ: back, maxZ: front } = clearRect(grid, taken);
      const [along, deep] = across ? [right - left, front - back] : [front - back, right - left];
      if (deep < 2.9 || along < Math.max(2.9, Math.min(spec.width * 0.7, 8))) {
        if (wanted >= 0) first.splice(wanted, 0, spec);
        const small = deep < 2.9 || along < 2.9;
        const kind = small ? 'storage' : 'office';
        claim(kind, ROOM_NAMES[kind], taken);
        continue;
      }
      claim(spec.kind, spec.name || ROOM_NAMES[spec.kind], taken);
    }
  }
  return rooms;
}

/** Halls are only worth cutting where the building is deep enough for them. */
function roomy(spec: RoomSpec, depth: number): boolean {
  if (spec.kind === 'court' || spec.kind === 'theatre') return depth >= 12;
  if (spec.kind === 'arena') return depth >= 24;
  if (spec.kind === 'lecture' || spec.kind === 'fitness') return depth >= 7;
  return depth >= 3;
}

/** Biggest rectangle of cells that all belong to the room and stay clear of the outer wall. */
function clearRect(grid: Grid, cells: readonly number[]): Bounds {
  const heights = new Map<number, number>();
  const own = new Set(cells.filter((index) => grid.fit[index] === 2));
  let best = { area: 0, minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  for (const index of [...own].sort((a, b) => a - b)) {
    heights.set(index, (heights.get(index - grid.columns) ?? 0) + 1);
    const column = index % grid.columns;
    let low = Infinity;
    for (let c = column; c >= 0; c -= 1) {
      const height = heights.get(index - (column - c));
      if (!height) break;
      low = Math.min(low, height);
      const width = column - c + 1;
      if (width * low <= best.area) continue;
      const minX = grid.x0 + c;
      const maxZ = grid.z0 + Math.floor(index / grid.columns) + 1;
      best = { area: width * low, minX, maxX: minX + width, minZ: maxZ - low, maxZ };
    }
  }
  return { minX: best.minX, maxX: best.maxX, minZ: best.minZ, maxZ: best.maxZ };
}

/** Covers a set of cells with as few rectangles as a simple greedy pass finds. */
function patches(grid: Grid, cells: readonly number[]): Bounds[] {
  const left = new Set(cells);
  const list: Bounds[] = [];
  for (const start of [...cells].sort((a, b) => a - b)) {
    if (!left.has(start)) continue;
    let width = 1;
    while ((start + width) % grid.columns !== 0 && left.has(start + width)) width += 1;
    let depth = 1;
    const full = (row: number): boolean => {
      for (let i = 0; i < width; i += 1)
        if (!left.has(start + row * grid.columns + i)) return false;
      return true;
    };
    while (full(depth)) depth += 1;
    for (let r = 0; r < depth; r += 1)
      for (let c = 0; c < width; c += 1) left.delete(start + r * grid.columns + c);
    const minX = grid.x0 + (start % grid.columns);
    const minZ = grid.z0 + Math.floor(start / grid.columns);
    list.push({ minX, maxX: minX + width, minZ, maxZ: minZ + depth });
  }
  return list;
}

interface Edge {
  axis: 'x' | 'z';
  /** Fixed coordinate of the wall line. */
  line: number;
  from: number;
  to: number;
  low: number;
  high: number;
}

/** Straight runs where two differently labelled cells meet. `low` is the cell on the smaller side. */
function edges(grid: Grid, labels: Int16Array): Edge[] {
  const runs: Edge[] = [];
  const scan = (axis: 'x' | 'z', lines: number, length: number): void => {
    for (let line = 1; line < lines; line += 1) {
      let open: Edge | null = null;
      for (let i = 0; i < length; i += 1) {
        const a = axis === 'x' ? grid.at(i, line - 1) : grid.at(line - 1, i);
        const b = axis === 'x' ? grid.at(i, line) : grid.at(line, i);
        const low = labels[a];
        const high = labels[b];
        if (open && (open.low !== low || open.high !== high)) open = null;
        if (low === high || low === OUTSIDE || high === OUTSIDE) continue;
        const at = (axis === 'x' ? grid.x0 : grid.z0) + i;
        if (!open) {
          open = {
            axis,
            line: (axis === 'x' ? grid.z0 : grid.x0) + line,
            from: at,
            to: at,
            low,
            high,
          };
          runs.push(open);
        }
        open.to = at + 1;
      }
    }
  };
  scan('x', grid.rows, grid.columns);
  scan('z', grid.columns, grid.rows);
  return runs;
}

/** Parts of an axis-aligned wall that lie inside the outline. */
function clipToRing(
  ring: readonly Point[],
  axis: 'x' | 'z',
  line: number,
  from: number,
  to: number,
): [number, number][] {
  const cuts = [from, to];
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const [a0, a1, b0, b1] = axis === 'x' ? [ax, az, bx, bz] : [az, ax, bz, bx];
    if (a1 > line === b1 > line) continue;
    const at = a0 + ((b0 - a0) * (line - a1)) / (b1 - a1);
    if (at > from && at < to) cuts.push(at);
  }
  cuts.sort((a, b) => a - b);
  const parts: [number, number][] = [];
  for (let i = 1; i < cuts.length; i += 1) {
    const middle = (cuts[i - 1] + cuts[i]) / 2;
    const inside = axis === 'x' ? insideRing(ring, middle, line) : insideRing(ring, line, middle);
    if (inside && cuts[i] - cuts[i - 1] > 0.02) parts.push([cuts[i - 1], cuts[i]]);
  }
  return parts;
}

export type Layout = Omit<Interior, 'furniture'>;

export function layOut(building: Building): Layout {
  if (building.program === 'none' || !building.interior)
    throw new Error(`${building.id} has no interior`);
  const program = PROGRAMS[building.program];
  const ring = localRing(building);
  const single = program.hall || (program.maxFloors ?? 9) === 1;
  let floors = single
    ? 1
    : Math.max(
        1,
        Math.min(building.floors, program.maxFloors ?? 5, Math.round(building.height / 3)),
      );
  const made = plan(ring, program, floors);
  const { grid, core } = made;
  if (!core) floors = 1;
  const walls: WallSegment[] = [];
  const doors: InteriorDoor[] = [];
  const rooms: Room[] = [];
  const labels = new Int16Array(grid.fit.length);
  for (let floor = 0; floor < floors; floor += 1) {
    const found = drafts(made, program, floor, labels);
    // Slivers left by a slanted wall become cupboards: too narrow to furnish or turn round in.
    const rects = found.map((draft) => clearRect(grid, draft.cells));
    found.forEach((draft, i) => {
      const { minX, maxX, minZ, maxZ } = rects[i];
      if (!OPEN_ROOMS.has(draft.kind) && Math.min(maxX - minX, maxZ - minZ) < 2.9) {
        draft.kind = 'storage';
        draft.name = ROOM_NAMES.storage;
      }
    });
    const runs = edges(grid, labels);
    const isOpen = (label: number): boolean => label > 0 && OPEN_ROOMS.has(found[label - 1].kind);
    // An open room has to join the corridor somewhere. One that does not is walled off.
    const reached = new Set<number>([1]);
    for (const label of reached)
      for (const { low, high, from, to } of runs) {
        if (to - from < 2 || (low !== label && high !== label)) continue;
        const other = low === label ? high : low;
        if (isOpen(other)) reached.add(other);
      }
    found.forEach((draft, i) => {
      if (!isOpen(i + 1) || reached.has(i + 1)) return;
      draft.kind = 'storage';
      draft.name = ROOM_NAMES.storage;
    });
    const through = new Set<number>();
    const entrances = new Map<number, { edge: Edge; at: number }[]>();
    /** Longest stretch of an edge with two clear metres on both sides. */
    const doorway = (edge: Edge): [number, number] => {
      let best: [number, number] = [0, 0];
      let start = NaN;
      for (let at = edge.from; at <= edge.to; at += 1) {
        const good =
          at < edge.to &&
          [-1.5, -0.5, 0.5, 1.5].every((offset) => {
            const cell =
              edge.axis === 'x'
                ? grid.find(at + 0.5, edge.line + offset)
                : grid.find(edge.line + offset, at + 0.5);
            return (
              cell >= 0 &&
              grid.fit[cell] === 2 &&
              labels[cell] === (offset < 0 ? edge.low : edge.high)
            );
          });
        if (good && Number.isNaN(start)) start = at;
        if (good || Number.isNaN(start)) continue;
        if (at - start > best[1] - best[0]) best = [start, at];
        start = NaN;
      }
      return best;
    };
    // Rooms get a door onto a corridor when they touch one, and otherwise into the room before.
    for (let pass = 0; pass < 4; pass += 1)
      found.forEach((_, i) => {
        const label = i + 1;
        if (reached.has(label)) return;
        const options = runs
          .filter((edge) => {
            const other = edge.low === label ? edge.high : edge.high === label ? edge.low : 0;
            if (other <= 0 || !reached.has(other)) return false;
            const { kind } = found[other - 1];
            return (pass > 0 || isOpen(other)) && kind !== 'core' && !LOCKED_ROOMS.has(kind);
          })
          .map((edge) => {
            const part = doorway(edge);
            return { edge, part, length: part[1] - part[0] };
          })
          .filter(({ length }) => length >= 2)
          .sort((a, b) => b.length - a.length);
        if (options.length === 0) return;
        const { edge, length, part } = options[0];
        const spots = length > 16 ? [0.25, 0.75] : [0.5];
        entrances.set(
          label,
          spots.map((t) => ({ edge, at: part[0] + (part[1] - part[0]) * t })),
        );
        reached.add(label);
        const host = edge.low === label ? edge.high : edge.low;
        if (!isOpen(host)) through.add(host);
      });
    let number = 1;
    found.forEach((draft, i) => {
      const label = i + 1;
      const entrance = entrances.get(label);
      const open = isOpen(label);
      if (draft.cells.length === 0) return;
      const numbered = !open && !LOCKED_ROOMS.has(draft.kind) && draft.kind !== 'restroom';
      const code = `${floor + 1}${String(number).padStart(2, '0')}`;
      if (numbered) number += 1;
      const rect = rects[i];
      const center: Point = [(rect.minX + rect.maxX) / 2, (rect.minZ + rect.maxZ) / 2];
      rooms.push({
        index: label,
        kind: draft.kind,
        name: numbered ? `${draft.name} ${code}` : draft.name,
        floor,
        open,
        locked: !open && (LOCKED_ROOMS.has(draft.kind) || !entrance),
        through: through.has(label),
        finish: FINISHES[draft.kind],
        patches: patches(grid, draft.cells),
        rect,
        front: frontOf(rect, center, entrance?.[0], runs, label, found, isOpen),
        center,
      });
    });
    for (const edge of runs) {
      if (isOpen(edge.low) && isOpen(edge.high)) continue;
      const gaps: number[] = [];
      for (const [label, list_] of entrances)
        for (const entry of list_)
          if (entry.edge === edge) {
            gaps.push(entry.at);
            const { kind } = found[label - 1];
            const room = rooms.find(
              (candidate) => candidate.floor === floor && candidate.index === label,
            );
            doors.push({
              id: `door:${building.id}:${doors.length}`,
              x: edge.axis === 'x' ? entry.at : edge.line,
              z: edge.axis === 'x' ? edge.line : entry.at,
              floor,
              room: label,
              axis: edge.axis,
              label: room?.name ?? ROOM_NAMES[kind],
              locked: LOCKED_ROOMS.has(kind),
            });
          }
      gaps.sort((a, b) => a - b);
      for (const [from, to] of clipToRing(ring, edge.axis, edge.line, edge.from, edge.to)) {
        let cursor = from;
        for (const stop of [...gaps, Infinity]) {
          const end = Math.min(to, stop - DOOR_WIDTH / 2);
          if (end - cursor > 0.02)
            walls.push(
              edge.axis === 'x'
                ? { x1: cursor, z1: edge.line, x2: end, z2: edge.line, floor }
                : { x1: edge.line, z1: cursor, x2: edge.line, z2: end, floor },
            );
          cursor = Math.max(cursor, stop + DOOR_WIDTH / 2);
          if (cursor >= to) break;
        }
      }
    }
  }
  return {
    zone: building.interior,
    campus: building.campus,
    building: building.id,
    name: building.name ?? building.id,
    program: building.program,
    style: building.style,
    ring,
    bounds: ringBounds(ring),
    floors,
    floorHeight: single
      ? Math.min(program.height ?? FLOOR_HEIGHT, Math.max(FLOOR_HEIGHT, building.height - 0.5))
      : FLOOR_HEIGHT,
    walls,
    doors,
    rooms,
    risers: [],
    ...(core ? { core } : {}),
    entry: [0, -1.7],
  };
}

function frontOf(
  rect: Bounds,
  center: Point,
  entrance: { edge: Edge; at: number } | undefined,
  runs: readonly Edge[],
  label: number,
  found: readonly Draft[],
  isOpen: (label: number) => boolean,
): number {
  const side = (axis: 'x' | 'z', line: number): number =>
    axis === 'x' ? (line > center[1] ? 0 : 2) : line > center[0] ? 1 : 3;
  if (entrance) return side(entrance.edge.axis, entrance.edge.line);
  let best = { length: 0, turn: 0 };
  for (const edge of runs) {
    const other = edge.low === label ? edge.high : edge.high === label ? edge.low : 0;
    if (other <= 0 || !isOpen(other) || found[other - 1].kind !== 'corridor') continue;
    const length = edge.to - edge.from;
    if (length > best.length) best = { length, turn: side(edge.axis, edge.line) };
  }
  return best.length > 0 ? best.turn : rect.maxX - rect.minX > 0 ? 0 : 2;
}
