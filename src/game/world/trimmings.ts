import * as THREE from 'three';
import type { Point } from '../../../shared/world/types';
import type { SurfaceName } from '../render/textures';
import type { V3 } from '../render/mesher';
import type { BuildingChannel, BuildingParts, Face } from './buildings';

/** What the parts below need from the building they hang on. */
export interface Pen {
  parts: BuildingParts;
  bar: (
    face: Face,
    channel: BuildingChannel,
    tint: THREE.Color,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    back: number,
    front: number,
  ) => void;
}

const METAL = new THREE.Color('#3a3f42');
const SLAB = new THREE.Color('#d8d4ca');

/** A slab with a railing in front of a glass door. */
export function balcony(pen: Pen, face: Face, middle: number, y: number, width: number): void {
  const [u0, u1] = [middle - width / 2, middle + width / 2];
  const deep = 1.35;
  pen.bar(face, 'concrete', SLAB, u0, u1, y - 0.2, y - 0.02, 0, deep);
  const [low, high] = [y + 0.1, y + 1.08];
  pen.bar(face, 'main', METAL, u0, u1, high - 0.05, high, deep - 0.08, deep - 0.02);
  pen.bar(face, 'main', METAL, u0, u1, low - 0.03, low, deep - 0.07, deep - 0.03);
  for (const u of [u0, u1 - 0.05]) {
    pen.bar(face, 'main', METAL, u, u + 0.05, high - 0.05, high, 0, deep - 0.03);
    pen.bar(face, 'main', METAL, u, u + 0.05, y, high, deep - 0.08, deep - 0.02);
  }
  const main = pen.parts.on('main');
  const posts = Math.round(width / 0.17);
  for (let i = 1; i < posts; i += 1) {
    const u = u0 + (width * i) / posts;
    const at = face.at;
    // Thin rods, seen from both sides.
    for (const [a, b] of [
      [u - 0.011, u + 0.011],
      [u + 0.011, u - 0.011],
    ])
      main.quad(
        at(a, low, deep - 0.05),
        at(b, low, deep - 0.05),
        at(b, high - 0.05, deep - 0.05),
        at(a, high - 0.05, deep - 0.05),
        METAL,
      );
  }
}

/** Rain pipe from the gutter to the ground, with its brackets. */
export function downpipe(
  pen: Pen,
  face: Face,
  u: number,
  low: number,
  high: number,
  tint: THREE.Color,
): void {
  pen.bar(face, 'main', tint, u - 0.05, u + 0.05, low, high, 0.03, 0.13);
  pen.bar(face, 'main', tint, u - 0.11, u + 0.11, high - 0.28, high, 0, 0.19);
  for (let y = low + 1; y < high - 0.6; y += 2.6)
    pen.bar(face, 'main', tint, u - 0.08, u + 0.08, y, y + 0.05, 0, 0.14);
}

/** Two fins and a beam that make an entrance tall enough to find from across a lawn. */
export function portal(
  pen: Pen,
  face: Face,
  [u0, u1]: readonly [number, number],
  low: number,
  high: number,
  surface: SurfaceName,
  tint: THREE.Color,
): void {
  const thick = 0.55;
  const deep = 0.6;
  for (const u of [u0 - thick, u1]) pen.bar(face, surface, tint, u, u + thick, low, high, 0, deep);
  pen.bar(face, surface, tint, u0 - thick, u1 + thick, high, high + 0.75, 0, deep + 0.02);
  pen.bar(face, 'precast', tint, u0 - thick, u1 + thick, high + 0.75, high + 0.87, 0, deep + 0.1);
}

/** A small roof on brackets over a front door, for residences. */
export function porch(
  pen: Pen,
  face: Face,
  middle: number,
  y: number,
  width: number,
  trim: THREE.Color,
  roof: THREE.Color,
): void {
  const { at } = face;
  const [u0, u1] = [middle - width / 2, middle + width / 2];
  const deep = 1.7;
  pen.bar(face, 'main', trim, u0, u1, y, y + 0.22, 0, deep);
  const peak = y + 0.22 + width * 0.2;
  const slope = pen.parts.on('shingle');
  const [e0, e1] = [u0 - 0.15, u1 + 0.15];
  const foot = y + 0.18;
  slope.quad(at(e0, foot, 0), at(e0, foot, deep + 0.15), at(middle, peak, deep + 0.15), at(middle, peak, 0), roof); // prettier-ignore
  slope.quad(at(e1, foot, deep + 0.15), at(e1, foot, 0), at(middle, peak, 0), at(middle, peak, deep + 0.15), roof); // prettier-ignore
  const gable = at(middle, peak - 0.05, deep);
  pen.parts.on('main').quad(at(u0, y + 0.2, deep), at(u1, y + 0.2, deep), gable, gable, trim);
  // Brackets that carry it back to the wall.
  for (const u of [u0 + 0.12, u1 - 0.24]) {
    pen.bar(face, 'main', trim, u, u + 0.12, y - 1.1, y, 0, 0.12);
    const main = pen.parts.on('main');
    for (const [a, b] of [
      [u, u],
      [u + 0.12, u + 0.12],
    ]) {
      const strut: V3[] = [
        at(a, y - 1.05, 0.1),
        at(b, y - 0.9, 0.1),
        at(b, y, 1.15),
        at(a, y, 1.0),
      ];
      main.quad(strut[0], strut[3], strut[2], strut[1], trim);
      main.quad(strut[0], strut[1], strut[2], strut[3], trim);
    }
  }
}

const PAINTS = ['#c9cccd', '#2b2e31', '#8d1f22', '#23406b', '#6f7678', '#e9e9e6', '#4a5a45'];
const GLASS = new THREE.Color('#1c2226');
const LAMP = new THREE.Color('#f1ede2');

/** The nose of a car that stands behind the parapet of a parking deck. Only its top is ever seen. */
export function deckCar(
  pen: Pen,
  [x, z]: Point,
  y: number,
  /** Direction its nose points, out of the building. */
  [nx, nz]: Point,
  pick: number,
): void {
  const main = pen.parts.on('main');
  const paint = new THREE.Color(PAINTS[Math.floor(pick * PAINTS.length) % PAINTS.length]);
  const turn = Math.atan2(nx, nz);
  const tall = 1.38 + ((pick * 17) % 1) * 0.35;
  const back = (d: number): Point => [x - nx * d, z - nz * d];
  const part = (d: number, low: number, size: V3, tint: THREE.Color): void => {
    const [px, pz] = back(d);
    main.box([px, y + low, pz], size, turn, tint);
  };
  part(2.2, 0.35, [1.78, 0.55, 4.3], paint);
  part(2.55, 0.9, [1.5, tall - 0.98, 2.1], GLASS);
  part(2.6, tall - 0.08, [1.4, 0.08, 1.7], paint);
  for (const side of [-0.62, 0.62]) {
    const [px, pz] = [x + nz * side, z - nx * side];
    main.box([px - nx * 0.06, y + 0.62, pz - nz * 0.06], [0.34, 0.16, 0.06], turn, LAMP);
  }
}
