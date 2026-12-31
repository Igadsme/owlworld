import * as THREE from 'three';
import type { Interior } from '../../../shared/world/interiors/types';
import { roomUniforms } from '../render/indoors';

export interface Lamp {
  x: number;
  z: number;
  /** Metres above the floor. */
  height: number;
  /** 1 for a panel in an ordinary ceiling. */
  power: number;
}

/** An opening to the outside: its middle, the way into the room, and its glass in square metres. */
export interface Daylight {
  x: number;
  z: number;
  nx: number;
  nz: number;
  area: number;
}

const CELL = 0.5;
const REACH = 7;
const CORNER = 1.3;

export interface LightMap {
  /** Four numbers for each cell, as in `roomUniforms.uRoomMap`. */
  data: Uint8Array;
  columns: number;
  rows: number;
  minX: number;
  minZ: number;
}

/**
 * Works out the light on one floor. Walls and shut doors divide it into parts, and light stays
 * within its part.
 */
export function mapLight(
  interior: Interior,
  floor: number,
  lamps: readonly Lamp[],
  windows: readonly Daylight[],
  ceiling: (x: number, z: number) => number,
): LightMap {
  const { bounds } = interior;
  const minX = bounds.minX - CELL * 2;
  const minZ = bounds.minZ - CELL * 2;
  const columns = Math.ceil((bounds.maxX - minX) / CELL) + 2;
  const rows = Math.ceil((bounds.maxZ - minZ) / CELL) + 2;
  const size = columns * rows;
  const xOf = (c: number): number => minX + (c + 0.5) * CELL;
  const zOf = (r: number): number => minZ + (r + 0.5) * CELL;
  const column = (x: number): number =>
    Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / CELL)));
  const row = (z: number): number => Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / CELL)));

  const top = new Float32Array(size);
  const part = new Int32Array(size).fill(-1);
  const open = new Float32Array(size).fill(1);
  for (const room of interior.rooms) {
    if (room.floor !== floor) continue;
    for (const patch of room.patches)
      for (let r = row(patch.minZ); r <= row(patch.maxZ); r += 1)
        for (let c = column(patch.minX); c <= column(patch.maxX); c += 1) {
          const [x, z] = [xOf(c), zOf(r)];
          if (x < patch.minX || x > patch.maxX || z < patch.minZ || z > patch.maxZ) continue;
          part[r * columns + c] = 0;
          top[r * columns + c] = ceiling(x, z);
        }
  }

  // A wall shuts the way between two cells, and darkens what lies along it.
  const shutRight = new Uint8Array(size);
  const shutDown = new Uint8Array(size);
  const shut = (x1: number, z1: number, x2: number, z2: number): void => {
    if (Math.abs(z2 - z1) < Math.abs(x2 - x1)) {
      const r = Math.floor((z1 - minZ) / CELL - 0.5);
      if (r < 0 || r >= rows) return;
      for (let c = column(Math.min(x1, x2)); c <= column(Math.max(x1, x2)); c += 1)
        shutDown[r * columns + c] = 1;
    } else {
      const c = Math.floor((x1 - minX) / CELL - 0.5);
      if (c < 0 || c >= columns) return;
      for (let r = row(Math.min(z1, z2)); r <= row(Math.max(z1, z2)); r += 1)
        shutRight[r * columns + c] = 1;
    }
  };
  const darken = (x1: number, z1: number, x2: number, z2: number): void => {
    const [dx, dz] = [x2 - x1, z2 - z1];
    const run = dx * dx + dz * dz || 1;
    for (let r = row(Math.min(z1, z2) - CORNER); r <= row(Math.max(z1, z2) + CORNER); r += 1)
      for (
        let c = column(Math.min(x1, x2) - CORNER);
        c <= column(Math.max(x1, x2) + CORNER);
        c += 1
      ) {
        const [px, pz] = [xOf(c) - x1, zOf(r) - z1];
        const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / run));
        const away = Math.hypot(px - dx * t, pz - dz * t) / CORNER;
        if (away >= 1) continue;
        // Two walls that meet darken their corner twice.
        const clear = 1 - (1 - away) ** 2 * 0.55;
        open[r * columns + c] *= clear;
      }
  };
  for (const { x1, z1, x2, z2, floor: level } of interior.walls)
    if (level === floor) {
      shut(x1, z1, x2, z2);
      darken(x1, z1, x2, z2);
    }
  for (const { x, z, axis, floor: level } of interior.doors)
    if (level === floor)
      if (axis === 'x') shut(x - 0.6, z, x + 0.6, z);
      else shut(x, z - 0.6, x, z + 0.6);
  interior.ring.forEach(([x, z], i) => {
    const [ex, ez] = interior.ring[(i + 1) % interior.ring.length];
    darken(x, z, ex, ez);
  });

  let parts = 0;
  const queue: number[] = [];
  for (let start = 0; start < size; start += 1) {
    if (part[start] !== 0) continue;
    parts += 1;
    part[start] = parts;
    queue.push(start);
    while (queue.length > 0) {
      const at = queue.pop()!;
      const c = at % columns;
      const visit = (next: number, blocked: number): void => {
        if (blocked || part[next] !== 0) return;
        part[next] = parts;
        queue.push(next);
      };
      if (c + 1 < columns) visit(at + 1, shutRight[at]);
      if (c > 0) visit(at - 1, shutRight[at - 1]);
      if (at + columns < size) visit(at + columns, shutDown[at]);
      if (at >= columns) visit(at - columns, shutDown[at - columns]);
    }
  }

  const lamp = new Float32Array(size);
  const day = new Float32Array(size);
  const partAt = (x: number, z: number): number => part[row(z) * columns + column(x)];
  const around = (
    x: number,
    z: number,
    reach: number,
    put: (at: number, dx: number, dz: number) => void,
  ): void => {
    const own = partAt(x, z);
    if (own <= 0) return;
    for (let r = row(z - reach); r <= row(z + reach); r += 1)
      for (let c = column(x - reach); c <= column(x + reach); c += 1) {
        const at = r * columns + c;
        if (part[at] === own) put(at, xOf(c) - x, zOf(r) - z);
      }
  };
  for (const { x, z, height, power } of lamps) {
    const h2 = height * height;
    around(x, z, REACH + height, (at, dx, dz) => {
      const d2 = dx * dx + dz * dz + h2;
      lamp[at] += (power * h2 * h2) / (d2 * d2);
    });
  }
  for (const { x, z, nx, nz, area } of windows)
    around(x + nx * 0.4, z + nz * 0.4, 9, (at, dx, dz) => {
      const [px, pz] = [dx + nx * 0.4, dz + nz * 0.4];
      const ahead = px * nx + pz * nz;
      if (ahead <= 0) return;
      const d2 = px * px + pz * pz + 0.7;
      day[at] += ((area * ahead * ahead) / (d2 * d2)) * 1.1;
    });
  // Each part is lit to the same middle brightness, whatever its lamps: people switch on enough.
  const sum = new Float32Array(parts + 1);
  const count = new Float32Array(parts + 1);
  part.forEach((p, at) => {
    if (p <= 0) return;
    sum[p] += lamp[at];
    count[p] += 1;
  });

  const data = new Uint8Array(size * 4);
  part.forEach((p, at) => {
    if (p <= 0) return;
    const mean = sum[p] / count[p];
    const even = mean > 0 ? lamp[at] / mean : 0.8;
    // Light thrown about by walls and floor fills the gaps between the lamps.
    const level = 0.34 + 0.66 * Math.min(1.3, even ** 0.75);
    data[at * 4] = Math.min(255, level * 127.5);
    data[at * 4 + 1] = Math.min(255, day[at] * 127.5);
    data[at * 4 + 2] = Math.max(0, open[at]) * 255;
    data[at * 4 + 3] = Math.min(255, (top[at] / 8) * 255);
  });
  // Cells outside take the light of a neighbour, so that nothing dark leaks in at the walls.
  for (let pass = 0; pass < 2; pass += 1) {
    const before = part.slice();
    for (let at = 0; at < size; at += 1) {
      if (before[at] > 0) continue;
      const c = at % columns;
      const from = [
        c > 0 ? at - 1 : -1,
        c + 1 < columns ? at + 1 : -1,
        at - columns,
        at + columns,
      ].find((next) => next >= 0 && next < size && before[next] > 0);
      if (from === undefined) continue;
      data.copyWithin(at * 4, from * 4, from * 4 + 4);
      part[at] = part[from];
    }
  }
  return { data, columns, rows, minX, minZ };
}

export function lightTexture({ data, columns, rows }: LightMap): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, columns, rows);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Makes a floor's map the one that indoor materials read. */
export function lightRooms(
  map: LightMap,
  texture: THREE.Texture,
  y: number,
  floorHeight: number,
): void {
  roomUniforms.uRoomMap.value = texture;
  roomUniforms.uRoomRect.value.set(
    map.minX,
    map.minZ,
    1 / (map.columns * CELL),
    1 / (map.rows * CELL),
  );
  roomUniforms.uRoom.value.set(y, floorHeight, 1);
}

export function leaveRooms(): void {
  roomUniforms.uRoom.value.z = 0;
  roomUniforms.uRoomMap.value = null;
}
