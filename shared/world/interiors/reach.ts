import type { Bounds } from '../../core/movement';
import { furnitureSpec, usingRadius } from '../furniture';
import { insideRing } from '../polygon';
import type { Layout } from './layout';
import type { Furniture } from './types';

const CELL = 0.4;
/** A little more than in the navigation grid. Much wider, and a doorway can fall between two cells. */
const RADIUS = 0.46;

/** Closes any room that furniture or an awkward corner has cut off, so no open door leads nowhere. */
export function sealUnreachable(layout: Layout, furniture: Furniture[]): Furniture[] {
  const { bounds, core, ring } = layout;
  const columns = Math.ceil((bounds.maxX - bounds.minX) / CELL);
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / CELL);
  const outside = new Uint8Array(columns * rows);
  const fill = (grid: Uint8Array, area: Bounds): void => {
    const c0 = Math.max(0, Math.ceil((area.minX - RADIUS - bounds.minX) / CELL - 0.5));
    const c1 = Math.min(columns - 1, Math.floor((area.maxX + RADIUS - bounds.minX) / CELL - 0.5));
    const r0 = Math.max(0, Math.ceil((area.minZ - RADIUS - bounds.minZ) / CELL - 0.5));
    const r1 = Math.min(rows - 1, Math.floor((area.maxZ + RADIUS - bounds.minZ) / CELL - 0.5));
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) grid[r * columns + c] = 1;
  };
  for (let index = 0; index < outside.length; index += 1) {
    const x = bounds.minX + ((index % columns) + 0.5) * CELL;
    const z = bounds.minZ + (Math.floor(index / columns) + 0.5) * CELL;
    if (!insideRing(ring, x, z)) outside[index] = 1;
  }
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / 0.2);
    for (let s = 0; s <= steps; s += 1) {
      const x = ax + ((bx - ax) * s) / steps;
      const z = az + ((bz - az) * s) / steps;
      fill(outside, { minX: x, maxX: x, minZ: z, maxZ: z });
    }
  });
  const sealed = new Set<number>();
  for (let floor = 0; floor < layout.floors; floor += 1) {
    const grid = outside.slice();
    for (const { x1, z1, x2, z2, floor: at } of layout.walls)
      if (at === floor)
        fill(grid, {
          minX: Math.min(x1, x2) - (x1 === x2 ? 0.1 : 0),
          maxX: Math.max(x1, x2) + (x1 === x2 ? 0.1 : 0),
          minZ: Math.min(z1, z2) - (z1 === z2 ? 0.1 : 0),
          maxZ: Math.max(z1, z2) + (z1 === z2 ? 0.1 : 0),
        });
    for (const { x, z, axis, locked, floor: at } of layout.doors)
      if (at === floor && locked)
        fill(grid, {
          minX: x - (axis === 'x' ? 0.7 : 0.1),
          maxX: x + (axis === 'x' ? 0.7 : 0.1),
          minZ: z - (axis === 'x' ? 0.1 : 0.7),
          maxZ: z + (axis === 'x' ? 0.1 : 0.7),
        });
    if (core) {
      fill(grid, core.stairs);
      if (core.lift) fill(grid, core.lift);
    }
    for (const piece of furniture) {
      const spec = furnitureSpec(piece.kind);
      if (piece.floor !== floor || !spec.solid || spec.height < 0.3) continue;
      const [w, d] = piece.turn % 2 === 0 ? [spec.width, spec.depth] : [spec.depth, spec.width];
      fill(grid, {
        minX: piece.x - w / 2,
        maxX: piece.x + w / 2,
        minZ: piece.z - d / 2,
        maxZ: piece.z + d / 2,
      });
    }
    let [x, z] = layout.entry;
    if (floor > 0 && core) {
      const { stairs, axis } = core;
      x = axis === 'x' ? stairs.maxX + 0.7 : (stairs.minX + stairs.maxX) / 2;
      z = axis === 'x' ? (stairs.minZ + stairs.maxZ) / 2 : stairs.maxZ + 0.7;
    }
    const start =
      Math.floor((z - bounds.minZ) / CELL) * columns + Math.floor((x - bounds.minX) / CELL);
    const queue = [start];
    // 2 marks floor that can be walked to.
    grid[start] = 2;
    for (let i = 0; i < queue.length; i += 1)
      for (const next of [queue[i] + 1, queue[i] - 1, queue[i] + columns, queue[i] - columns])
        if (grid[next] === 0) {
          grid[next] = 2;
          queue.push(next);
        }
    // Something behind a row of machines is there to see, not to use.
    for (const piece of furniture)
      if (piece.floor === floor && piece.interact) {
        const reach = usingRadius(piece.kind) - CELL;
        const [px, pz] = [
          (piece.x - bounds.minX) / CELL - 0.5,
          (piece.z - bounds.minZ) / CELL - 0.5,
        ];
        const cells = reach / CELL;
        let near = false;
        for (
          let r = Math.max(0, Math.ceil(pz - cells));
          r <= Math.min(rows - 1, pz + cells);
          r += 1
        )
          for (
            let c = Math.max(0, Math.ceil(px - cells));
            c <= Math.min(columns - 1, px + cells);
            c += 1
          )
            near ||= grid[r * columns + c] === 2 && Math.hypot(c - px, r - pz) < cells;
        if (!near) delete piece.interact;
      }
    layout.rooms.forEach((room, index) => {
      if (room.floor !== floor || room.locked || room.open) return;
      const { rect } = room;
      for (let r = 0; r < rows; r += 1) {
        const cz = bounds.minZ + (r + 0.5) * CELL;
        if (cz < rect.minZ || cz > rect.maxZ) continue;
        for (let c = 0; c < columns; c += 1) {
          const cx = bounds.minX + (c + 0.5) * CELL;
          if (cx > rect.minX && cx < rect.maxX && grid[r * columns + c] === 2) return;
        }
      }
      sealed.add(index);
    });
  }
  if (sealed.size === 0) return furniture;
  for (const index of sealed) {
    const room = layout.rooms[index];
    room.locked = true;
    for (const door of layout.doors)
      if (door.floor === room.floor && door.room === room.index) door.locked = true;
  }
  return furniture.filter(
    (piece) =>
      ![...sealed].some((index) => {
        const { rect, floor } = layout.rooms[index];
        return (
          piece.floor === floor &&
          piece.x > rect.minX &&
          piece.x < rect.maxX &&
          piece.z > rect.minZ &&
          piece.z < rect.maxZ
        );
      }),
  );
}
