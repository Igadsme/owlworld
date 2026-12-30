/** Plane geometry for the campus build. Rings are open: the last point is not repeated. */
export type P = [number, number];

export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const dist = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mix = (a: P, b: P, t: number): P => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

export function area(ring: P[]): number {
  let total = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    total += ax * bz - bx * az;
  }
  return total / 2;
}

export function centroid(ring: P[]): P {
  const a = area(ring);
  if (Math.abs(a) < 1e-6) return ring[0];
  let x = 0;
  let z = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const cross = ax * bz - bx * az;
    x += (ax + bx) * cross;
    z += (az + bz) * cross;
  }
  return [x / (6 * a), z / (6 * a)];
}

export function inside(ring: P[], [x, z]: P): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

export function closest(p: P, a: P, b: P): { point: P; t: number; distance: number } {
  const [dx, dz] = sub(b, a);
  const length = dx * dx + dz * dz;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length)) : 0;
  const point = mix(a, b, t);
  return { point, t, distance: dist(p, point) };
}

/** Crossing parameters of two segments, or null when they do not properly cross. */
export function cross(a: P, b: P, c: P, d: P): [number, number] | null {
  const [rx, rz] = sub(b, a);
  const [sx, sz] = sub(d, c);
  const det = rx * sz - rz * sx;
  if (Math.abs(det) < 1e-9) return null;
  const [qx, qz] = sub(c, a);
  const t = (qx * sz - qz * sx) / det;
  const u = (qx * rz - qz * rx) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

/** Drops repeated points and points that sit on a straight wall. */
export function clean(ring: P[], tolerance: number): P[] {
  let points = ring.filter((p, i) => dist(p, ring[(i + ring.length - 1) % ring.length]) > 0.15);
  for (let changed = true; changed && points.length > 4;) {
    changed = false;
    for (let i = 0; i < points.length; i += 1) {
      const before = points[(i + points.length - 1) % points.length];
      const after = points[(i + 1) % points.length];
      if (closest(points[i], before, after).distance > tolerance) continue;
      points = points.filter((_, j) => j !== i);
      changed = true;
      break;
    }
  }
  return points;
}

/** Straightens nothing, only thins a line where it is straight anyway. Ends are kept. */
export function thin(line: P[], tolerance: number): P[] {
  if (line.length < 3) return line;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < line.length - 1; i += 1) {
    const { distance } = closest(line[i], line[0], line[line.length - 1]);
    if (distance > worst) [worst, at] = [distance, i];
  }
  if (worst <= tolerance) return [line[0], line[line.length - 1]];
  return [
    ...thin(line.slice(0, at + 1), tolerance).slice(0, -1),
    ...thin(line.slice(at), tolerance),
  ];
}

export function* walk(line: P[], step: number, start = 0): Generator<{ p: P; dir: P }> {
  let next = start;
  let done = 0;
  for (let i = 1; i < line.length; i += 1) {
    const length = dist(line[i - 1], line[i]);
    if (length < 1e-6) continue;
    const [dx, dz] = sub(line[i], line[i - 1]);
    while (next <= done + length) {
      yield {
        p: mix(line[i - 1], line[i], (next - done) / length),
        dir: [dx / length, dz / length],
      };
      next += step;
    }
    done += length;
  }
}

/** One-metre raster used to keep trees off paths and lamps out of walls. */
export class Mask {
  private readonly cells: Uint8Array;
  readonly columns: number;
  readonly rows: number;

  constructor(
    readonly minX: number,
    readonly minZ: number,
    maxX: number,
    maxZ: number,
  ) {
    this.columns = Math.ceil(maxX - minX);
    this.rows = Math.ceil(maxZ - minZ);
    this.cells = new Uint8Array(this.columns * this.rows);
  }

  private each(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    visit: (i: number, p: P) => void,
  ) {
    const c0 = Math.max(0, Math.floor(minX - this.minX));
    const c1 = Math.min(this.columns - 1, Math.floor(maxX - this.minX));
    const r0 = Math.max(0, Math.floor(minZ - this.minZ));
    const r1 = Math.min(this.rows - 1, Math.floor(maxZ - this.minZ));
    for (let r = r0; r <= r1; r += 1)
      for (let c = c0; c <= c1; c += 1)
        visit(r * this.columns + c, [this.minX + c + 0.5, this.minZ + r + 0.5]);
  }

  ring(ring: P[], bit: number): void {
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    this.each(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), (i, p) => {
      if (inside(ring, p)) this.cells[i] |= bit;
    });
  }

  line(line: P[], width: number, bit: number): void {
    const half = width / 2 + 0.3;
    for (let k = 1; k < line.length; k += 1) {
      const [a, b] = [line[k - 1], line[k]];
      this.each(
        Math.min(a[0], b[0]) - half,
        Math.min(a[1], b[1]) - half,
        Math.max(a[0], b[0]) + half,
        Math.max(a[1], b[1]) + half,
        (i, p) => {
          if (closest(p, a, b).distance <= half) this.cells[i] |= bit;
        },
      );
    }
  }

  /** True when any of `bits` lies within `radius` metres. */
  near([x, z]: P, radius: number, bits: number): boolean {
    let hit = false;
    this.each(x - radius, z - radius, x + radius, z + radius, (i, p) => {
      if (this.cells[i] & bits && Math.hypot(p[0] - x, p[1] - z) <= radius + 0.5) hit = true;
    });
    return hit;
  }
}

/** Points already placed, for spacing checks. */
export class Spacing {
  private readonly cells = new Map<string, P[]>();
  constructor(private readonly size: number) {}
  add(p: P): void {
    const key = `${Math.floor(p[0] / this.size)},${Math.floor(p[1] / this.size)}`;
    this.cells.set(key, [...(this.cells.get(key) ?? []), p]);
  }
  near(p: P, radius: number): boolean {
    const span = Math.ceil(radius / this.size);
    const cx = Math.floor(p[0] / this.size);
    const cz = Math.floor(p[1] / this.size);
    for (let x = cx - span; x <= cx + span; x += 1)
      for (let z = cz - span; z <= cz + span; z += 1)
        if (this.cells.get(`${x},${z}`)?.some((q) => dist(p, q) < radius)) return true;
    return false;
  }
}
