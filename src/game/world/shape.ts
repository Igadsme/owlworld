import * as THREE from 'three';
import type { Point } from '../../../shared/world/types';

/** Positive when the ring turns from +X towards +Z. */
export function signedArea(ring: readonly Point[]): number {
  let total = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    total += ax * bz - bx * az;
  }
  return total / 2;
}

export interface OrientedBox {
  center: Point;
  /** Unit vector along the long side. */
  axis: Point;
  length: number;
  width: number;
  /** Rotation about Y that turns local X onto the long side. */
  turn: number;
  /** Share of the box that the ring covers: near 1 for a plain rectangle. */
  fill: number;
}

/** Tightest box around a ring that lines up with one of its edges. */
export function orientedBox(ring: readonly Point[]): OrientedBox {
  let best: OrientedBox | null = null;
  const area = Math.abs(signedArea(ring));
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const run = Math.hypot(bx - ax, bz - az);
    if (run < 0.5) continue;
    const ux = (bx - ax) / run;
    const uz = (bz - az) / run;
    let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const [du, dv] = [maxU - minU, maxV - minV];
    if (best && du * dv >= best.length * best.width - 1e-6) continue;
    const [cu, cv] = [(minU + maxU) / 2, (minV + maxV) / 2];
    const axis: Point = du >= dv ? [ux, uz] : [-uz, ux];
    best = {
      center: [cu * ux - cv * uz, cu * uz + cv * ux],
      axis,
      length: Math.max(du, dv),
      width: Math.min(du, dv),
      turn: Math.atan2(-axis[1], axis[0]),
      fill: area / Math.max(1e-6, du * dv),
    };
  }
  return best ?? { center: ring[0], axis: [1, 0], length: 1, width: 1, turn: 0, fill: 1 };
}

/** Triangles of a polygon, wound to face up. */
export function fillRing(ring: readonly Point[]): number[] {
  const points = ring.map(([x, z]) => new THREE.Vector2(x, z));
  return THREE.ShapeUtils.triangulateShape(points, []).flatMap(([a, b, c]) => {
    const cross =
      (ring[b][0] - ring[a][0]) * (ring[c][1] - ring[a][1]) -
      (ring[b][1] - ring[a][1]) * (ring[c][0] - ring[a][0]);
    return cross > 0 ? [a, c, b] : [a, b, c];
  });
}

/** Moves every edge of a ring by `distance`, outwards when positive. */
export function growRing(ring: readonly Point[], distance: number): Point[] {
  const sign = signedArea(ring) > 0 ? 1 : -1;
  const count = ring.length;
  const normal = (i: number): Point => {
    const [ax, az] = ring[i % count];
    const [bx, bz] = ring[(i + 1) % count];
    const run = Math.hypot(bx - ax, bz - az) || 1;
    return [((bz - az) / run) * sign, (-(bx - ax) / run) * sign];
  };
  return ring.map(([x, z], i): Point => {
    const a = normal((i + count - 1) % count);
    const b = normal(i);
    const dot = Math.max(-0.6, a[0] * b[0] + a[1] * b[1]);
    const k = distance / (1 + dot);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}
