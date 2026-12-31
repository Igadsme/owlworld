import * as THREE from 'three';
import { hashString } from '../../../shared/core/math';
import type { Interior, Room, RoomKind } from '../../../shared/world/interiors/types';
import type { SurfaceName } from '../render/textures';

/** One band of a wall, from the floor up. */
export interface WallBand {
  surface: SurfaceName;
  tint: THREE.Color;
  low: number;
  high: number;
}
export type WallFinish = readonly WallBand[];

/** Each building picks one set, so that no two halls feel the same. All of it is invented. */
const SCHEMES = [
  { wall: '#ece9e2', accents: ['#5d7382', '#b08a4e'] },
  { wall: '#e6e9ea', accents: ['#4f6b66', '#a8623f'] },
  { wall: '#ebe6da', accents: ['#7a5b4a', '#5c6f58'] },
  { wall: '#e9eae4', accents: ['#6a7a5e', '#46607a'] },
  { wall: '#eeeae5', accents: ['#8c4f45', '#66727c'] },
  { wall: '#e4e7e6', accents: ['#c09a45', '#4b5a68'] },
] as const;

export const schemeOf = (interior: Interior): (typeof SCHEMES)[number] =>
  SCHEMES[hashString(interior.building) % SCHEMES.length];

const SEATS = ['#2b4468', '#33373b', '#2f5a4e', '#6d2e2c', '#2f6470', '#8a6a35'];
/** Colour of the chairs of a building. */
export const seatsOf = (interior: Interior): string =>
  SEATS[hashString(`seats:${interior.building}`) % SEATS.length];

const HIGH = 99;
const ACCENTED: ReadonlySet<RoomKind> = new Set([
  'classroom',
  'computer-lab',
  'office',
  'meeting',
  'study-room',
  'lounge',
  'reading',
  'reception',
  'games',
  'bookstore',
  'exercise',
  'bedroom',
  'sample-room',
  'kitchen',
  'gallery',
]);
const PANELLED: ReadonlySet<RoomKind> = new Set(['lecture', 'theatre', 'rehearsal']);
const MASONRY: ReadonlySet<RoomKind> = new Set(['dining', 'cafe', 'servery', 'studio', 'workshop']);
const TILED: ReadonlySet<RoomKind> = new Set(['restroom', 'lockers', 'laundry']);
const PADDED: ReadonlySet<RoomKind> = new Set(['court', 'arena', 'fitness', 'climbing']);

const WAYS: ReadonlySet<RoomKind> = new Set(['corridor', 'lobby', 'core']);

const known = new Map<string, WallFinish>();
const band = (surface: SurfaceName, tint: string, low = 0, high = HIGH): WallBand => ({
  surface,
  tint: new THREE.Color(tint),
  low,
  high,
});

/** Side of a room that a wall is on, in quarter turns from +Z, by the way its face looks. */
const sideOf = (nx: number, nz: number): number =>
  Math.abs(nz) >= Math.abs(nx) ? (nz < 0 ? 0 : 2) : nx < 0 ? 1 : 3;

/** What a wall is made of, seen from a room. The same wall gives the same object. */
export function finishOf(
  interior: Interior,
  room: Room | null,
  nx: number,
  nz: number,
): WallFinish {
  const scheme = schemeOf(interior);
  const kind = room?.kind ?? 'corridor';
  // People come in from the front and face the far wall.
  const far = room !== null && sideOf(nx, nz) === (room.front + 2) % 4;
  const accent = scheme.accents[(room?.index ?? 0) % 3 === 0 ? 1 : 0];
  const brick = interior.style === 'brick' || interior.style === 'brick-glass';
  const key = [scheme.wall, kind, far, accent, brick].join();
  let finish = known.get(key);
  if (!finish) {
    finish = make(kind, far, scheme.wall, accent, brick);
    known.set(key, finish);
  }
  return finish;
}

function make(
  kind: RoomKind,
  far: boolean,
  wall: string,
  accent: string,
  brick: boolean,
): WallFinish {
  if (TILED.has(kind)) return [band('terrazzo', '#dfe4e4', 0, 2.1), band('plaster', wall, 2.1)];
  if (PADDED.has(kind)) return [band('plaster', accent, 0, 2.2), band('plaster', wall, 2.2)];
  if (PANELLED.has(kind))
    return far
      ? [band('oak', '#d9c2a2')]
      : [band('oak', '#d9c2a2', 0, 1.1), band('plaster', wall, 1.1)];
  if (MASONRY.has(kind) && far)
    return [brick ? band('brick-tan', '#d8cdc0') : band('floor-concrete', '#cfcfca')];
  if (ACCENTED.has(kind) && far) return [band('plaster', accent)];
  // Below the rail, where bags and chairs rub along the wall, the paint is darker.
  if (WAYS.has(kind)) {
    const rail = `#${new THREE.Color(accent).lerp(new THREE.Color(wall), 0.45).getHexString()}`;
    return [
      band('plaster', rail, 0, 1.02),
      band('oak', '#d9c2a2', 1.02, 1.09),
      band('plaster', wall, 1.09),
    ];
  }
  return [band('plaster', wall)];
}
