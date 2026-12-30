import { insideRing } from '../world/polygon';
import { sampleHeights, type HeightGrid } from '../world/terrain';
import type { Bounds } from './movement';

/** Axis-aligned solid. Its top can be stood on when it is low enough to step or jump onto. */
export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  /** Dynamic colliders (doors) are ignored while their id is in the open set. */
  id?: string;
  /** Solid to walkers, but rays pass: outer walls of a room are drawn from the inside only. */
  seeThrough?: boolean;
}

/** Upright cylinder used for trees, lamps, and columns. */
export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  maxY: number;
}

/** Upright wall of any direction, for building outlines and rooms that are not square. */
export interface SegmentCollider {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  minY: number;
  maxY: number;
  seeThrough?: boolean;
}

/** Outline of something nobody can be inside of. Its edges are walls; its area rejects spawns. */
export interface SolidRing {
  ring: [number, number][];
  bounds: Bounds;
  minY: number;
  maxY: number;
}

/** Walkable rectangle; a ramp when `y0 !== y1`, rising from its min to max edge along `axis`. */
export interface Surface extends Bounds {
  y0: number;
  y1: number;
  axis: 'x' | 'z';
}

export const STEP_HEIGHT = 0.45;
const CELL = 8;

interface Cell {
  boxes: BoxCollider[];
  circles: CircleCollider[];
  surfaces: Surface[];
  segments: SegmentCollider[];
  rings: SolidRing[];
}

/** Everything solid in a zone beyond boxes. */
export interface CollisionExtras {
  circles?: readonly CircleCollider[];
  surfaces?: readonly Surface[];
  segments?: readonly SegmentCollider[];
  rings?: readonly SolidRing[];
  terrain?: HeightGrid;
}

export function surfaceHeight(surface: Surface, x: number, z: number): number {
  if (surface.y0 === surface.y1) return surface.y0;
  const t =
    surface.axis === 'x'
      ? (x - surface.minX) / (surface.maxX - surface.minX)
      : (z - surface.minZ) / (surface.maxZ - surface.minZ);
  return surface.y0 + (surface.y1 - surface.y0) * Math.max(0, Math.min(1, t));
}

/** Immutable collision set with a uniform-grid broad phase. */
export class CollisionWorld {
  private readonly cells = new Map<number, Cell>();
  private readonly found: Cell = emptyCell();
  readonly terrain: HeightGrid | undefined;
  readonly openDoors = new Set<string>();

  constructor(
    readonly bounds: Bounds,
    readonly boxes: readonly BoxCollider[],
    extras: CollisionExtras = {},
  ) {
    const { circles = [], surfaces = [], segments = [], rings = [] } = extras;
    this.terrain = extras.terrain;
    for (const box of boxes) this.insert(box, (cell) => cell.boxes.push(box));
    for (const surface of surfaces) this.insert(surface, (cell) => cell.surfaces.push(surface));
    for (const circle of circles)
      this.insert(
        {
          minX: circle.x - circle.radius,
          maxX: circle.x + circle.radius,
          minZ: circle.z - circle.radius,
          maxZ: circle.z + circle.radius,
        },
        (cell) => cell.circles.push(circle),
      );
    for (const segment of segments) this.insertSegment(segment);
    for (const solid of rings) {
      const { ring, minY, maxY } = solid;
      this.insert(solid.bounds, (cell) => cell.rings.push(solid));
      ring.forEach(([x1, z1], i) => {
        const [x2, z2] = ring[(i + 1) % ring.length];
        this.insertSegment({ x1, z1, x2, z2, minY, maxY });
      });
    }
  }

  private insertSegment(segment: SegmentCollider): void {
    // A long slanted wall would fill its whole bounding box, so it is filed piece by piece.
    const { x1, z1, x2, z2 } = segment;
    const pieces = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / (CELL * 2)));
    const filed = new Set<Cell>();
    for (let i = 0; i < pieces; i += 1) {
      const ax = x1 + ((x2 - x1) * i) / pieces;
      const az = z1 + ((z2 - z1) * i) / pieces;
      const bx = x1 + ((x2 - x1) * (i + 1)) / pieces;
      const bz = z1 + ((z2 - z1) * (i + 1)) / pieces;
      this.insert(
        {
          minX: Math.min(ax, bx),
          maxX: Math.max(ax, bx),
          minZ: Math.min(az, bz),
          maxZ: Math.max(az, bz),
        },
        (cell) => {
          if (filed.has(cell)) return;
          filed.add(cell);
          cell.segments.push(segment);
        },
      );
    }
  }

  private insert(area: Bounds, add: (cell: Cell) => void): void {
    for (let cx = Math.floor(area.minX / CELL); cx <= Math.floor(area.maxX / CELL); cx += 1)
      for (let cz = Math.floor(area.minZ / CELL); cz <= Math.floor(area.maxZ / CELL); cz += 1) {
        const key = (cx + 512) * 1024 + (cz + 512);
        let cell = this.cells.get(key);
        if (!cell) {
          cell = emptyCell();
          this.cells.set(key, cell);
        }
        add(cell);
      }
  }

  private query(area: Bounds): Cell {
    const minCx = Math.floor(area.minX / CELL);
    const maxCx = Math.floor(area.maxX / CELL);
    const minCz = Math.floor(area.minZ / CELL);
    const maxCz = Math.floor(area.maxZ / CELL);
    if (minCx === maxCx && minCz === maxCz)
      return this.cells.get((minCx + 512) * 1024 + (minCz + 512)) ?? EMPTY_CELL;
    const { boxes, circles, surfaces, segments, rings } = this.found;
    boxes.length = 0;
    circles.length = 0;
    surfaces.length = 0;
    segments.length = 0;
    rings.length = 0;
    for (let cx = minCx; cx <= maxCx; cx += 1)
      for (let cz = minCz; cz <= maxCz; cz += 1) {
        const cell = this.cells.get((cx + 512) * 1024 + (cz + 512));
        if (!cell) continue;
        for (const box of cell.boxes) if (!boxes.includes(box)) boxes.push(box);
        for (const circle of cell.circles) if (!circles.includes(circle)) circles.push(circle);
        for (const surface of cell.surfaces)
          if (!surfaces.includes(surface)) surfaces.push(surface);
        for (const segment of cell.segments)
          if (!segments.includes(segment)) segments.push(segment);
        for (const ring of cell.rings) if (!rings.includes(ring)) rings.push(ring);
      }
    return this.found;
  }

  private isOpen(box: BoxCollider): boolean {
    return box.id !== undefined && this.openDoors.has(box.id);
  }

  private around(x: number, z: number, radius: number): Cell {
    return this.query({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius });
  }

  /** Highest standable height under a character whose feet are at `y`. */
  groundHeight(x: number, z: number, y: number, radius = 0): number {
    const cell = this.around(x, z, radius);
    const reach = y + STEP_HEIGHT;
    let ground = this.terrain ? sampleHeights(this.terrain, x, z) : 0;
    for (const surface of cell.surfaces) {
      if (x < surface.minX || x > surface.maxX || z < surface.minZ || z > surface.maxZ) continue;
      const height = surfaceHeight(surface, x, z);
      if (height <= reach && height > ground) ground = height;
    }
    for (const box of cell.boxes) {
      if (box.maxY > reach || box.maxY <= ground || this.isOpen(box)) continue;
      if (
        x < box.minX - radius ||
        x > box.maxX + radius ||
        z < box.minZ - radius ||
        z > box.maxZ + radius
      )
        continue;
      ground = box.maxY;
    }
    return ground;
  }

  /** Pushes a vertical cylinder out of every solid it overlaps, producing natural wall sliding. */
  resolve(x: number, y: number, z: number, radius: number, height: number): [number, number] {
    let px = x;
    let pz = z;
    const feet = y + STEP_HEIGHT;
    const head = y + height;
    for (let iteration = 0; iteration < 4; iteration += 1) {
      let moved = false;
      const cell = this.around(px, pz, radius);
      for (const box of cell.boxes) {
        if (box.maxY <= feet || box.minY >= head || this.isOpen(box)) continue;
        const nearX = Math.max(box.minX, Math.min(px, box.maxX));
        const nearZ = Math.max(box.minZ, Math.min(pz, box.maxZ));
        const dx = px - nearX;
        const dz = pz - nearZ;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared >= radius * radius) continue;
        if (distanceSquared > 1e-9) {
          const distance = Math.sqrt(distanceSquared);
          px = nearX + (dx / distance) * radius;
          pz = nearZ + (dz / distance) * radius;
        } else {
          // The centre is inside the box: leave through the closest face.
          const left = px - box.minX;
          const right = box.maxX - px;
          const back = pz - box.minZ;
          const front = box.maxZ - pz;
          const least = Math.min(left, right, back, front);
          if (least === left) px = box.minX - radius;
          else if (least === right) px = box.maxX + radius;
          else if (least === back) pz = box.minZ - radius;
          else pz = box.maxZ + radius;
        }
        moved = true;
      }
      for (const wall of cell.segments) {
        if (wall.maxY <= feet || wall.minY >= head) continue;
        const [nearX, nearZ] = nearestOn(wall, px, pz);
        const dx = px - nearX;
        const dz = pz - nearZ;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared >= radius * radius || distanceSquared < 1e-12) continue;
        const distance = Math.sqrt(distanceSquared);
        px = nearX + (dx / distance) * radius;
        pz = nearZ + (dz / distance) * radius;
        moved = true;
      }
      for (const circle of cell.circles) {
        if (circle.maxY <= feet) continue;
        const dx = px - circle.x;
        const dz = pz - circle.z;
        const reach = radius + circle.radius;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared >= reach * reach) continue;
        const distance = Math.sqrt(distanceSquared);
        px = circle.x + (distance > 1e-6 ? dx / distance : 1) * reach;
        pz = circle.z + (distance > 1e-6 ? dz / distance : 0) * reach;
        moved = true;
      }
      if (!moved) break;
    }
    px = Math.max(this.bounds.minX + radius, Math.min(this.bounds.maxX - radius, px));
    pz = Math.max(this.bounds.minZ + radius, Math.min(this.bounds.maxZ - radius, pz));
    return [px, pz];
  }

  overlaps(x: number, y: number, z: number, radius: number, height: number): boolean {
    const cell = this.around(x, z, radius);
    const feet = y + STEP_HEIGHT;
    const head = y + height;
    for (const box of cell.boxes) {
      if (box.maxY <= feet || box.minY >= head || this.isOpen(box)) continue;
      const dx = x - Math.max(box.minX, Math.min(x, box.maxX));
      const dz = z - Math.max(box.minZ, Math.min(z, box.maxZ));
      if (dx * dx + dz * dz < radius * radius - 1e-6) return true;
    }
    for (const wall of cell.segments) {
      if (wall.maxY <= feet || wall.minY >= head) continue;
      if (distanceSquaredTo(wall, x, z) < radius * radius - 1e-6) return true;
    }
    for (const { ring, bounds, minY, maxY } of cell.rings) {
      if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) continue;
      if (maxY > feet && minY < head && insideRing(ring, x, z)) return true;
    }
    for (const circle of cell.circles) {
      if (circle.maxY <= feet) continue;
      const dx = x - circle.x;
      const dz = z - circle.z;
      const reach = radius + circle.radius;
      if (dx * dx + dz * dz < reach * reach - 1e-6) return true;
    }
    return false;
  }

  /** Fraction (0..1) of a segment that is free of solids. Used for camera and sight checks. */
  raycast(
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    padding = 0,
  ): number {
    const cell = this.query({
      minX: Math.min(from[0], to[0]) - padding,
      maxX: Math.max(from[0], to[0]) + padding,
      minZ: Math.min(from[2], to[2]) - padding,
      maxZ: Math.max(from[2], to[2]) + padding,
    });
    let nearest = 1;
    for (const box of cell.boxes) {
      if (box.seeThrough || this.isOpen(box)) continue;
      const hit = segmentBox(from, to, box, padding);
      if (hit < nearest) nearest = hit;
    }
    for (const wall of cell.segments) {
      if (wall.seeThrough) continue;
      const hit = segmentWall(from, to, wall, padding);
      if (hit < nearest) nearest = hit;
    }
    if (this.terrain) {
      const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
      const steps = Math.ceil(length / 1.5);
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        if (t >= nearest) break;
        const y = from[1] + (to[1] - from[1]) * t;
        const ground = sampleHeights(
          this.terrain,
          from[0] + (to[0] - from[0]) * t,
          from[2] + (to[2] - from[2]) * t,
        );
        if (y < ground + padding) return Math.min(nearest, (i - 1) / steps);
      }
    }
    return nearest;
  }
}

function emptyCell(): Cell {
  return { boxes: [], circles: [], surfaces: [], segments: [], rings: [] };
}
const EMPTY_CELL = emptyCell();

function nearestOn(wall: SegmentCollider, x: number, z: number): [number, number] {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const length = dx * dx + dz * dz;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((x - wall.x1) * dx + (z - wall.z1) * dz) / length)) : 0;
  return [wall.x1 + dx * t, wall.z1 + dz * t];
}

function distanceSquaredTo(wall: SegmentCollider, x: number, z: number): number {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const length = dx * dx + dz * dz;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((x - wall.x1) * dx + (z - wall.z1) * dz) / length)) : 0;
  return (x - wall.x1 - dx * t) ** 2 + (z - wall.z1 - dz * t) ** 2;
}

/** Where a sight line meets an upright wall, stopping `padding` metres short of it. */
function segmentWall(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  wall: SegmentCollider,
  padding: number,
): number {
  const rx = to[0] - from[0];
  const rz = to[2] - from[2];
  const sx = wall.x2 - wall.x1;
  const sz = wall.z2 - wall.z1;
  const det = rx * sz - rz * sx;
  if (Math.abs(det) < 1e-9) return 1;
  const qx = wall.x1 - from[0];
  const qz = wall.z1 - from[2];
  const t = (qx * sz - qz * sx) / det;
  const u = (qx * rz - qz * rx) / det;
  const spare = padding / Math.max(1e-6, Math.hypot(sx, sz));
  const reach = padding * (Math.hypot(sx, sz) / Math.abs(det));
  if (t < 0 || t - reach > 1 || u < -spare || u > 1 + spare) return 1;
  const y = from[1] + (to[1] - from[1]) * Math.min(1, t);
  if (y < wall.minY || y > wall.maxY) return 1;
  return Math.max(0, t - reach);
}

function segmentBox(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  box: BoxCollider,
  padding: number,
): number {
  let enter = 0;
  let exit = 1;
  const min = [box.minX - padding, box.minY - padding, box.minZ - padding];
  const max = [box.maxX + padding, box.maxY + padding, box.maxZ + padding];
  for (let axis = 0; axis < 3; axis += 1) {
    const origin = from[axis];
    const direction = to[axis] - origin;
    if (Math.abs(direction) < 1e-9) {
      if (origin < min[axis] || origin > max[axis]) return 1;
      continue;
    }
    const a = (min[axis] - origin) / direction;
    const b = (max[axis] - origin) / direction;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return 1;
  }
  return enter;
}

export function boxAt(
  x: number,
  z: number,
  width: number,
  depth: number,
  minY: number,
  maxY: number,
  id?: string,
): BoxCollider {
  return {
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
    minY,
    maxY,
    ...(id === undefined ? {} : { id }),
  };
}
