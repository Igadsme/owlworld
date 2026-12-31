import * as THREE from 'three';
import { getCampus, onPath, onRoad } from '../../../shared/world/campus';
import type { CampusId, Point } from '../../../shared/world/types';
import { batch } from '../render/batch';
import { shift } from './ground';

const RISE = 0.13;
const WIDE = 0.17;
const STEP = 2;
const SQUARE = 96;

/**
 * Where a kerb stands: along roads and car parks, but not where another road joins or where people
 * walk across. Each piece runs with the asphalt on its left.
 */
export function kerbPieces(id: CampusId): [Point, Point][] {
  const campus = getCampus(id);
  const pieces: [Point, Point][] = [];
  const along = (points: readonly Point[], side: 1 | -1): void => {
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (run < 0.05) continue;
      const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
      const count = Math.max(1, Math.round(run / STEP));
      for (let k = 0; k < count; k += 1) {
        const at = (t: number): Point => [a[0] + ux * run * t, a[1] + uz * run * t];
        const [from, middle, to] = [at(k / count), at((k + 0.5) / count), at((k + 1) / count)];
        const beyond: Point = [middle[0] - uz * 0.45 * side, middle[1] + ux * 0.45 * side];
        if (onRoad(id, ...beyond) || onPath(id, ...beyond, 0.5)) continue;
        pieces.push(side > 0 ? [from, to] : [to, from]);
      }
    }
  };
  for (const { points, width, kind } of campus.roads) {
    if (kind === 'track') continue;
    along(shift(points, width / 2), 1);
    along(shift(points, -width / 2), -1);
  }
  for (const { ring } of campus.lots) {
    const area = ring.reduce((sum, [x, z], i) => {
      const [nx, nz] = ring[(i + 1) % ring.length];
      return sum + x * nz - nx * z;
    }, 0);
    along([...ring, ring[0]], area > 0 ? -1 : 1);
  }
  return pieces;
}

/** Poured kerbs that stand proud of the road, cut into squares so that only those in view are drawn. */
export function createKerbs(id: CampusId, material: THREE.Material): THREE.BatchedMesh {
  const { height } = getCampus(id);
  const squares = new Map<string, { position: number[]; normal: number[] }>();
  for (const [a, b] of kerbPieces(id)) {
    const key = `${Math.floor(a[0] / SQUARE)} ${Math.floor(a[1] / SQUARE)}`;
    const square = squares.get(key) ?? { position: [], normal: [] };
    squares.set(key, square);
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = [-(b[1] - a[1]) / run, (b[0] - a[0]) / run];
    const at = ([x, z]: Point, out: number, up: number): [number, number, number] => [
      x + nx * out,
      height(x, z) + up,
      z + nz * out,
    ];
    const quad = (
      out0: number,
      up0: number,
      out1: number,
      up1: number,
      normal: [number, number, number],
    ): void => {
      const [p, q, r, s] = [at(a, out0, up0), at(b, out0, up0), at(b, out1, up1), at(a, out1, up1)];
      // Corners in the order that makes the drawn side face the way the normal points.
      const [ex, ey, ez] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const [fx, fy, fz] = [s[0] - p[0], s[1] - p[1], s[2] - p[2]];
      const facing =
        (ey * fz - ez * fy) * normal[0] +
        (ez * fx - ex * fz) * normal[1] +
        (ex * fy - ey * fx) * normal[2];
      for (const point of facing > 0 ? [p, q, r, p, r, s] : [r, q, p, s, r, p]) {
        square.position.push(...point);
        square.normal.push(...normal);
      }
    };
    // The face towards the road leans back a little, and the back dips into the lawn.
    quad(0, -0.06, 0.03, RISE, [-nx * 0.97, 0.24, -nz * 0.97]);
    quad(0.03, RISE, WIDE, RISE, [0, 1, 0]);
    quad(WIDE, RISE, WIDE + 0.02, -0.06, [nx, 0, nz]);
  }
  const tint = new THREE.Color('#b3aea3').toArray();
  const geometries = [...squares.values()].map(({ position, normal }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(
        position.map((_, i) => tint[i % 3]),
        3,
      ),
    );
    geometry.setIndex(Array.from({ length: position.length / 3 }, (_, i) => i));
    return geometry;
  });
  const mesh = batch(geometries, material);
  mesh.receiveShadow = true;
  mesh.name = 'kerbs';
  return mesh;
}
