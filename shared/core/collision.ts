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
  private readonly found: Cell = { boxes: [], circles: [], surfaces: [] };
  readonly openDoors = new Set<string>();

  constructor(
    readonly bounds: Bounds,
    readonly boxes: readonly BoxCollider[],
    readonly circles: readonly CircleCollider[] = [],
    readonly surfaces: readonly Surface[] = [],
  ) {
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
  }

  private insert(area: Bounds, add: (cell: Cell) => void): void {
    for (let cx = Math.floor(area.minX / CELL); cx <= Math.floor(area.maxX / CELL); cx += 1)
      for (let cz = Math.floor(area.minZ / CELL); cz <= Math.floor(area.maxZ / CELL); cz += 1) {
        const key = (cx + 512) * 1024 + (cz + 512);
        let cell = this.cells.get(key);
        if (!cell) {
          cell = { boxes: [], circles: [], surfaces: [] };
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
    const { boxes, circles, surfaces } = this.found;
    boxes.length = 0;
    circles.length = 0;
    surfaces.length = 0;
    for (let cx = minCx; cx <= maxCx; cx += 1)
      for (let cz = minCz; cz <= maxCz; cz += 1) {
        const cell = this.cells.get((cx + 512) * 1024 + (cz + 512));
        if (!cell) continue;
        for (const box of cell.boxes) if (!boxes.includes(box)) boxes.push(box);
        for (const circle of cell.circles) if (!circles.includes(circle)) circles.push(circle);
        for (const surface of cell.surfaces)
          if (!surfaces.includes(surface)) surfaces.push(surface);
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
    let ground = 0;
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
    return nearest;
  }
}

const EMPTY_CELL: Cell = { boxes: [], circles: [], surfaces: [] };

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
