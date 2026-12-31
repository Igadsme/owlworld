import * as THREE from 'three';
import { createRng, hashString } from '../../../shared/core/math';
import type { FurnitureKind } from '../../../shared/world/furniture';
import type { Interior, RoomKind } from '../../../shared/world/interiors/types';
import { GeoBuilder } from '../render/geo';

export type Thing = 'laptop' | 'notebook' | 'cup' | 'bottle' | 'stack' | 'tray';

interface Top {
  height: number;
  /** Places to sit at, each with the way the person there looks. */
  places: readonly { x: number; z: number; turn: number }[];
}

const row = (count: number, step: number, z: number): Top['places'] =>
  Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step).flatMap((x) => [
    { x, z, turn: 0 },
    { x, z: -z, turn: Math.PI },
  ]);
const TOPS: Partial<Record<FurnitureKind, Top>> = {
  'student-desk': { height: 0.765, places: [{ x: 0, z: 0.05, turn: 0 }] },
  'round-table': {
    height: 0.765,
    places: [0, 1, 2, 3].map((i) => {
      const turn = (i * Math.PI) / 2 + Math.PI / 4;
      return { x: Math.sin(turn) * 0.36, z: Math.cos(turn) * 0.36, turn };
    }),
  },
  'long-table': { height: 0.765, places: row(3, 1, 0.24) },
  'study-table': { height: 0.765, places: row(3, 1, 0.24) },
  'conference-table': { height: 0.755, places: row(3, 1.1, 0.4) },
  'coffee-table': { height: 0.41, places: [{ x: 0.2, z: 0.08, turn: 0.4 }] },
};
const EATING: ReadonlySet<RoomKind> = new Set(['dining', 'cafe', 'servery']);
const COLOURS = ['#2f4a63', '#8c3f38', '#4e6b52', '#c79a3c', '#3a3d42', '#d9d5cb', '#6c5a7c'];

/** Things left on tables: the same ones every time, in about a third of the places. */
export function scatter(
  interior: Interior,
  floor: number,
): Map<Thing, { matrix: THREE.Matrix4; color: THREE.Color }[]> {
  const found = new Map<Thing, { matrix: THREE.Matrix4; color: THREE.Color }[]>();
  const local = new THREE.Matrix4();
  for (const piece of interior.furniture) {
    const top = TOPS[piece.kind];
    if (piece.floor !== floor || !top) continue;
    const rng = createRng(hashString(`${interior.building}:${floor}:${piece.x}:${piece.z}`));
    const room = interior.rooms.find(
      ({ rect, floor: on }) =>
        on === floor &&
        piece.x > rect.minX &&
        piece.x < rect.maxX &&
        piece.z > rect.minZ &&
        piece.z < rect.maxZ,
    );
    const eating = room !== undefined && EATING.has(room.kind);
    const base = new THREE.Matrix4()
      .makeRotationY((piece.turn * Math.PI) / 2)
      .setPosition(piece.x, piece.y + top.height, piece.z);
    const put = (thing: Thing, x: number, z: number, turn: number): void => {
      const list = found.get(thing) ?? [];
      list.push({
        matrix: base.clone().multiply(local.makeRotationY(turn).setPosition(x, 0, z)),
        color: new THREE.Color(COLOURS[Math.floor(rng() * COLOURS.length)]),
      });
      found.set(thing, list);
    };
    for (const { x, z, turn } of top.places) {
      const pick = rng();
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      /** To the right of the person, and towards them. */
      const beside = (right: number, near: number): [number, number] => [
        x + cos * right + sin * near,
        z - sin * right + cos * near,
      ];
      const skew = turn + (rng() - 0.5) * 0.4;
      if (pick > 0.36) continue;
      if (eating) {
        if (pick < 0.16) put('tray', x, z, skew);
        else put(pick < 0.28 ? 'cup' : 'bottle', x, z, skew);
        continue;
      }
      if (pick < 0.11) put('laptop', x, z, skew);
      else if (pick < 0.24) put('notebook', x, z, skew);
      else if (pick < 0.3) put('stack', x, z, skew);
      if (rng() < 0.4) put(rng() < 0.6 ? 'cup' : 'bottle', ...beside(0.25, 0.02), skew);
    }
  }
  return found;
}

/** Each thing is white where its own colour goes. It faces the person, who sits towards +Z. */
export function drawThing(thing: Thing): {
  main: THREE.BufferGeometry;
  bright: THREE.BufferGeometry | null;
} {
  const g = new GeoBuilder();
  const bright = new GeoBuilder();
  const own = '#ffffff';
  switch (thing) {
    case 'laptop':
      g.soft(0.32, 0.014, 0.22, '#c9ccce', { y: 0 }, 0.006)
        .box(0.27, 0.002, 0.1, '#23272b', { y: 0.0145, z: -0.035 })
        .box(0.1, 0.002, 0.06, '#b4b8ba', { y: 0.0145, z: 0.065 })
        .soft(0.32, 0.21, 0.008, '#c9ccce', { y: 0.012, z: -0.112, rx: -0.3 }, 0.004);
      bright.box(0.295, 0.18, 0.002, '#8fb4cc', { y: 0.022, z: -0.1105, rx: -0.3 });
      break;
    case 'notebook':
      g.box(0.19, 0.012, 0.25, own, { x: -0.1 })
        .box(0.18, 0.004, 0.24, '#f3f0e6', { x: 0.1, y: 0.006 })
        .box(0.18, 0.004, 0.24, '#f3f0e6', { x: -0.095, y: 0.012 })
        .cylinder(
          0.004,
          0.004,
          0.14,
          '#23262a',
          { x: 0.12, y: 0.015, z: 0.05, rx: Math.PI / 2, rz: 0.5 },
          6,
        );
      break;
    case 'cup':
      g.cylinder(0.04, 0.03, 0.1, '#f1eee6', {}, 18)
        .cylinder(0.0375, 0.0335, 0.045, own, { y: 0.03 }, 18)
        .cylinder(0.043, 0.043, 0.012, '#2b2e31', { y: 0.1 }, 18)
        .cylinder(0.034, 0.038, 0.008, '#2b2e31', { y: 0.112 }, 18);
      break;
    case 'bottle':
      g.cylinder(0.035, 0.035, 0.17, own, {}, 16)
        .cylinder(0.018, 0.035, 0.035, own, { y: 0.17 }, 16)
        .cylinder(0.02, 0.02, 0.028, '#d7dadb', { y: 0.205 }, 12);
      break;
    case 'stack':
      g.box(0.17, 0.03, 0.24, own, {})
        .box(0.164, 0.022, 0.236, '#efeadd', { x: 0.005, y: 0.004 })
        .box(0.16, 0.036, 0.225, '#4a5b66', { y: 0.03, ry: 0.2 })
        .box(0.15, 0.024, 0.21, '#b08b52', { y: 0.066, ry: -0.12 });
      break;
    case 'tray':
      g.soft(0.42, 0.018, 0.31, '#6d5444', {}, 0.008)
        .cylinder(0.115, 0.08, 0.016, '#f4f3ee', { x: -0.06, y: 0.018 }, 26)
        .cylinder(0.055, 0.075, 0.03, '#c48a4a', { x: -0.08, y: 0.034, z: 0.01 }, 14)
        .cylinder(0.04, 0.05, 0.02, '#6f8f3e', { x: -0.01, y: 0.034, z: -0.03 }, 10)
        .cylinder(0.032, 0.026, 0.1, own, { x: 0.14, y: 0.018, z: -0.06 }, 16)
        .box(0.012, 0.004, 0.17, '#c4c8ca', { x: 0.1, y: 0.02, z: 0.04 });
      break;
  }
  return { main: g.build(), bright: bright.empty ? null : bright.build() };
}
