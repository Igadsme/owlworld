import { describe, expect, it } from 'vitest';
import { getInterior } from '../../../shared/world/interiors';
import type { Interior, Room } from '../../../shared/world/interiors/types';
import { finishOf } from '../../../src/game/world/finishes';
import { mapLight } from '../../../src/game/world/roomlight';
import { scatter } from '../../../src/game/world/things';
import { CLASSROOMS, LIBRARY } from '../../support/places';

const room = (index: number, minX: number, maxX: number): Room => {
  const rect = { minX, maxX, minZ: 0, maxZ: 6 };
  return {
    index,
    kind: 'classroom',
    name: '',
    floor: 0,
    open: false,
    locked: false,
    through: false,
    finish: 'tile',
    patches: [rect],
    rect,
    front: 0,
    center: [(minX + maxX) / 2, 3],
  };
};
/** Two rooms side by side with a wall between them. */
const pair = {
  building: 'test/two-rooms',
  bounds: { minX: 0, maxX: 12, minZ: 0, maxZ: 6 },
  ring: [
    [0, 0],
    [12, 0],
    [12, 6],
    [0, 6],
  ],
  rooms: [room(0, 0, 6), room(1, 6, 12)],
  walls: [{ x1: 6, z1: 0, x2: 6, z2: 6, floor: 0 }],
  doors: [],
} as unknown as Interior;

describe('the light in a building', () => {
  const light = mapLight(
    pair,
    0,
    [
      { x: 3, z: 3, height: 3, power: 1 },
      { x: 9, z: 3, height: 3, power: 1 },
    ],
    [{ x: 0, z: 3, nx: 1, nz: 0, area: 4 }],
    () => 3.2,
  );
  const at = (x: number, z: number): number[] => {
    const c = Math.floor((x - light.minX) / 0.5);
    const r = Math.floor((z - light.minZ) / 0.5);
    return [...light.data.subarray((r * light.columns + c) * 4, (r * light.columns + c) * 4 + 4)];
  };
  it('is brightest under a lamp and fades towards the walls', () => {
    expect(at(3, 3)[0]).toBeGreaterThan(at(0.4, 0.4)[0]);
    expect(at(3, 3)[2]).toBeGreaterThan(at(3, 0.3)[2]);
    expect(at(3, 0.3)[2]).toBeGreaterThan(at(0.3, 0.3)[2]);
  });
  it('comes in through a window and stops at a wall', () => {
    expect(at(1.2, 3)[1]).toBeGreaterThan(at(4.5, 3)[1]);
    expect(at(4.5, 3)[1]).toBeGreaterThan(0);
    expect(at(7, 3)[1]).toBe(0);
  });
  it('knows the ceiling, and lends its edge to what lies outside', () => {
    expect((at(3, 3)[3] / 255) * 8).toBeCloseTo(3.2, 1);
    expect(at(-0.3, 3)[0]).toBeGreaterThan(0);
  });
});

describe('walls', () => {
  it('cover every height once, and paint the wall that people face', () => {
    const interior = getInterior(CLASSROOMS);
    for (const each of interior.rooms.slice(0, 40)) {
      const sides = [
        [0, -1],
        [-1, 0],
        [0, 1],
        [1, 0],
      ].map(([nx, nz]) => finishOf(interior, each, nx, nz));
      for (const bands of sides) {
        expect(bands[0].low).toBe(0);
        bands.slice(1).forEach((band, i) => expect(band.low).toBe(bands[i].high));
        expect(bands.at(-1)!.high).toBeGreaterThan(10);
      }
      if (each.kind === 'classroom') expect(new Set(sides).size).toBe(2);
    }
  });
});

describe('things on tables', () => {
  it('lie on tables, the same ones each time', () => {
    const interior = getInterior(LIBRARY);
    const found = scatter(interior, 0);
    const places = [...found.values()].flat().map(({ matrix }) => matrix.elements.slice(12, 15));
    expect(places.length).toBeGreaterThan(5);
    for (const [, y] of places) {
      expect(y).toBeGreaterThan(0.35);
      expect(y).toBeLessThan(0.8);
    }
    const again = [...scatter(interior, 0).values()].flat();
    expect(again.map(({ matrix }) => matrix.elements.slice(12, 15))).toEqual(places);
  });
});
