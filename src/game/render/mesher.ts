import * as THREE from 'three';

export type V3 = readonly [number, number, number];

/** Collects textured quads. Texture coordinates are in metres, vertex colours tint the surface. */
export class Mesher {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  get empty(): boolean {
    return this.index.length === 0;
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  /**
   * Corners go anticlockwise seen from the front. `uv` gives the texture position of the first
   * corner; u runs from the first corner to the second and v from the first to the fourth.
   */
  quad(
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    tint: THREE.Color,
    uv: readonly [number, number] = [0, 0],
    stretch: readonly [number, number] = [1, 1],
  ): void {
    const base = this.position.length / 3;
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    // The diagonal decides the direction even when one side has no length.
    const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = uy * wz - uz * wy + (wy * vz - wz * vy);
    let ny = uz * wx - ux * wz + (wz * vx - wx * vz);
    let nz = ux * wy - uy * wx + (wx * vy - wy * vx);
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const across = Math.hypot(ux, uy, uz) * stretch[0];
    const up = Math.hypot(vx, vy, vz) * stretch[1];
    this.position.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i += 1) {
      this.normal.push(nx, ny, nz);
      this.color.push(tint.r, tint.g, tint.b);
    }
    const [u, v] = uv;
    this.uv.push(u, v, u + across, v, u + across, v + up, u, v + up);
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A quad whose picture lies straight on it, also when its upper side is shorter than the lower. */
  slope(a: V3, b: V3, c: V3, d: V3, tint: THREE.Color, v = 0): void {
    this.quad(a, b, c, d, tint, [0, v]);
    const along = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const run = Math.hypot(...along) || 1;
    const place = (point: V3): [number, number] => {
      const off = [point[0] - a[0], point[1] - a[1], point[2] - a[2]];
      const u = (off[0] * along[0] + off[1] * along[1] + off[2] * along[2]) / run;
      return [u, v + Math.sqrt(Math.max(0, Math.hypot(...off) ** 2 - u * u))];
    };
    this.uv.splice(-4, 4, ...place(c), ...place(d));
  }

  /** Triangles sharing one direction, such as a floor or roof cut from a polygon. */
  polygon(points: readonly V3[], triangles: readonly number[], up: V3, tint: THREE.Color): void {
    const base = this.position.length / 3;
    for (const [x, y, z] of points) {
      this.position.push(x, y, z);
      this.normal.push(...up);
      this.color.push(tint.r, tint.g, tint.b);
      this.uv.push(x, z);
    }
    for (const i of triangles) this.index.push(base + i);
  }

  /** Upright box around a point, turned about Y. The point is the centre of its base. */
  box(
    [x, y, z]: V3,
    [w, h, d]: V3,
    turn: number,
    tint: THREE.Color,
    faces: { bottom?: boolean } = {},
  ): void {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (a: number, b: number, c: number): V3 => [
      x + (a * w * cos) / 2 + (c * d * sin) / 2,
      y + b * h,
      z - (a * w * sin) / 2 + (c * d * cos) / 2,
    ];
    this.quad(at(-1, 0, 1), at(1, 0, 1), at(1, 1, 1), at(-1, 1, 1), tint);
    this.quad(at(1, 0, 1), at(1, 0, -1), at(1, 1, -1), at(1, 1, 1), tint);
    this.quad(at(1, 0, -1), at(-1, 0, -1), at(-1, 1, -1), at(1, 1, -1), tint);
    this.quad(at(-1, 0, -1), at(-1, 0, 1), at(-1, 1, 1), at(-1, 1, -1), tint);
    this.quad(at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1), tint);
    if (faces.bottom) this.quad(at(-1, 0, -1), at(1, 0, -1), at(1, 0, 1), at(-1, 0, 1), tint);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** One mesher per material, made when first drawn to. */
export class MesherSet<K extends string> {
  readonly parts = new Map<K, Mesher>();

  on(channel: K): Mesher {
    let mesher = this.parts.get(channel);
    if (!mesher) {
      mesher = new Mesher();
      this.parts.set(channel, mesher);
    }
    return mesher;
  }
}
