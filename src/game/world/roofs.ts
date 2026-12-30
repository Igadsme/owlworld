import type { Point } from '../../../shared/world/types';
import { growRing, signedArea } from './shape';

export interface Slope {
  /** Left and right end at the eaves and at the top, seen from outside. */
  low: [Point, Point];
  high: [Point, Point];
  /** How far in from the eaves its lower and upper edges lie. */
  from: number;
  to: number;
}

export interface HipRoof {
  slopes: Slope[];
  /** What is left flat in the middle, if anything. */
  top: Point[];
  /** How far in the slopes reach. */
  run: number;
}

const cross = (a: Point, b: Point, c: Point): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** True while no two sides of the outline cross. */
export function isSimple(ring: readonly Point[]): boolean {
  const count = ring.length;
  for (let i = 0; i < count; i += 1)
    for (let j = i + 2; j < count; j += 1) {
      if (i === 0 && j === count - 1) continue;
      const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[(j + 1) % count]];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return false;
    }
  return true;
}

/** Without corners that lie on top of each other or on a straight side. */
function clean(ring: readonly Point[]): Point[] {
  let points = ring.filter((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.03;
  });
  for (;;) {
    const count = points.length;
    const at = points.findIndex((b, i) => {
      const a = points[(i + count - 1) % count];
      const c = points[(i + 1) % count];
      return Math.abs(cross(a, b, c)) < 0.02 * Math.hypot(c[0] - a[0], c[1] - a[1]) + 1e-6;
    });
    if (at < 0 || count < 4) return points;
    points = points.filter((_, i) => i !== at);
  }
}

/** When the first side of a ring that moves inwards has shrunk to nothing. */
function firstCollapse(ring: readonly Point[], limit: number): number {
  const moved = growRing(ring, -0.01);
  let first = limit;
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    const b = ring[j];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [p, q] = [moved[i], moved[j]];
    const left = ((q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1])) / length;
    const rate = (length - left) / 0.01;
    if (rate > 1e-4) first = Math.min(first, length / rate);
  });
  return first;
}

/**
 * Slopes that rise from every side of an outline at the same angle. Short sides run out on the way up,
 * so a jog in the wall ends in a small ridge instead of spoiling the roof. Where the outline would
 * fall into two parts, or at `limit`, the rest stays flat.
 */
export function hipRoof(outline: readonly Point[], limit: number): HipRoof {
  const slopes: Slope[] = [];
  const sign = signedArea(outline);
  let ring = clean(outline);
  let run = 0;
  for (let round = 0; round < 80 && ring.length >= 3 && run < limit - 0.01; round += 1) {
    const fits = (inner: readonly Point[]): boolean =>
      signedArea(inner) * sign > -0.05 && isSimple(inner);
    let step = firstCollapse(ring, limit - run);
    const whole = fits(growRing(ring, -step));
    if (!whole) {
      let [low, high] = [0, step];
      for (let i = 0; i < 14; i += 1) {
        const middle = (low + high) / 2;
        if (fits(growRing(ring, -middle))) low = middle;
        else high = middle;
      }
      step = low;
    }
    if (step < 0.005 && !whole) break;
    const inner = growRing(ring, -step);
    for (let i = 0; i < ring.length; i += 1) {
      const j = (i + 1) % ring.length;
      const [p, q] = sign > 0 ? [j, i] : [i, j];
      slopes.push({
        low: [ring[p], ring[q]],
        high: [inner[p], inner[q]],
        from: run,
        to: run + step,
      });
    }
    run += step;
    ring = clean(inner);
    if (!whole) break;
  }
  const rest = ring.length >= 3 && Math.abs(signedArea(ring)) > 0.2;
  return { slopes, top: rest ? ring : [], run };
}
