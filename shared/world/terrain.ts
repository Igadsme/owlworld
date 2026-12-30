import { clamp } from '../core/math';

export interface HeightGrid {
  cell: number;
  minX: number;
  minZ: number;
  columns: number;
  rows: number;
  heights: Float32Array;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Centimetre heights as zigzag variable-length differences in base 64: about 1.3 bytes a sample. */
export function encodeHeights(values: readonly number[], columns: number): string {
  let text = '';
  values.forEach((value, i) => {
    const before = i % columns > 0 ? values[i - 1] : i >= columns ? values[i - columns] : 0;
    const delta = value - before;
    let rest = delta < 0 ? -delta * 2 - 1 : delta * 2;
    // Five bits a character; the sixth says that more follow.
    do {
      const low = rest & 31;
      rest = Math.floor(rest / 32);
      text += ALPHABET[rest > 0 ? low | 32 : low];
    } while (rest > 0);
  });
  return text;
}

export function decodeHeights(text: string, columns: number, rows: number): Float32Array {
  const heights = new Float32Array(columns * rows);
  const centimetres = new Int32Array(columns * rows);
  let at = 0;
  for (let i = 0; i < centimetres.length; i += 1) {
    let value = 0;
    let scale = 1;
    for (;;) {
      const digit = ALPHABET.indexOf(text[at]);
      if (digit < 0) throw new Error('Terrain data is damaged');
      at += 1;
      value += (digit & 31) * scale;
      scale *= 32;
      if (digit < 32) break;
    }
    const delta = value % 2 ? -(value + 1) / 2 : value / 2;
    const before =
      i % columns > 0 ? centimetres[i - 1] : i >= columns ? centimetres[i - columns] : 0;
    centimetres[i] = before + delta;
    heights[i] = centimetres[i] / 100;
  }
  if (at !== text.length) throw new Error('Terrain data is damaged');
  return heights;
}

/** Height on the drawn surface: each cell is split into two triangles, exactly as it is rendered. */
export function sampleHeights(grid: HeightGrid, x: number, z: number): number {
  const u = clamp((x - grid.minX) / grid.cell, 0, grid.columns - 1.0001);
  const v = clamp((z - grid.minZ) / grid.cell, 0, grid.rows - 1.0001);
  const column = Math.floor(u);
  const row = Math.floor(v);
  const s = u - column;
  const t = v - row;
  const i = row * grid.columns + column;
  const { heights, columns } = grid;
  const a = heights[i];
  const b = heights[i + 1];
  const c = heights[i + columns];
  const d = heights[i + columns + 1];
  return s + t <= 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t);
}
