import * as THREE from 'three';
import { CLOTH_COLORS, type Appearance } from '../../../shared/core/appearance';
import { clamp, lerp } from '../../../shared/core/math';
import type { GeoBuilder } from '../render/geo';
import { BONE } from './rig';

/** What hats, bags and collars need to know about the person wearing them. Metres, feet at 0. */
export interface Figure {
  look: Appearance;
  joints: Float32Array;
  /** 1 for a person of standard height. */
  scale: number;
  eyeY: number;
  eyeZ: number;
  head: THREE.Vector3[];
  chest: THREE.Vector3[];
  hips: THREE.Vector3[];
  /** Every point of the bare body, x y z after each other. */
  skin: Float32Array;
  hairColor: [number, number, number];
  scalp: (x: number, y: number, z: number) => number;
}

export interface Run {
  /** Vertices up to this count use the tile. */
  until: number;
  tile: 'plain' | 'weave' | 'locs';
  rough: number;
}

type Tint = string | THREE.Color;
type Point = [number, number, number];

/** Outline distances around a centre, sampled from a cloud of points and smoothed. */
class Radar {
  private readonly table: Float32Array;

  constructor(
    points: readonly THREE.Vector3[],
    private readonly rows: number,
    private readonly columns: number,
    private readonly place: (p: THREE.Vector3) => [row: number, angle: number, distance: number],
  ) {
    const table = new Float32Array(rows * columns);
    for (const point of points) {
      const [row, angle, distance] = this.place(point);
      if (row < 0 || row > rows - 1) continue;
      const r = Math.round(row);
      const c = this.column(angle);
      for (const step of [Math.floor(c), Math.ceil(c)]) {
        const at = r * columns + (step % columns);
        table[at] = Math.max(table[at], distance);
      }
    }
    // Holes take the average of what is around them, a few times over.
    for (let pass = 0; pass < 12; pass += 1) {
      const next = table.slice();
      for (let r = 0; r < rows; r += 1)
        for (let c = 0; c < columns; c += 1) {
          const at = r * columns + c;
          let sum = 0;
          let n = 0;
          for (const [dr, dc] of [
            [0, 1],
            [0, -1],
            [1, 0],
            [-1, 0],
          ]) {
            const nr = r + dr;
            if (nr < 0 || nr >= rows) continue;
            const v = table[nr * columns + ((c + dc + columns) % columns)];
            if (v > 0) {
              sum += v;
              n += 1;
            }
          }
          if (n > 0 && table[at] === 0) next[at] = sum / n;
          else if (n > 0 && pass > 9) next[at] = Math.max(table[at], (table[at] + sum / n) / 2);
        }
      table.set(next);
    }
    this.table = table;
  }

  private column(angle: number): number {
    const turn = angle / (Math.PI * 2);
    return (turn - Math.floor(turn)) * this.columns;
  }

  at(row: number, angle: number): number {
    const r = clamp(row, 0, this.rows - 1);
    const c = this.column(angle);
    const r0 = Math.floor(r);
    const r1 = Math.min(this.rows - 1, r0 + 1);
    const c0 = Math.floor(c) % this.columns;
    const c1 = (c0 + 1) % this.columns;
    const row0 = lerp(
      this.table[r0 * this.columns + c0],
      this.table[r0 * this.columns + c1],
      c % 1,
    );
    const row1 = lerp(
      this.table[r1 * this.columns + c0],
      this.table[r1 * this.columns + c1],
      c % 1,
    );
    return lerp(row0, row1, r % 1);
  }
}

const SKULL_ROWS = 14;
const LOWEST = -0.6;

/** The outside of the head as distances from its middle. Angle 0 is the face. */
class Skull {
  readonly centre: THREE.Vector3;
  private readonly radar: Radar;

  constructor(figure: Figure) {
    this.centre = new THREE.Vector3(
      0,
      figure.eyeY + 0.035 * figure.scale,
      figure.joints[BONE.head * 3 + 2] + 0.012 * figure.scale,
    );
    const { centre } = this;
    this.radar = new Radar(figure.head, SKULL_ROWS, 28, (p) => {
      const x = p.x - centre.x;
      const y = p.y - centre.y;
      const z = p.z - centre.z;
      const d = Math.hypot(x, y, z);
      // Ears would leave dents in every hat.
      const ear = Math.abs(x) > 0.074 * figure.scale && y < 0;
      return [ear ? -1 : this.row(Math.asin(y / d)), Math.atan2(x, z), d];
    });
  }

  private row(rise: number): number {
    return ((rise - LOWEST) / (Math.PI / 2 - LOWEST)) * (SKULL_ROWS - 1);
  }

  point(angle: number, rise: number, gap: number): Point {
    const d = this.radar.at(this.row(rise), angle) + gap;
    return [
      this.centre.x + Math.sin(angle) * Math.cos(rise) * d,
      this.centre.y + Math.sin(rise) * d,
      this.centre.z + Math.cos(angle) * Math.cos(rise) * d,
    ];
  }

  distance(angle: number, rise: number): number {
    return this.radar.at(this.row(rise), angle);
  }
}

const TORSO_ROWS = 30;

/** The clothed trunk as distances from its axis at each height. Angle 0 is the front. */
class Trunk {
  readonly axis: number;
  readonly low: number;
  readonly high: number;
  private readonly radar: Radar;
  private readonly points: readonly THREE.Vector3[];

  constructor(figure: Figure) {
    const points = [...figure.chest, ...figure.hips];
    this.points = points;
    this.axis = figure.joints[BONE.chest * 3 + 2];
    this.high = figure.chest.reduce((most, p) => Math.max(most, p.y), 0);
    this.low = figure.joints[BONE.hips * 3 + 1] - 0.22 * figure.scale;
    this.radar = new Radar(points, TORSO_ROWS, 32, (p) => [
      ((p.y - this.low) / (this.high - this.low)) * (TORSO_ROWS - 1),
      Math.atan2(p.x, p.z - this.axis),
      Math.hypot(p.x, p.z - this.axis),
    ]);
  }

  distance(y: number, angle: number): number {
    return this.radar.at(((y - this.low) / (this.high - this.low)) * (TORSO_ROWS - 1), angle);
  }

  point(y: number, angle: number, gap: number): Point {
    const d = this.distance(y, angle) + gap;
    return [Math.sin(angle) * d, y, this.axis + Math.cos(angle) * d];
  }

  /** The outermost depth at a sideways position, on the front (1) or the back (-1). */
  depth(x: number, y: number, side: 1 | -1): number {
    // Weighted by nearness, so the answer moves smoothly from one vertex to the next.
    let best = -Infinity;
    for (let reach = 0.03; best === -Infinity && reach < 0.2; reach *= 1.6)
      for (const p of this.points) {
        const away = Math.hypot(p.x - x, p.y - y);
        if (away > reach) continue;
        best = Math.max(best, (p.z - this.axis) * side - away * 0.5);
      }
    return this.axis + (best === -Infinity ? 0.1 : best) * side;
  }
}

/** A grid of points as one smooth sheet. `closed` joins the last column to the first. */
function sheet(
  rows: readonly (readonly Point[])[],
  closed = false,
  tiles = 4,
  along = tiles,
): THREE.BufferGeometry {
  const height = rows.length;
  const width = rows[0].length;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  rows.forEach((row, r) =>
    row.forEach((p, c) => {
      position.push(...p);
      uv.push((c / width) * tiles * 2, (r / height) * along);
    }),
  );
  const columns = closed ? width : width - 1;
  for (let r = 0; r < height - 1; r += 1)
    for (let c = 0; c < columns; c += 1) {
      const a = r * width + c;
      const b = r * width + ((c + 1) % width);
      index.push(a, b, a + width, b, b + width, a + width);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A tube through points. `flat` squashes it into a strap along the given thickness. */
function tube(
  path: readonly Point[],
  radius: (t: number) => number,
  sides: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const steps = Math.max(2, (path.length - 1) * 2);
  const frames = curve.computeFrenetFrames(steps);
  const rows: Point[][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const at = curve.getPointAt(i / steps);
    const r = radius(i / steps);
    rows.push(
      Array.from({ length: sides }, (_, s): Point => {
        const a = (-s / sides) * Math.PI * 2;
        const n = frames.normals[i];
        const b = frames.binormals[i];
        return [
          at.x + (Math.cos(a) * n.x + Math.sin(a) * b.x) * r,
          at.y + (Math.cos(a) * n.y + Math.sin(a) * b.y) * r,
          at.z + (Math.cos(a) * n.z + Math.sin(a) * b.z) * r,
        ];
      }),
    );
  }
  return sheet(rows, true, 1);
}

/** A flat band that follows points on a surface, as wide as given, facing outward. */
function strap(
  path: readonly { at: Point; out: Point }[],
  width: number,
  thick: number,
): THREE.BufferGeometry {
  const rows = path.map(({ at, out }, i): Point[] => {
    const before = path[Math.max(0, i - 1)].at;
    const after = path[Math.min(path.length - 1, i + 1)].at;
    const along = new THREE.Vector3(...after).sub(new THREE.Vector3(...before)).normalize();
    const up = new THREE.Vector3(...out).normalize();
    const side = new THREE.Vector3().crossVectors(up, along).normalize();
    const corner = (s: number, h: number): Point => [
      at[0] + side.x * s * width + up.x * h,
      at[1] + side.y * s * width + up.y * h,
      at[2] + side.z * s * width + up.z * h,
    ];
    return [corner(-0.5, 0), corner(-0.42, thick), corner(0.42, thick), corner(0.5, 0)];
  });
  // Cloth is woven as finely along a strap as across it.
  const long = path.reduce(
    (sum, { at }, i) =>
      sum + (i ? new THREE.Vector3(...at).distanceTo(new THREE.Vector3(...path[i - 1].at)) : 0),
    0,
  );
  return sheet(rows, false, 0.5, Math.max(1, Math.round(long / width)));
}

const COVERS: readonly Appearance['head'][] = ['cap', 'beanie', 'bucket-hat', 'grad-cap'];

/**
 * Presses hair under a hat flat against the head, so none of it pokes through, and tapers a fade
 * into its shaved sides.
 */
export function hatLine(figure: Figure): (points: Float32Array, at: number) => void {
  const covered = COVERS.includes(figure.look.head);
  if (!covered && figure.look.hair !== 'fade') return () => undefined;
  const skull = new Skull(figure);
  const { centre } = skull;
  return (points, at) => {
    const x = points[at] - centre.x;
    const y = points[at + 1] - centre.y;
    const z = points[at + 2] - centre.z;
    const d = Math.hypot(x, y, z);
    const rise = Math.asin(y / d);
    const under = covered
      ? clamp((rise + 0.02) / 0.22, 0, 1)
      : clamp(1.6 - (points[at + 1] - figure.eyeY) / (0.075 * figure.scale), 0, 1);
    if (under === 0) return;
    const angle = Math.atan2(x, z);
    const most = skull.distance(angle, rise) + 0.004 * figure.scale;
    if (d <= most) return;
    const to = lerp(d, most, under) / d;
    points[at] = centre.x + x * to;
    points[at + 1] = centre.y + y * to;
    points[at + 2] = centre.z + z * to;
  };
}

const darker = (tint: string, k: number): THREE.Color => new THREE.Color(tint).multiplyScalar(k);

/** Adds everything a person wears that is modelled here rather than fitted from the library. */
export function dressUp(g: GeoBuilder, figure: Figure, level: number): Run[] {
  const runs: Run[] = [];
  const wear = new Dresser(g, figure, level, runs);
  wear.collar();
  wear.hair();
  wear.hat();
  wear.glasses();
  wear.back();
  wear.feet();
  wear.pockets();
  wear.wrist();
  return runs;
}

class Dresser {
  private readonly k: number;
  private readonly accent: string;
  private skullShape: Skull | null = null;
  private trunkShape: Trunk | null = null;

  constructor(
    private readonly g: GeoBuilder,
    private readonly f: Figure,
    private readonly level: number,
    private readonly runs: Run[],
  ) {
    this.k = f.scale;
    this.accent = CLOTH_COLORS[f.look.accentColor];
  }

  private get skull(): Skull {
    return (this.skullShape ??= new Skull(this.f));
  }

  private get trunk(): Trunk {
    return (this.trunkShape ??= new Trunk(this.f));
  }

  /** Marks everything added since the last call as made of one material. */
  private as(tile: Run['tile'], rough: number): void {
    this.runs.push({ until: this.g.vertices, tile, rough });
  }

  private joint(bone: keyof typeof BONE): Point {
    const at = BONE[bone] * 3;
    return [this.f.joints[at], this.f.joints[at + 1], this.f.joints[at + 2]];
  }

  private get segments(): number {
    return [28, 14, 8][this.level];
  }

  /** The upper part of a hat, from an edge that may rise and fall around the head, to the top. */
  private crown(
    edge: (angle: number) => number,
    gap: (angle: number, up: number) => number,
    tint: Tint,
  ): void {
    const across = this.segments;
    const rows = [9, 5, 3][this.level];
    const grid = Array.from({ length: rows + 1 }, (_, r) =>
      Array.from({ length: across }, (_, c) => {
        const angle = (c / across) * Math.PI * 2;
        const up = r / rows;
        return this.skull.point(
          angle,
          lerp(edge(angle), Math.PI / 2 - 0.001, up),
          gap(angle, up) * this.k,
        );
      }),
    );
    this.g.bind(BONE.head).add(sheet(grid, true), tint);
  }

  /** A band around the head between two heights. */
  private band(
    low: (a: number) => number,
    high: (a: number) => number,
    gap: number,
    tint: Tint,
  ): void {
    const across = this.segments;
    const ring = (at: (a: number) => number, out: number): Point[] =>
      Array.from({ length: across }, (_, c) => {
        const angle = (c / across) * Math.PI * 2;
        return this.skull.point(angle, at(angle), out * this.k);
      });
    const middle = (a: number): number => (low(a) + high(a)) / 2;
    this.g
      .bind(BONE.head)
      .add(
        sheet(
          [ring(low, 0), ring(low, gap), ring(middle, gap * 1.15), ring(high, gap), ring(high, 0)],
          true,
        ),
        tint,
      );
  }

  hat(): void {
    const { g, k, accent, level } = this;
    const { head } = this.f.look;
    const front = (a: number): number => Math.cos(a) * 0.5 + 0.5;
    switch (head) {
      case 'cap': {
        const edge = (a: number): number => lerp(0.02, 0.28, front(a));
        this.crown(edge, (_a, up) => 0.012 + 0.008 * Math.sin(up * Math.PI), accent);
        const brim = [0, 0.35, 0.7, 1].map((out) =>
          Array.from({ length: level ? 7 : 13 }, (_, i) => {
            const t = (i / (level ? 6 : 12)) * 2 - 1;
            const [x, y, z] = this.skull.point(t * 1.05, edge(0), 0.012 * k);
            const reach = out * 0.072 * Math.sqrt(Math.max(0, 1 - t * t * 0.9));
            return [
              x * (1 + out * 0.04),
              y - (0.012 * out + 0.02 * t * t) * k,
              z + reach * k,
            ] as Point;
          }),
        );
        g.bind(BONE.head)
          .add(sheet(brim), darker(accent, 0.8))
          .add(
            sheet(brim.map((row) => row.map(([x, y, z]): Point => [x, y - 0.003, z]).reverse())),
            darker(accent, 0.55),
          );
        this.as('weave', 0.9);
        break;
      }
      case 'beanie':
        this.crown(
          (a) => lerp(-0.12, 0.3, front(a)),
          (_a, up) => 0.012 + 0.024 * Math.sin(up * Math.PI * 0.5) ** 2,
          accent,
        );
        this.band(
          (a) => lerp(-0.16, 0.24, front(a)),
          (a) => lerp(0.2, 0.55, front(a)),
          0.02,
          darker(accent, 0.86),
        );
        this.as('weave', 1);
        break;
      case 'headband':
        this.band(
          (a) => lerp(-0.05, 0.42, front(a)),
          (a) => lerp(0.2, 0.62, front(a)),
          this.f.look.hair === 'none' || this.f.look.hair === 'buzz' ? 0.005 : 0.013,
          accent,
        );
        this.as('weave', 0.9);
        break;
      case 'bucket-hat': {
        const edge = (a: number): number => lerp(0.0, 0.26, front(a));
        this.crown(edge, (_a, up) => 0.014 + 0.012 * Math.sin(up * Math.PI), accent);
        const across = this.segments;
        const ring = (out: number, drop: number): Point[] =>
          Array.from({ length: across }, (_, c) => {
            const a = (c / across) * Math.PI * 2;
            const [x, y, z] = this.skull.point(a, edge(a), (0.014 + out) * k);
            return [x, y - drop * k, z];
          });
        g.bind(BONE.head).add(
          sheet([ring(0.044, 0.05), ring(0.022, 0.022), ring(0, 0)], true),
          darker(accent, 0.85),
        );
        g.add(
          sheet([ring(0, 0.002), ring(0.021, 0.024), ring(0.043, 0.052)], true),
          darker(accent, 0.6),
        );
        this.as('weave', 0.95);
        break;
      }
      case 'grad-cap': {
        const dark = '#1b1d24';
        const edge = (a: number): number => lerp(0.1, 0.42, front(a));
        this.crown(edge, () => 0.012, dark);
        const [, top] = this.skull.point(0, Math.PI / 2 - 0.01, 0.018 * k);
        const { z } = this.skull.centre;
        g.bind(BONE.head)
          .box(0.24 * k, 0.006, 0.24 * k, dark, { y: top, z, ry: Math.PI / 4, rx: 0.06 })
          .sphere(0.007, this.accent, { y: top + 0.006, z }, 6);
        this.as('weave', 0.8);
        g.add(
          tube(
            [
              [0, top + 0.006, z],
              [0.09 * k, top + 0.006, z + 0.03],
              [0.128 * k, top - 0.01, z + 0.05],
              [0.13 * k, top - 0.1, z + 0.05],
            ],
            (t) => (t > 0.8 ? 0.007 : 0.0025) * k,
            5,
          ),
          this.accent,
        );
        this.as('plain', 0.7);
        break;
      }
      case 'headphones': {
        const over = (a: number): Point => {
          const side = Math.sign(a) * (Math.PI / 2);
          const rise = Math.PI / 2 - Math.abs(a);
          return this.skull.point(side, rise, (this.hairGap + 0.008) * k);
        };
        const path = [-1.6, -1.2, -0.8, -0.4, -0.01, 0.4, 0.8, 1.2, 1.6].map(over);
        g.bind(BONE.head).add(
          tube(path, () => 0.0085 * k, level ? 5 : 8),
          '#22252e',
        );
        for (const side of [-1, 1]) {
          const [x] = this.skull.point((side * Math.PI) / 2, -0.12, 0.012 * k);
          g.cylinder(
            0.034 * k,
            0.034 * k,
            0.026 * k,
            '#22252e',
            { x, y: this.f.eyeY - 0.004, z: this.skull.centre.z - 0.012 * k, rz: Math.PI / 2 },
            level ? 8 : 18,
          ).cylinder(
            0.024 * k,
            0.026 * k,
            0.034 * k,
            accent,
            {
              x: x + side * 0.004,
              y: this.f.eyeY - 0.004,
              z: this.skull.centre.z - 0.012 * k,
              rz: Math.PI / 2,
            },
            level ? 8 : 18,
          );
        }
        this.as('plain', 0.45);
        break;
      }
      case 'owl-ears': {
        const over = (a: number): Point =>
          this.skull.point(
            Math.sign(a) * (Math.PI / 2),
            Math.PI / 2 - Math.abs(a),
            (this.hairGap + 0.004) * k,
          );
        g.bind(BONE.head).add(
          tube([-1.5, -1.1, -0.7, -0.3, 0.3, 0.7, 1.1, 1.5].map(over), () => 0.005 * k, 5),
          '#4a3527',
        );
        for (const side of [-1, 1]) {
          const [x, y, z] = over(side * 0.62);
          g.cylinder(
            0.002,
            0.026 * k,
            0.07 * k,
            '#7a5a3f',
            { x: x + side * 0.012, y: y + 0.026 * k, z, rz: -side * 0.35 },
            level ? 5 : 9,
          ).cylinder(
            0.001,
            0.015 * k,
            0.05 * k,
            '#e7d3b3',
            { x: x + side * 0.012, y: y + 0.024 * k, z: z + 0.012 * k, rz: -side * 0.35 },
            level ? 5 : 9,
          );
        }
        this.as('weave', 1);
        break;
      }
      case 'hijab':
        this.hijab();
        break;
      case 'none':
        break;
    }
  }

  /** Room that the current hair needs under a band. */
  private get hairGap(): number {
    const { hair } = this.f.look;
    if (hair === 'none' || hair === 'buzz') return 0.002;
    return hair === 'afro' ? 0.045 : 0.018;
  }

  private hijab(): void {
    const { g, k, accent, f } = this;
    const across = this.segments;
    const [, neckY, neckZ] = this.joint('neck');
    const faceY = f.eyeY - 0.018 * k;
    // Around the face opening, then back over the head, then closed behind.
    const opening = Array.from({ length: across }, (_, c): Point => {
      const a = (c / across) * Math.PI * 2;
      const x = Math.sin(a) * 0.066 * k;
      const y = faceY + Math.cos(a) * (Math.cos(a) > 0 ? 0.088 : 0.094) * k;
      const [, , z] = this.skull.point(
        Math.atan2(x, 0.09),
        clamp((y - this.skull.centre.y) / 0.1, -0.6, 0.9),
        0.004 * k,
      );
      return [x, y, z - Math.abs(x) * 0.25];
    });
    const rows: Point[][] = [opening];
    const deep = [7, 5, 3][this.level];
    for (let r = 1; r <= deep; r += 1) {
      const t = r / deep;
      rows.push(
        opening.map(([x, y], c): Point => {
          const a = (c / across) * Math.PI * 2;
          const spread = Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) ** 0.6;
          const px =
            Math.sin(a) * (0.066 + 0.03 * spread) * k * (t > 0.75 ? 1 - (t - 0.75) * 3.6 : 1);
          const tall = Math.cos(a) > 0 ? 0.125 : 0.105;
          const py =
            this.skull.centre.y -
            0.01 * k +
            Math.cos(a) * tall * spread * k * (t > 0.75 ? 1 - (t - 0.75) * 3 : 1);
          const pz = lerp(this.skull.centre.z + 0.085 * k, this.skull.centre.z - 0.112 * k, t);
          void x;
          void y;
          return [px, py, pz];
        }),
      );
    }
    g.bind(BONE.head).add(sheet(rows, true, 2), accent);
    const ring = (y: number, rx: number, rz: number, z: number, wave: number): Point[] =>
      Array.from({ length: across }, (_, c): Point => {
        const a = -(c / across) * Math.PI * 2;
        const w = 1 + Math.sin(a * 5 + y * 40) * wave;
        return [Math.sin(a) * rx * w * k, y, z + Math.cos(a) * rz * w * k];
      });
    const over = (y: number, gap: number, wave: number): Point[] =>
      Array.from({ length: across }, (_, c): Point => {
        const a = -(c / across) * Math.PI * 2;
        return this.trunk.point(y, a, (gap + Math.sin(a * 7) * wave) * k);
      });
    const { high } = this.trunk;
    g.bind((_x, y) => [BONE.chest, BONE.head, clamp((y - neckY) / (0.09 * k), 0, 1)]).add(
      sheet(
        [
          ring(neckY + 0.1 * k, 0.07, 0.088, neckZ + 0.03 * k, 0),
          ring(neckY + 0.055 * k, 0.082, 0.098, neckZ + 0.026 * k, 0.03),
          ring(neckY + 0.01 * k, 0.1, 0.108, neckZ + 0.014 * k, 0.04),
          over(high - 0.03 * k, 0.022, 0.004),
          over(high - 0.08 * k, 0.02, 0.005),
          over(high - 0.15 * k, 0.022, 0.006),
        ].map((row) => row.reverse()),
        true,
        3,
      ),
      darker(accent, 0.94),
    );
    this.as('weave', 0.85);
  }

  collar(): void {
    const { g, k, f } = this;
    const top = CLOTH_COLORS[f.look.topColor];
    if (f.look.top !== 'hoodie') return;
    const [, neckY, neckZ] = this.joint('neck');
    const across = [20, 12, 8][this.level];
    // The hood lies folded down: a thick collar that swells behind the neck.
    const ring = (out: number, y: number, back: number): Point[] =>
      Array.from({ length: across }, (_, c): Point => {
        const a = (c / across) * Math.PI * 2;
        const behind = (1 - Math.cos(a)) / 2;
        const r = (0.062 + out + behind * back) * k;
        return [
          Math.sin(a) * r * 1.12,
          neckY + (y + behind * 0.03 - (1 - behind) * 0.035) * k,
          neckZ + 0.012 * k + Math.cos(a) * r,
        ];
      });
    g.bind(BONE.chest).add(
      sheet(
        [
          ring(0.03, -0.05, 0.05),
          ring(0.045, -0.025, 0.07),
          ring(0.036, 0.01, 0.06),
          ring(0.014, 0.022, 0.03),
          ring(0.002, 0.006, 0.006),
          ring(0.0, -0.04, 0),
        ],
        true,
        3,
      ),
      darker(top, 1),
    );
    this.as('weave', 1);
    if (this.level === 2) return;
    for (const x of [-0.03, 0.03]) {
      const y0 = neckY - 0.07 * k;
      const path = [0, 0.05, 0.1, 0.15].map((d): Point => {
        const y = y0 - d * k;
        return [x * k, y, this.trunk.depth(x * k, y, 1) + 0.006 * k];
      });
      g.bind(BONE.chest).add(
        tube(path, () => 0.0028 * k, 5),
        '#e9e4d8',
      );
    }
    this.as('plain', 0.8);
    const low = this.joint('spine')[1] - 0.05 * k;
    const pocket = [0, 0.33, 0.66, 1].map((t) =>
      Array.from({ length: 9 }, (_, i): Point => {
        const half = lerp(0.135, 0.085, t);
        const x = ((i / 8) * 2 - 1) * half * k;
        const y = low + t * 0.15 * k;
        const edge = i === 0 || i === 8 || t === 0 || t === 1;
        return [x, y, this.trunk.depth(x, y, 1) + (edge ? 0.006 : 0.017) * k];
      }),
    );
    g.bind(BONE.spine).add(sheet(pocket, false, 2), darker(top, 0.94));
    this.as('weave', 1);
  }

  hair(): void {
    const { g, k, f, level } = this;
    if (f.look.hair !== 'locs' || f.look.head === 'hijab') return;
    const tone = new THREE.Color().setRGB(...f.hairColor).multiplyScalar(2.4);
    const covered = COVERS.includes(f.look.head);
    const count = [92, 46, 24][level];
    const [, neckY] = this.joint('neck');
    for (let i = 0; i < count; i += 1) {
      const u = (i + 0.5) / count;
      const rise = Math.asin(1 - u * 1.02);
      const angle = i * 2.39996;
      const facing = Math.cos(angle);
      const [rx, ry, rz] = this.skull.point(angle, rise, 0.001);
      if (f.scalp(rx, ry, rz) < 0.6) continue;
      if (covered && (rise > 0.15 || facing > 0.2)) continue;
      // Each loc leaves its root, falls away from the face, and hangs.
      const turned = Math.atan2(Math.sin(angle), facing);
      const out =
        (turned < 0 ? -1 : 1) * Math.max(Math.abs(turned), 1.7 + 0.3 * Math.abs(turned / Math.PI));
      const length = (0.17 + ((i * 7) % 5) * 0.012) * k;
      const path: Point[] = [[rx, ry, rz]];
      const steps = level ? 3 : 5;
      for (let s = 1; s <= steps; s += 1) {
        const fall = rise - (rise + 0.35) * Math.min(1, s / 2.4);
        if (s <= 2)
          path.push(
            this.skull.point(
              lerp(turned, out, s / 2),
              Math.max(fall, s === 1 ? rise * 0.75 : -0.1),
              (0.014 + (i % 3) * 0.006) * k,
            ),
          );
        else {
          const last = path[path.length - 1];
          path.push([
            last[0] * 1.01,
            Math.max(neckY - 0.04 * k, last[1] - length / (steps - 1)),
            last[2] - 0.002,
          ]);
        }
      }
      const thick = (level === 0 ? 0.0062 : level === 1 ? 0.009 : 0.014) * k;
      g.bind(BONE.head).add(
        tube(path, (t) => thick * (1 - t * 0.25), level ? 4 : 5),
        tone.clone().multiplyScalar(0.8 + ((i * 13) % 7) * 0.06),
      );
    }
    this.as('locs', 0.9);
  }

  glasses(): void {
    const { g, k, f, level } = this;
    if (f.look.eyewear === 'none' || level === 2) return;
    const round = f.look.eyewear === 'round-glasses';
    const dark = f.look.eyewear === 'sunglasses';
    const [ex, ey] = this.joint('eyeL');
    let front = -Infinity;
    for (const p of f.head)
      if (Math.abs(p.x) < 0.012 * k && Math.abs(p.y - ey) < 0.012 * k) front = Math.max(front, p.z);
    const z = front + 0.004 * k;
    const frame = round ? '#a8863e' : '#1c1b1f';
    const w = (round ? 0.0215 : 0.0265) * k;
    const h = (round ? 0.0215 : 0.0185) * k;
    const sides = level ? 12 : 26;
    g.bind(BONE.head);
    for (const side of [-1, 1]) {
      const cx = side * (ex + 0.002 * k);
      const outline = Array.from({ length: sides }, (_, i): Point => {
        const a = (i / sides) * Math.PI * 2;
        const power = round ? 1 : 0.62;
        const c = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** power;
        const s = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** power;
        const x = cx + c * w;
        return [x, ey - 0.003 * k + s * h, z - Math.max(0, Math.abs(x) - 0.02 * k) * 0.28];
      });
      const curve = new THREE.CatmullRomCurve3(
        outline.map((p) => new THREE.Vector3(...p)),
        true,
      );
      g.add(new THREE.TubeGeometry(curve, sides, (round ? 0.0011 : 0.0019) * k, 5, true), frame);
      if (dark)
        g.add(
          sheet(
            [
              outline.map((): Point => [
                cx,
                ey - 0.003 * k,
                z - Math.max(0, ex - 0.018 * k) * 0.28 + 0.0015,
              ]),
              outline,
            ],
            true,
          ),
          '#0b0c10',
        );
      const hinge: Point = [
        side * (ex + 0.002 * k) + side * w,
        ey + 0.004 * k,
        z - (ex + w - 0.02 * k) * 0.28,
      ];
      const ear: Point = [side * 0.074 * k, ey + 0.006 * k, this.skull.centre.z - 0.005 * k];
      g.add(
        tube(
          [
            hinge,
            [(hinge[0] + ear[0]) / 2 + side * 0.003, ey + 0.005 * k, (hinge[2] + ear[2]) / 2],
            ear,
            [side * 0.073 * k, ey - 0.014 * k, ear[2] - 0.016 * k],
          ],
          () => 0.0014 * k,
          4,
        ),
        frame,
      );
    }
    g.add(
      tube(
        [
          [-(ex - w), ey + 0.002 * k, z],
          [0, ey + 0.006 * k, z + 0.002 * k],
          [ex - w, ey + 0.002 * k, z],
        ],
        () => 0.0015 * k,
        5,
      ),
      frame,
    );
    this.as('plain', dark ? 0.12 : 0.3);
  }

  /** A strap from the back, over one shoulder, and down the front. */
  private shoulderStrap(
    x: number,
    backY: number,
    frontY: number,
    width: number,
    tint: Tint,
    endX = x,
  ): void {
    const { g, k, trunk } = this;
    let top = 0;
    for (const p of this.f.chest) if (Math.abs(p.x - x) < 0.022 * k) top = Math.max(top, p.y);
    const path: { at: Point; out: Point }[] = [];
    const run = (from: number, to: number, side: 1 | -1, fromX: number, toX: number): void => {
      for (let i = 0; i <= 9; i += 1) {
        const y = lerp(from, to, i / 9);
        const at = lerp(fromX, toX, i / 9);
        path.push({
          at: [at, y, trunk.depth(at, y, side) + side * 0.009 * k],
          out: [0, 0.15, side],
        });
      }
    };
    // A strap under tension spans hollows instead of sinking into them.
    const taut = (start: number, side: 1 | -1): void => {
      for (let i = start; i < path.length - 1; i += 1)
        if ((path[i + 1].at[2] - path[i].at[2]) * side > 0)
          path[i].at[2] = (path[i].at[2] + path[i + 1].at[2]) / 2;
      for (let pass = 0; pass < 12; pass += 1)
        for (let i = start + 1; i < path.length - 1; i += 1) {
          const middle = (path[i - 1].at[2] + path[i + 1].at[2]) / 2;
          if ((middle - path[i].at[2]) * side > -0.002) path[i].at[2] = middle;
        }
    };
    run(backY, top - 0.05 * k, -1, x * 0.85, x);
    taut(0, -1);
    const [, , back] = path[path.length - 1].at;
    const frontZ = trunk.depth(x, top - 0.055 * k, 1);
    for (const t of [0.25, 0.5, 0.75])
      path.push({
        at: [x, top + (0.006 - 0.05 * (t * 2 - 1) ** 2 * 0.7) * k, lerp(back, frontZ, t)],
        out: [0, 1, (t - 0.5) * 1.4],
      });
    const before = path.length;
    run(top - 0.055 * k, frontY, 1, x, endX);
    taut(before, 1);
    g.bind((_x, y) => [BONE.spine, BONE.chest, clamp((y - backY + 0.05) / (0.12 * k), 0, 1)]).add(
      strap(path, width * k, 0.006 * k),
      tint,
    );
  }

  back(): void {
    const { g, k, accent, trunk, f, level } = this;
    const [, chestY] = this.joint('chest');
    switch (f.look.back) {
      case 'backpack': {
        const low = this.joint('spine')[1] + 0.0 * k;
        const tall = 0.42 * k;
        const wide = 0.15 * k;
        const middle = low + tall / 2;
        const rest = Math.min(
          trunk.depth(0.05 * k, chestY + 0.08 * k, -1),
          trunk.depth(0.05 * k, chestY - 0.05 * k, -1),
          trunk.depth(0.08 * k, chestY + 0.02 * k, -1),
        );
        const lumps = (
          deep: number,
          w: number,
          h: number,
          y: number,
          z: number,
          tint: Tint,
        ): void => {
          const across = [20, 12, 8][level];
          const rows = [8, 5, 4][level];
          const grid = Array.from({ length: rows + 1 }, (_, r) => {
            const v = (r / rows) * Math.PI;
            const ring = Math.sin(v) ** 0.35;
            return Array.from({ length: across }, (_, c): Point => {
              const a = (c / across) * Math.PI * 2;
              const s = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.55;
              const o = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.55;
              const slump = 1 + 0.12 * Math.cos(v);
              return [
                s * w * ring * (1.04 - 0.08 * Math.cos(v) * -1),
                y - Math.cos(v) * -h * -1,
                z - o * deep * ring * (o > 0 ? slump : 1),
              ];
            });
          });
          g.add(sheet(grid.reverse(), true, 2), tint);
        };
        g.bind((_x, y) => [BONE.spine, BONE.chest, clamp((y - low) / (0.2 * k), 0, 1)]);
        lumps(0.075 * k, wide, tall / 2, middle, rest - 0.06 * k, accent);
        lumps(
          0.03 * k,
          wide * 0.82,
          tall * 0.24,
          low + tall * 0.27,
          rest - 0.148 * k,
          darker(accent, 0.88),
        );
        this.as('weave', 0.85);
        if (level < 2) {
          const zip = (y: number, half: number, z: number): THREE.BufferGeometry =>
            tube(
              [-1, -0.5, 0, 0.5, 1].map((t): Point => [
                t * half,
                y + (1 - t * t) * 0.012 * k,
                z + t * t * 0.012 * k,
              ]),
              () => 0.002 * k,
              4,
            );
          g.add(zip(low + tall * 0.45, wide * 0.74, rest - 0.176 * k), '#191a1f');
          g.add(
            tube(
              [
                [-0.025 * k, low + tall * 0.985, rest - 0.05 * k],
                [0, low + tall * 1.07, rest - 0.05 * k],
                [0.025 * k, low + tall * 0.985, rest - 0.05 * k],
              ],
              () => 0.005 * k,
              5,
            ),
            darker(accent, 0.6),
          );
          this.as('plain', 0.6);
        }
        const strapTint = darker(accent, 0.72);
        for (const side of [-1, 1])
          this.shoulderStrap(
            side * 0.098 * k,
            chestY + 0.02 * k,
            this.joint('spine')[1] + 0.06 * k,
            0.048,
            strapTint,
            side * 0.135 * k,
          );
        this.as('weave', 0.9);
        break;
      }
      case 'satchel': {
        const hipY = this.joint('hips')[1];
        const x = trunk.distance(hipY, Math.PI / 2) + 0.045 * k;
        g.bind(BONE.hips)
          .soft(
            0.075 * k,
            0.24 * k,
            0.32 * k,
            accent,
            { x, y: hipY - 0.06 * k, z: trunk.axis - 0.02 * k, rz: 0.05 },
            0.02 * k,
          )
          .soft(
            0.082 * k,
            0.13 * k,
            0.325 * k,
            darker(accent, 0.85),
            { x: x + 0.004, y: hipY - 0.0 * k, z: trunk.axis - 0.02 * k, rz: 0.05 },
            0.02 * k,
          );
        this.as('weave', 0.7);
        const { high } = trunk;
        const path: { at: Point; out: Point }[] = [];
        for (const side of [1, -1] as const) {
          const part: { at: Point; out: Point }[] = [];
          for (let i = 0; i <= 9; i += 1) {
            const t = i / 9;
            const y = lerp(high - 0.075 * k, hipY + 0.05 * k, t);
            const at = lerp(-0.1 * k, 0.15 * k, t);
            part.push({
              at: [at, y, trunk.depth(at, y, side) + side * 0.01 * k],
              out: [0, 0.1, side],
            });
          }
          path.push(...(side === 1 ? part.reverse() : part));
          if (side === 1)
            path.push({ at: [-0.1 * k, high - 0.012 * k, trunk.axis - 0.01 * k], out: [0, 1, 0] });
        }
        g.bind((_x, y) => [BONE.hips, BONE.chest, clamp((y - hipY) / (0.22 * k), 0, 1)]).add(
          strap(path, 0.034 * k, 0.005 * k),
          darker(accent, 0.7),
        );
        this.as('weave', 0.8);
        break;
      }
      case 'scarf': {
        const [, neckY, neckZ] = this.joint('neck');
        const wrap = Array.from({ length: 13 }, (_, i): Point => {
          const a = (i / 12) * Math.PI * 2 + 0.4;
          const r = 0.078 * k;
          return [
            Math.sin(a) * r * 1.1,
            neckY + (0.004 - Math.cos(a) * 0.022 + i * 0.0012) * k,
            neckZ + 0.014 * k + Math.cos(a) * r,
          ];
        });
        g.bind((_x, y) => [
          BONE.chest,
          BONE.neck,
          clamp((y - neckY + 0.02) / (0.06 * k), 0, 0.6),
        ]).add(
          tube(wrap, () => 0.031 * k, level ? 6 : 10),
          accent,
        );
        const tail = Array.from({ length: 8 }, (_, i) => {
          const y = neckY - (0.03 + i * 0.05) * k;
          const x = 0.045 * k;
          return {
            at: [x, y, trunk.depth(x, y, 1) + 0.012 * k] as Point,
            out: [0, 0.1, 1] as Point,
          };
        });
        g.bind(BONE.chest).add(strap(tail, 0.085 * k, 0.01 * k), darker(accent, 0.9));
        this.as('weave', 1);
        break;
      }
      case 'owl-wings': {
        // Folded felt wings: overlapping rows of feathers down the back.
        g.bind((_x, y) => [BONE.spine, BONE.chest, clamp((y - chestY + 0.1) / (0.2 * k), 0, 1)]);
        const rows = level ? 3 : 5;
        for (let r = rows - 1; r >= 0; r -= 1)
          for (const side of [-1, 1])
            for (let i = 0; i < (level ? 3 : 5); i += 1) {
              const x = side * (0.028 + i * (level ? 0.052 : 0.03)) * k;
              const y = trunk.high - (0.1 + r * (level ? 0.13 : 0.085) + i * 0.012) * k;
              const z =
                trunk.depth(x, Math.max(y, trunk.low), -1) - (0.012 + (rows - r) * 0.004) * k;
              g.soft(
                0.045 * k,
                0.15 * k,
                0.008 * k,
                r % 2 ? '#8a6a4c' : '#6f523a',
                { x, y, z, rz: side * 0.12, rx: -0.12 },
                0.004,
              );
            }
        this.as('weave', 1);
        break;
      }
      case 'none':
        break;
    }
  }

  /** The big flapped pockets on the thighs of cargo trousers. */
  pockets(): void {
    const { g, k, f, level } = this;
    if (f.look.bottom !== 'cargo-pants' || level === 2) return;
    const tint = CLOTH_COLORS[f.look.bottomColor];
    for (const side of ['L', 'R'] as const) {
      const [hipX, hipY] = this.joint(`thigh${side}`);
      const [kneeX, kneeY] = this.joint(`shin${side}`);
      const out = Math.sign(hipX);
      const at = (t: number): Point => {
        const y = lerp(hipY, kneeY, t);
        const near = f.hips.filter((p) => p.x * out > 0 && Math.abs(p.y - y) < 0.03 * k);
        const x = Math.max(...near.map((p) => p.x * out), lerp(hipX, kneeX, t) * out);
        const outer = near.filter((p) => p.x * out > x - 0.02 * k);
        const z = outer.reduce((sum, p) => sum + p.z, 0) / Math.max(1, outer.length);
        return [x * out, y, z];
      };
      const [topX, topY, topZ] = at(0.56);
      const [lowX, lowY] = at(0.9);
      const tilt = Math.atan2(topX - lowX, topY - lowY);
      const tall = topY - lowY;
      g.bind(BONE[`thigh${side}`])
        .soft(
          0.02 * k,
          tall,
          0.125 * k,
          tint,
          {
            x: lowX - out * 0.007 * k,
            y: lowY,
            z: topZ,
            rz: -tilt,
          },
          0.006 * k,
        )
        .soft(
          0.026 * k,
          0.045 * k,
          0.133 * k,
          darker(tint, 0.86),
          {
            x: topX - out * 0.009 * k,
            y: topY - 0.036 * k,
            z: topZ,
            rz: -tilt,
          },
          0.005 * k,
        );
    }
    this.as('weave', 0.95);
  }

  /** Something on the left wrist. A long sleeve covers all but the edge of it. */
  wrist(): void {
    const { g, k, f, level } = this;
    const { wrist, topColor, accentColor } = f.look;
    if (wrist === 'none' || level === 2) return;
    const elbow = new THREE.Vector3(...this.joint('foreL'));
    const hand = new THREE.Vector3(...this.joint('handL'));
    const along = hand.clone().sub(elbow).normalize();
    const middle = hand.clone().addScaledVector(along, -0.022 * k);
    const thumb = new THREE.Vector3(...this.joint('thumbL')).sub(hand);
    // The back of the hand faces up and away from the body while the arms hang.
    const back = new THREE.Vector3().crossVectors(along, thumb).normalize();
    if (back.x * Math.sign(hand.x) + back.y < 0) back.negate();
    const side = new THREE.Vector3().crossVectors(along, back).normalize();
    const sides = level ? 10 : 22;
    const reach = new Array<number>(sides).fill(0.02 * k);
    const from = new THREE.Vector3();
    for (let i = 0; i < f.skin.length; i += 3) {
      from.fromArray(f.skin, i).sub(middle);
      if (Math.abs(from.dot(along)) > 0.014 * k || from.lengthSq() > (0.055 * k) ** 2) continue;
      const u = from.dot(back);
      const w = from.dot(side);
      const at = Math.round((Math.atan2(w, u) / (Math.PI * 2) + 1) * sides) % sides;
      for (const next of [at, (at + 1) % sides, (at + sides - 1) % sides])
        reach[next] = Math.max(reach[next], Math.hypot(u, w));
    }
    const point = (i: number, slide: number, gap: number): Point => {
      const a = ((i % sides) / sides) * Math.PI * 2;
      const r = reach[i % sides] + gap * k;
      return middle
        .clone()
        .addScaledVector(along, slide * k)
        .addScaledVector(back, Math.cos(a) * r)
        .addScaledVector(side, Math.sin(a) * r)
        .toArray();
    };
    const ring = (slide: number, gap: number): Point[] =>
      Array.from({ length: sides }, (_, i) => point(i, slide, gap));
    g.bind(BONE.handL);
    if (wrist === 'bracelet') {
      const tints = [CLOTH_COLORS[accentColor], CLOTH_COLORS[topColor], '#d8b65a'];
      const beads = level ? 10 : 22;
      for (let i = 0; i < beads; i += 1) {
        const [x, y, z] = point(i, 0, 0.003);
        g.sphere(0.0046 * k, tints[i % 3], { x, y, z }, level ? 5 : 8);
      }
      this.as('plain', 0.4);
      return;
    }
    const smart = wrist === 'smartwatch';
    const half = smart ? 0.0095 : 0.008;
    g.add(
      sheet([ring(half, 0), ring(half, 0.003), ring(-half, 0.003), ring(-half, 0)], true),
      smart ? '#23252b' : '#5b3a26',
    );
    this.as('weave', 0.7);
    const turn = new THREE.Euler().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(side, back, side.clone().cross(back)),
      'YXZ',
    );
    const face = (gap: number) => {
      const [x, y, z] = middle
        .clone()
        .addScaledVector(back, reach[0] + gap * k)
        .toArray();
      return { x, y, z, rx: turn.x, ry: turn.y, rz: turn.z };
    };
    if (smart)
      g.soft(0.032 * k, 0.009 * k, 0.037 * k, '#33363d', face(0), 0.004 * k).box(
        0.026 * k,
        0.001 * k,
        0.031 * k,
        '#0b0d12',
        face(0.009),
      );
    else
      g.cylinder(0.017 * k, 0.018 * k, 0.007 * k, '#b9bcc2', face(0), level ? 10 : 24).cylinder(
        0.0145 * k,
        0.0145 * k,
        0.001 * k,
        '#f2efe6',
        face(0.0068),
        level ? 10 : 24,
      );
    this.as('plain', 0.28);
  }

  feet(): void {
    const { g, k, f, level } = this;
    if (f.look.shoes !== 'sandals') return;
    const tint = CLOTH_COLORS[f.look.shoeColor];
    for (const side of ['L', 'R'] as const) {
      const [x, , z] = this.joint(`foot${side}`);
      const [toeX, , toeZ] = this.joint(`toe${side}`);
      const foot = BONE[`foot${side}`];
      const lengthways = Math.atan2(toeX - x, toeZ - z);
      g.bind((_x, _y, pz) => [foot, BONE[`toe${side}`], clamp((pz - toeZ + 0.02) / 0.03, 0, 1)]).at(
        0,
        0,
        0,
        0,
        () => {
          const outline = (y: number, grow: number): Point[] =>
            Array.from({ length: level ? 10 : 20 }, (_, i): Point => {
              const a = (i / (level ? 10 : 20)) * Math.PI * 2;
              const l = Math.cos(a) * (0.132 + grow);
              const w = Math.sin(a) * (0.047 + grow + Math.cos(a) * 0.007);
              const cx = (x + toeX) / 2;
              const cz = z + 0.055 * k;
              return [
                cx + (w * Math.cos(lengthways) + l * Math.sin(lengthways)) * k,
                y,
                cz + (l * Math.cos(lengthways) - w * Math.sin(lengthways)) * k,
              ];
            });
          const flat = outline(0.012 * k, 0).map((): Point => [
            (x + toeX) / 2,
            0.0125 * k,
            z + 0.055 * k,
          ]);
          g.add(
            sheet(
              [
                outline(0, 0),
                outline(0.004, 0.002),
                outline(0.011 * k, 0.001),
                outline(0.012 * k, -0.004),
                flat,
              ],
              true,
              1,
            ),
            darker(tint, 0.6),
          );
        },
      );
      this.as('weave', 0.9);
      for (const [dz, tall] of [
        [0.095, 0.05],
        [0.02, 0.082],
      ]) {
        const at = z + dz * k;
        const cx = lerp(x, toeX, clamp(dz / 0.11, 0, 1));
        const over = Array.from({ length: 9 }, (_, i) => {
          const a = (i / 8) * Math.PI;
          return {
            at: [
              cx + Math.cos(a) * 0.048 * k,
              (0.012 + Math.sin(a) ** 0.8 * tall) * k,
              at,
            ] as Point,
            out: [Math.cos(a), Math.sin(a), 0] as Point,
          };
        });
        g.bind(foot).add(strap(over, 0.024 * k, 0.003 * k), tint);
      }
      this.as('weave', 0.7);
    }
  }
}
