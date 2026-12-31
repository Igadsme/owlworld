import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import { clamp, createRng, lerp } from '../../../shared/core/math';
import { Skull, Trunk, type Figure } from './accessories';

/**
 * Grows hair on one particular head. A style says which way hair is combed, how long it is, and how
 * far it stands off; cards with painted locks are then grown out of the scalp step by step, held off
 * the skull and the shoulders. Because it happens per person, hair fits every head and hat.
 */

export type HairTile =
  | 'hair-straight'
  | 'hair-wavy'
  | 'hair-curls'
  | 'hair-coils'
  | 'hair-braid'
  | 'hair-wool'
  | 'hair-loc';

/** Geometry that uses one picture. `shade` darkens what lies deep, `soft` marks see-through cards. */
export interface Lock {
  tile: HairTile;
  position: number[];
  normal: number[];
  uv: number[];
  shade: number[];
  index: number[];
}

type Vec = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0): Vec => new THREE.Vector3(x, y, z);
const DOWN = v3(0, -1, 0);

/** Which way hair lies at a place on the head, given outward direction `n` and offset `at`. */
type Comb = (n: Vec, at: Vec) => Vec;

interface Cut {
  tile: HairTile;
  /** Cards at full detail, how wide each is, and in how many pieces it bends. Metres. */
  cards: number;
  width: number;
  steps: number;
  length: (n: Vec) => number;
  comb: Comb;
  /** How far hair stands off the head once it has left the root. */
  lift: number;
  /** How quickly the comb gives way to falling: 0 stiff, 1 limp. */
  fall: number;
  /** Hair keeps at least this many radians to the side of the middle of the face. */
  parted?: number;
  /** Only this part of the scalp grows hair. */
  only?: (n: Vec) => boolean;
  /** Metres of hair in one height of the picture, so that curls keep their size. */
  repeat?: number;
  /** 0 to 1: how untidy it is. */
  wild?: number;
}

const smooth = (from: number, to: number, x: number): number => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** From a parting at `x` hair runs to both sides, and a little back. */
const partAt =
  (x: number, back = 0.35): Comb =>
  (n) =>
    v3(
      (n.x >= x ? 1 : -1) * smooth(-0.05, 0.85, n.y),
      -0.3 - smooth(0.7, 0, n.y),
      -back * smooth(-0.2, 0.7, n.y),
    );
const forward: Comb = (n) => v3(n.x * 0.35 + 0.12, -0.5, n.y > 0.2 ? 1 : 0.25);
const backward: Comb = (n) => v3(n.x * 0.12 + 0.18 * n.y, n.z > 0.2 ? 0.35 : -0.35, -1);
const outward: Comb = (n) => n.clone();
const toKnot =
  (knot: () => Vec): Comb =>
  (_n, at) =>
    knot().clone().sub(at);

export class Groom {
  readonly locks: Lock[] = [];
  private readonly skull: Skull;
  private trunkShape: Trunk | null = null;
  private readonly k: number;
  private readonly rng: () => number;
  private readonly covered: boolean;

  constructor(
    private readonly figure: Figure,
    private readonly level: number,
  ) {
    this.skull = new Skull(figure);
    this.k = figure.scale;
    this.rng = createRng(figure.look.face * 31 + 7);
    this.covered = ['cap', 'beanie', 'bucket-hat', 'grad-cap'].includes(figure.look.head);
  }

  private get trunk(): Trunk {
    return (this.trunkShape ??= new Trunk(this.figure));
  }

  private lock(tile: HairTile): Lock {
    let lock = this.locks.find((each) => each.tile === tile);
    if (!lock)
      this.locks.push((lock = { tile, position: [], normal: [], uv: [], shade: [], index: [] }));
    return lock;
  }

  private from(p: Vec): { n: Vec; d: number; angle: number; rise: number } {
    const n = p.clone().sub(this.skull.centre);
    const d = n.length() || 1;
    n.divideScalar(d);
    return { n, d, angle: Math.atan2(n.x, n.z), rise: Math.asin(clamp(n.y, -1, 1)) };
  }

  /** Moves a point out of the head, the shoulders, and the face. Returns what is outward there. */
  private clear(p: Vec, gap: number, parted: number): Vec {
    const { k, skull } = this;
    const { n, d, angle, rise } = this.from(p);
    const most = skull.distance(angle, rise) + gap;
    if (rise > -0.75 && d < most) p.copy(skull.centre).addScaledVector(n, most);
    // Nothing hangs in front of the eyes unless it is meant to.
    if (parted > 0 && rise < 0.42 && Math.abs(angle) < parted && p.z > skull.centre.z) {
      const flat = Math.hypot(p.x, p.z - skull.centre.z);
      const to = lerp(Math.abs(angle), parted, smooth(0.42, 0.2, rise)) * (angle < 0 ? -1 : 1);
      p.x = Math.sin(to) * flat;
      p.z = skull.centre.z + Math.cos(to) * flat;
    }
    const { trunk } = this;
    if (p.y < trunk.high) {
      const z = p.z - trunk.axis;
      const flat = Math.hypot(p.x, z) || 1e-4;
      const least = trunk.distance(p.y, Math.atan2(p.x, z)) + gap * 0.6 + 0.006 * k;
      if (flat < least && least < 0.2 * k) {
        // Hair slides off a shoulder to the front or the back, and never stands on it like a shelf.
        const away = Math.sqrt(Math.max(0, least * least - p.x * p.x));
        p.z = trunk.axis + (z >= -0.01 * k ? 1 : -1) * Math.max(Math.abs(z), away);
      }
    }
    if (rise < -0.5) {
      n.y *= 0.3;
      n.normalize();
    }
    return n;
  }

  /** Takes the kinks out of a path without moving its ends. */
  private relax(path: Vec[], passes = 2): void {
    for (let pass = 0; pass < passes; pass += 1)
      for (let i = 2; i < path.length - 1; i += 1)
        path[i].lerp(
          path[i - 1]
            .clone()
            .add(path[i + 1])
            .multiplyScalar(0.5),
          0.45,
        );
  }

  /** A ribbon along a path, lying flat against `out`. */
  private ribbon(
    tile: HairTile,
    path: readonly Vec[],
    out: readonly Vec[],
    width: (t: number) => number,
    look: { variant: number; from: number; roll: number; shade: number },
  ): void {
    const lock = this.lock(tile);
    const start = lock.position.length / 3;
    const last = path.length - 1;
    const along = v3();
    const side = v3();
    for (let i = 0; i <= last; i += 1) {
      const t = i / last;
      along
        .copy(path[Math.min(last, i + 1)])
        .sub(path[Math.max(0, i - 1)])
        .normalize();
      side.crossVectors(along, out[i]).normalize().applyAxisAngle(along, look.roll);
      const w = width(t) / 2;
      for (const s of [-1, 1] as const) {
        lock.position.push(
          path[i].x + side.x * w * s,
          path[i].y + side.y * w * s,
          path[i].z + side.z * w * s,
        );
        const n = out[i]
          .clone()
          .addScaledVector(side, s * 0.4)
          .normalize();
        lock.normal.push(n.x, n.y, n.z);
        lock.uv.push((look.variant + (s < 0 ? 0.02 : 0.98)) / 4, lerp(look.from, 1, t));
        lock.shade.push(look.shade * lerp(0.5, 1, smooth(0, 0.4, t)));
      }
      if (i < last) {
        const a = start + i * 2;
        lock.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }

  /** Grows one card from its root. */
  private strand(cut: Cut, root: Vec, layer: number): void {
    const { k, rng } = this;
    const { wild = 0.3, fall, parted = 0, repeat } = cut;
    const first = this.from(root).n;
    const length = cut.length(first) * k * lerp(0.82, 1.08, rng());
    if (length < 0.004) return;
    const coarse = [1, 0.6, 0.45][this.level];
    const steps = Math.max(2, Math.round(cut.steps * coarse));
    const p = root.clone();
    const path = [p.clone()];
    const outs = [first.clone()];
    const way = v3();
    const jitter = v3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(wild * 0.9);
    const heading = cut.comb(first, p).normalize().addScaledVector(first, 0.8).normalize();
    const lift = cut.lift * k * lerp(0.35, 1, layer);
    for (let s = 1; s <= steps; s += 1) {
      const t = (s / steps) ** 1.35;
      const { n } = this.from(p);
      way.copy(cut.comb(n, p)).normalize();
      way.addScaledVector(n, -way.dot(n) * (cut.comb === outward ? 0 : 1)).normalize();
      way.add(jitter);
      way.lerp(DOWN, clamp(fall * t * 1.6, 0, 1));
      heading.lerp(way.normalize(), 0.68).normalize();
      // Shorter pieces near the root, where hair bends round the head.
      p.addScaledVector(heading, length * (t - ((s - 1) / steps) ** 1.35));
      // Below the chin hair gathers towards the neck instead of hanging like a curtain.
      if (n.y < -0.6) p.x *= 0.975;
      const gap = Math.max(0.002 * k, lift * smooth(0, 0.35, t));
      outs.push(this.clear(p, gap, parted));
      path.push(p.clone());
    }
    if (length > 0.12 * k) this.relax(path);
    const wide = [1, 1.7, 2.6][this.level] * cut.width * k * lerp(0.8, 1.2, rng());
    const from = repeat ? 1 - Math.min(1, length / (repeat * k)) : 0;
    this.ribbon(cut.tile, path, outs, (t) => wide * lerp(0.85, 1, smooth(0, 0.3, t)), {
      variant:
        this.level > 0 ? Math.floor(rng() * 2) : Math.floor(lerp(rng() * 2, 1 + rng() * 3, layer)),
      from,
      roll: (rng() - 0.5) * (0.25 + wild * 0.6),
      shade: lerp(0.68, 1.02, layer) * lerp(0.88, 1.1, rng()),
    });
  }

  /** Whether hair grows at a place on the scalp. */
  private grows(p: Vec, least = 0.5): boolean {
    return this.figure.scalp(p.x, p.y, p.z) > least;
  }

  /** Cards all over the scalp, spread evenly, those below first. */
  grow(cut: Cut): void {
    const count = Math.round(cut.cards * [1, 0.42, 0.2][this.level]);
    const { rng } = this;
    // About half of a sphere's worth of evenly spread points fall on the scalp.
    const total = Math.round(count * 1.75);
    for (let i = 0; i < total; i += 1) {
      const high = 1 - ((i + 0.5) / total) * 1.56;
      const rise = Math.asin(clamp(high + (rng() - 0.5) * 0.05, -1, 1));
      const angle = i * 2.39996 + rng() * 0.3;
      const root = v3(...this.skull.point(angle, rise, 0.0015 * this.k));
      const { n } = this.from(root);
      if (!this.grows(root) || (cut.only && !cut.only(n))) continue;
      if (this.covered && rise > 0.3) continue;
      this.strand(cut, root, rng());
    }
  }

  /** Short fine hairs along the front, so the hairline is no clean edge. */
  edge(cut: Cut, count: number, length = 0.018): void {
    if (this.level > 0 || this.covered) return;
    const { rng, skull, k } = this;
    for (let i = 0; i < count; i += 1) {
      const angle = ((i + rng()) / count) * 3.6 - 1.8;
      let low = -0.3;
      let high = 1.1;
      // Finds the hairline at this angle by halving.
      for (let step = 0; step < 9; step += 1) {
        const middle = (low + high) / 2;
        if (this.grows(v3(...skull.point(angle, middle, 0)), 0.35)) high = middle;
        else low = middle;
      }
      const root = v3(...skull.point(angle, high + (rng() - 0.35) * 0.05, 0.0012 * k));
      if (cut.only && !cut.only(this.from(root).n)) continue;
      this.strand(
        {
          ...cut,
          length: (n) => Math.min(length, cut.length(n)),
          width: 0.013,
          steps: 3,
          lift: 0.003,
          wild: 0.5,
        },
        root,
        0.9,
      );
    }
  }

  /** A tube along a path, for braids and locs. */
  private cord(
    tile: HairTile,
    path: readonly Vec[],
    radius: (t: number) => number,
    repeat: number,
    shade = 1,
  ): void {
    const lock = this.lock(tile);
    const curve = new THREE.CatmullRomCurve3([...path]);
    const sides = [5, 4, 3][this.level];
    const steps = Math.max(3, Math.round((path.length - 1) * [2, 1, 0.7][this.level]));
    const frames = curve.computeFrenetFrames(steps);
    const long = curve.getLength();
    const start = lock.position.length / 3;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const at = curve.getPointAt(t);
      const r = radius(t);
      const v = ((t * long) / repeat) * 0.999;
      for (let s = 0; s <= sides; s += 1) {
        const a = (s / sides) * Math.PI * 2;
        const n = frames.normals[i]
          .clone()
          .multiplyScalar(Math.cos(a))
          .addScaledVector(frames.binormals[i], Math.sin(a));
        lock.position.push(at.x + n.x * r, at.y + n.y * r, at.z + n.z * r);
        lock.normal.push(n.x, n.y, n.z);
        // The picture shows the plait from the front; there and back again goes round it.
        lock.uv.push(1 - Math.abs((s / sides) * 2 - 1), 1 - Math.abs((v % 2) - 1));
        lock.shade.push(shade * lerp(0.6, 1, smooth(0, 0.12, t)));
      }
    }
    const row = sides + 1;
    for (let i = 0; i < steps; i += 1)
      for (let s = 0; s < sides; s += 1) {
        const a = start + i * row + s;
        lock.index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
  }

  /** Many cords that leave their roots, fall away from the face, and hang. */
  cords(tile: HairTile, count: number, thick: number, length: number, comb: Comb): void {
    const { k, rng, skull } = this;
    const many = Math.round(count * [1, 0.5, 0.25][this.level]);
    const total = Math.round(many * 1.75);
    for (let i = 0; i < total; i += 1) {
      const rise = Math.asin(1 - ((i + 0.5) / total) * 1.5);
      const p = v3(...skull.point(i * 2.39996, rise, 0.001));
      if (!this.grows(p, 0.6) || (this.covered && rise > 0.2)) continue;
      const path = [p.clone()];
      const steps = [7, 4, 3][this.level];
      const long = length * k * lerp(0.85, 1.05, rng());
      const layer = (0.008 + rng() * 0.012) * k;
      const heading = this.from(p).n.clone();
      for (let s = 1; s <= steps; s += 1) {
        const { n } = this.from(p);
        const way = comb(n, p).normalize();
        way
          .addScaledVector(n, -way.dot(n))
          .normalize()
          .lerp(DOWN, clamp((s / steps) * 1.8, 0, 1));
        heading.lerp(way.normalize(), 0.65).normalize();
        p.addScaledVector(heading, long / steps);
        this.clear(p, thick * k + layer, 0.85);
        path.push(p.clone());
      }
      this.relax(path);
      const fat = thick * k * [1, 1.4, 2][this.level];
      this.cord(tile, path, (t) => fat * lerp(1, 0.75, t), 0.075 * k, lerp(0.75, 1.05, rng()));
    }
  }

  /** Braids laid along the scalp from the front to the back, which then hang. */
  rows(count: number, tail: number): void {
    const { k, skull } = this;
    const many = this.level === 2 ? Math.ceil(count / 2) : count;
    const thick = (0.0062 * k * count) / many;
    for (let i = 0; i < many; i += 1) {
      const across = ((i + 0.5) / many) * 2 - 1;
      const path: Vec[] = [];
      for (let s = 0; s <= 12; s += 1) {
        // Slices of the head from ear to ear, all meeting at the nape.
        const turn = lerp(0.35, 3.05, s / 12);
        const spread = Math.sin(clamp(turn, 0, 2.4)) * 0.35 + 0.65;
        const n = v3(Math.sin(across * 1.25 * spread), 0, Math.cos(across * 1.25 * spread));
        const flat = v3(n.x, Math.sin(turn) * n.z, Math.cos(turn) * n.z).normalize();
        const p = v3(...skull.point(Math.atan2(flat.x, flat.z), Math.asin(flat.y), thick * 0.55));
        if (this.grows(p, 0.4) && !(this.covered && flat.y > 0.25)) path.push(p);
      }
      if (path.length < 3) continue;
      const p = path[path.length - 1].clone();
      const steps = tail > 0 ? 4 : 0;
      for (let s = 1; s <= steps; s += 1) {
        p.y -= (tail * k) / steps;
        p.z -= 0.004 * k;
        this.clear(p, thick + 0.003 * k, 0);
        path.push(p.clone());
      }
      this.cord('hair-braid', path, (t) => thick * lerp(1, 0.8, t), 0.06 * k);
    }
  }

  /** One thick plait from a knot, down over the back or a shoulder. */
  plait(from: Vec, side: number, length: number, thick: number): void {
    const { k } = this;
    const p = from.clone();
    const path = [p.clone()];
    const steps = 7;
    for (let s = 1; s <= steps; s += 1) {
      p.y -= (length * k) / steps;
      p.x += side * 0.004 * k;
      p.z += side === 0 ? -0.004 * k : 0.008 * k;
      this.clear(p, thick * k + 0.004 * k, side === 0 ? 0 : 0.9);
      path.push(p.clone());
    }
    this.cord(
      'hair-braid',
      path,
      (t) =>
        thick *
        k *
        lerp(0.85, 0.55, t) *
        (1 - smooth(0.93, 1, t) * 0.6) *
        (0.8 + 0.2 * smooth(0, 0.1, t)),
      0.16 * k,
    );
  }

  /** A closed cushion of coiled hair with loose coils standing out of it. */
  cushion(
    place: (angle: number, rise: number, out: number) => Vec,
    lowest: number,
    fuzz: number,
    height: number,
    keep: (n: Vec) => boolean = () => true,
    bare?: (angle: number, rise: number) => boolean,
  ): void {
    const { k, level, rng } = this;
    const lock = this.lock('hair-wool');
    const rows = [16, 9, 6][level];
    const columns = [32, 18, 10][level];
    const start = lock.position.length / 3;
    const lump = (a: number, r: number): number =>
      0.5 * Math.sin(a * 5 + Math.sin(r * 7)) * Math.sin(r * 9 + 1) +
      0.5 * Math.sin(a * 11 + r * 13);
    const at = (r: number, c: number): Vec => {
      const rise = lerp(Math.PI / 2, lowest, r / rows);
      const angle = (c / columns) * Math.PI * 2;
      return place(angle, rise, lump(angle, rise) * 0.0035 * k);
    };
    for (let r = 0; r <= rows; r += 1)
      for (let c = 0; c <= columns; c += 1) {
        const p = at(r, c);
        const a = at(Math.max(0, r - 1), c);
        const b = at(Math.min(rows, r + 1), c);
        const l = at(Math.max(r, 1), c - 1);
        const m = at(Math.max(r, 1), c + 1);
        const n = m.sub(l).cross(a.sub(b)).normalize();
        if (r === 0) n.set(0, 1, 0);
        lock.position.push(p.x, p.y, p.z);
        lock.normal.push(n.x, n.y, n.z);
        const wrap = (t: number): number => 1 - Math.abs((t % 2) - 1);
        lock.uv.push(wrap((c / columns) * 6), wrap((r / rows) * 3));
        lock.shade.push(lerp(0.9, 0.6, smooth(0.7, 1, r / rows)));
      }
    const row = columns + 1;
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < columns; c += 1) {
        const a = start + r * row + c;
        if (bare?.(((c + 0.5) / columns) * Math.PI * 2, lerp(Math.PI / 2, lowest, r / rows)))
          continue;
        lock.index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    // Loose coils give the outline its softness.
    const tufts = Math.round(fuzz * [1, 0.35, 0][level]);
    for (let i = 0; i < tufts; i += 1) {
      const rise = Math.asin(lerp(1, Math.sin(lowest), (i + 0.5) / tufts));
      const angle = i * 2.39996;
      const root = place(angle, rise, -0.006 * k);
      const n = place(angle, rise, 0.02 * k)
        .sub(root)
        .normalize();
      if (!keep(n)) continue;
      const lean = v3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(0.7);
      const tip = height * k * lerp(0.7, 1.2, rng());
      const path = [0, 0.5, 1].map((t) =>
        root
          .clone()
          .addScaledVector(n, tip * t)
          .addScaledVector(lean, tip * t * t),
      );
      const flat = v3(rng() - 0.5, rng() - 0.5, rng() - 0.5)
        .cross(n)
        .normalize();
      const wide = height * [1.5, 2.6, 0][level] * k;
      this.ribbon('hair-coils', path, [flat, flat, flat], () => wide, {
        variant: Math.floor(rng() * 4),
        from: 0.35,
        roll: 0,
        shade: 1,
      });
      // Lit like the cushion it grows from, not like a flat card.
      const coils = this.lock('hair-coils');
      for (let v = coils.normal.length - 18; v < coils.normal.length; v += 3) {
        coils.normal[v] = n.x;
        coils.normal[v + 1] = n.y;
        coils.normal[v + 2] = n.z;
      }
      for (let v = coils.shade.length - 6; v < coils.shade.length; v += 1)
        coils.shade[v] = lerp(0.75, 1.05, rng());
    }
  }

  /** Hair standing off the whole scalp by `depth`, thinning to nothing at the hairline. */
  afro(depth: (n: Vec) => number, fuzz: number, height: number): void {
    const { k, skull } = this;
    this.cushion(
      (angle, rise, out) => {
        const p = v3(...skull.point(angle, rise, 0));
        const { n } = this.from(p);
        const grown = this.figure.scalp(p.x, p.y, p.z);
        const edge = smooth(0.1, 1, grown);
        const gap = this.covered ? 0.002 : depth(n);
        return v3(...skull.point(angle, rise, lerp(-0.008 * k, gap * k + out, edge)));
      },
      -0.62,
      this.covered ? 0 : fuzz,
      height,
      (n) => {
        const p = v3(...skull.point(Math.atan2(n.x, n.z), Math.asin(clamp(n.y, -1, 1)), 0));
        return this.grows(p, 0.4);
      },
      (angle, rise) => !this.grows(v3(...skull.point(angle, rise, 0)), 0.02),
    );
    if (fuzz > 0)
      this.edge(
        {
          tile: 'hair-coils',
          cards: 0,
          width: 0,
          steps: 3,
          length: () => 0.014,
          comb: (n) => v3(n.x * 0.4, 1, 0),
          lift: 0.004,
          fall: 0,
        },
        130,
        0.014,
      );
  }

  /** A round bun or puff. */
  ball(centre: Vec, radius: number, coiled: boolean): void {
    const { k, rng, level } = this;
    if (coiled) {
      this.cushion(
        (angle, rise, out) => {
          const r = radius * k + out;
          return v3(
            centre.x + Math.sin(angle) * Math.cos(rise) * r,
            centre.y + Math.sin(rise) * r,
            centre.z + Math.cos(angle) * Math.cos(rise) * r,
          );
        },
        -Math.PI / 2,
        radius * 3400,
        0.017,
      );
      return;
    }
    // Locks wound round and round, like wool.
    const axis = centre.clone().sub(this.skull.centre).normalize();
    const u = v3(1, 0, 0).cross(axis).normalize();
    const w = axis.clone().cross(u);
    const turns = [30, 14, 8][level];
    for (let i = 0; i < turns; i += 1) {
      const tilt = lerp(-0.9, 1.35, (i + 0.5) / turns);
      const start = rng() * 7;
      const path: Vec[] = [];
      const out: Vec[] = [];
      const steps = [9, 6, 5][level];
      for (let s = 0; s <= steps; s += 1) {
        const a = start + (s / steps) * 3.4;
        const lean = tilt + Math.sin(a) * 0.25;
        const n = u
          .clone()
          .multiplyScalar(Math.cos(a) * Math.cos(lean))
          .addScaledVector(w, Math.sin(a) * Math.cos(lean))
          .addScaledVector(axis, Math.sin(lean));
        out.push(n);
        path.push(
          centre.clone().addScaledVector(n, radius * k * lerp(0.93, 1.03, rng() * 0.4 + 0.3)),
        );
      }
      this.ribbon('hair-straight', path, out, () => radius * k * [0.62, 0.95, 1.5][level], {
        variant: 0,
        from: 0,
        roll: 0,
        shade: lerp(0.8, 1.05, rng()),
      });
    }
  }

  /** Loose hair hanging from a knot. */
  tail(
    from: Vec,
    tile: HairTile,
    cards: number,
    length: number,
    width: number,
    repeat?: number,
  ): void {
    const { k, rng } = this;
    const count = Math.max(4, Math.round(cards * [1, 0.45, 0.25][this.level]));
    const back = this.from(from).n;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const ring = v3(Math.cos(a), Math.sin(a) * 0.6, 0);
      const p = from.clone().addScaledVector(ring, 0.008 * k);
      const heading = back.clone().addScaledVector(ring, 0.35 + rng() * 0.25);
      heading.y += 0.25;
      heading.normalize();
      const steps = [8, 5, 3][this.level];
      const long = length * k * lerp(0.8, 1.05, rng());
      const path = [p.clone()];
      const out = [ring.clone().addScaledVector(back, 0.5).normalize()];
      for (let s = 1; s <= steps; s += 1) {
        heading.lerp(DOWN, 0.42).normalize();
        p.addScaledVector(heading, long / steps);
        this.clear(p, 0.012 * k * (0.5 + rng() * 0.5), 0);
        path.push(p.clone());
        out.push(ring.clone().addScaledVector(back, 0.7).normalize());
      }
      this.ribbon(
        tile,
        path,
        out,
        (t) => width * k * [1, 1.6, 2.4][this.level] * lerp(0.7, 1.1, smooth(0, 0.4, t)),
        {
          variant: i % 3,
          from: repeat ? 1 - Math.min(1, long / (repeat * k)) : 0,
          roll: (rng() - 0.5) * 0.6,
          shade: lerp(0.8, 1.05, rng()),
        },
      );
    }
  }

  /** A point on the head to gather hair at. */
  knot(angle: number, rise: number, out: number): Vec {
    return v3(...this.skull.point(angle, rise, out * this.k));
  }

  /** How far a place is above the eyes, in metres at normal size. */
  above(n: Vec): number {
    return n.y * 0.115 + 0.035;
  }
}

/** Hair combed flat towards a knot. */
function slick(g: Groom, knot: Vec, only?: Cut['only'], cards = 300): Cut {
  const cut: Cut = {
    tile: 'hair-straight',
    cards,
    width: 0.021,
    steps: 6,
    length: () => 0.105,
    comb: toKnot(() => knot),
    lift: 0.005,
    fall: 0,
    wild: 0.06,
    only,
  };
  g.grow(cut);
  g.edge(cut, 60, 0.03);
  return cut;
}

type Dress = (g: Groom) => void;

const loose = (g: Groom, cut: Cut, edge = 70): void => {
  g.grow(cut);
  g.edge(cut, edge, 0.03);
};

/** Short at the sides and longer on top. */
const taper =
  (sides: number, top: number) =>
  (n: Vec): number =>
    lerp(sides, top, smooth(0.35, 0.8, n.y));

const STYLES: Partial<Record<Appearance['hair'], Dress>> = {
  short: (g) =>
    loose(g, {
      tile: 'hair-straight',
      cards: 420,
      width: 0.017,
      steps: 4,
      length: taper(0.02, 0.055),
      comb: (n) =>
        v3(
          lerp(n.x * 0.3, -0.55 + 0.4 * n.x, smooth(0.3, 0.75, n.y)),
          -0.45,
          smooth(0.2, 0.7, n.y) * 0.75 - 0.1,
        ),
      lift: 0.012,
      fall: 0.15,
      wild: 0.35,
    }),
  crop: (g) =>
    loose(g, {
      tile: 'hair-straight',
      cards: 460,
      width: 0.014,
      steps: 3,
      length: taper(0.012, 0.032),
      comb: forward,
      lift: 0.007,
      fall: 0.1,
      wild: 0.5,
    }),
  swept: (g) =>
    loose(g, {
      tile: 'hair-straight',
      cards: 400,
      width: 0.018,
      steps: 5,
      length: (n) => taper(0.022, 0.085)(n),
      comb: backward,
      lift: 0.021,
      fall: 0.05,
      wild: 0.22,
    }),
  waves: (g) =>
    loose(g, {
      tile: 'hair-wavy',
      cards: 330,
      width: 0.026,
      steps: 7,
      length: (n) => lerp(0.1, 0.19, smooth(-0.1, 0.9, n.y)),
      comb: partAt(0.25, 0.3),
      lift: 0.016,
      fall: 0.6,
      parted: 0.72,
      repeat: 0.2,
      wild: 0.3,
    }),
  curly: (g) => {
    g.afro((n) => 0.008 + 0.006 * smooth(0.2, 0.8, n.y), 0, 0);
    loose(g, {
      tile: 'hair-curls',
      cards: 380,
      width: 0.026,
      steps: 4,
      length: taper(0.035, 0.075),
      comb: (n) => v3(n.x * 1.2, 0.1, n.z * 0.9 + 0.35),
      lift: 0.026,
      fall: 0.45,
      repeat: 0.11,
      wild: 0.9,
    });
  },
  coils: (g) => g.afro((n) => 0.009 + 0.008 * smooth(0.1, 0.8, n.y), 420, 0.011),
  afro: (g) =>
    g.afro((n) => 0.04 + 0.022 * smooth(-0.2, 0.7, n.y) - 0.012 * smooth(0.6, 1, n.z), 520, 0.02),
  'high-top': (g) =>
    g.afro((n) => 0.002 + 0.05 * smooth(0.42, 0.72, n.y) * (1 + 0.25 * (1 - n.y)), 420, 0.01),
  fade: (g) => g.afro((n) => 0.001 + 0.011 * smooth(0.42, 0.75, n.y), 260, 0.009),
  bob: (g) =>
    loose(g, {
      tile: 'hair-straight',
      cards: 330,
      width: 0.027,
      steps: 7,
      length: (n) => lerp(0.1, 0.235, smooth(-0.2, 1, n.y)),
      comb: partAt(0.18, 0.12),
      lift: 0.009,
      fall: 0.85,
      parted: 0.72,
      wild: 0.08,
    }),
  fringe: (g) => {
    const bangs = (n: Vec): boolean => n.z > 0.5 && Math.abs(n.x) < 0.62 && n.y > 0.35;
    loose(g, {
      tile: 'hair-straight',
      cards: 330,
      width: 0.027,
      steps: 7,
      length: (n) => lerp(0.1, 0.235, smooth(-0.2, 1, n.y)),
      comb: partAt(0, 0.12),
      lift: 0.009,
      fall: 0.85,
      parted: 0.8,
      wild: 0.08,
      only: (n) => !bangs(n),
    });
    g.grow({
      tile: 'hair-straight',
      cards: 420,
      width: 0.02,
      steps: 5,
      length: (n) => 0.05 + 0.05 * smooth(0.4, 0.95, n.y),
      comb: (n) => v3(n.x * 0.3, -0.2, 1),
      lift: 0.01,
      fall: 0.7,
      wild: 0.08,
      only: bangs,
    });
  },
  long: (g) =>
    loose(g, {
      tile: 'hair-wavy',
      cards: 330,
      width: 0.032,
      steps: 10,
      length: (n) => lerp(0.24, 0.43, smooth(-0.3, 1, n.y)),
      comb: partAt(0.2, 0.3),
      lift: 0.01,
      fall: 0.85,
      parted: 0.78,
      repeat: 0.5,
      wild: 0.16,
    }),
  straight: (g) =>
    loose(g, {
      tile: 'hair-straight',
      cards: 330,
      width: 0.031,
      steps: 10,
      length: (n) => lerp(0.28, 0.48, smooth(-0.3, 1, n.y)),
      comb: partAt(0, 0.22),
      lift: 0.007,
      fall: 0.9,
      parted: 0.75,
      wild: 0.06,
    }),
  'beach-waves': (g) =>
    loose(g, {
      tile: 'hair-wavy',
      cards: 340,
      width: 0.034,
      steps: 10,
      length: (n) => lerp(0.2, 0.37, smooth(-0.3, 1, n.y)),
      comb: partAt(0.3, 0.4),
      lift: 0.017,
      fall: 0.75,
      parted: 0.8,
      repeat: 0.28,
      wild: 0.34,
    }),
  'long-curls': (g) =>
    loose(g, {
      tile: 'hair-curls',
      cards: 400,
      width: 0.034,
      steps: 9,
      length: (n) => lerp(0.16, 0.33, smooth(-0.3, 1, n.y)),
      comb: partAt(0.15, 0.3),
      lift: 0.03,
      fall: 0.55,
      parted: 0.82,
      repeat: 0.2,
      wild: 0.55,
    }),
  ponytail: (g) => {
    const knot = g.knot(Math.PI, 0.45, 0.012);
    slick(g, knot);
    g.tail(knot, 'hair-straight', 34, 0.3, 0.03);
  },
  bun: (g) => {
    const knot = g.knot(Math.PI, 0.72, 0.004);
    slick(g, knot);
    g.ball(g.knot(Math.PI, 0.74, 0.022), 0.037, false);
  },
  puffs: (g) => {
    for (const side of [1, -1] as const) {
      const knot = g.knot(side * 1.95, 0.75, 0.004);
      slick(g, knot, (n) => n.x * side >= 0, 320);
      g.ball(g.knot(side * 1.95, 0.75, 0.034), 0.048, true);
    }
  },
  braids: (g) => {
    for (const side of [1, -1] as const) {
      const knot = g.knot(side * 2.25, -0.4, 0.006);
      slick(g, knot, (n) => n.x * side >= 0, 320);
      g.plait(knot, side, 0.3, 0.017);
    }
  },
  plait: (g) => {
    const knot = g.knot(Math.PI, -0.1, 0.008);
    slick(g, knot);
    g.plait(knot, 0, 0.36, 0.022);
  },
  locs: (g) => g.cords('hair-loc', 105, 0.0052, 0.26, partAt(0.1, 0.55)),
  'box-braids': (g) => g.cords('hair-braid', 115, 0.0042, 0.4, partAt(0.05, 0.5)),
  twists: (g) =>
    g.cords('hair-loc', 120, 0.0048, 0.12, (n) => v3(n.x * 1.4, -0.2, n.z * 0.6 + 0.2)),
  cornrows: (g) => g.rows(11, 0.16),
};

/** The hair of one person at one level of detail. */
export function growHair(figure: Figure, level: number): Lock[] {
  const style = STYLES[figure.look.hair];
  if (!style || figure.look.head === 'hijab') return [];
  const groom = new Groom(figure, level);
  style(groom);
  return groom.locks;
}

/** Styles whose sides are shaved close. */
export const FADED: readonly Appearance['hair'][] = ['fade', 'high-top'];
/** Styles that hang down the back in one piece, clear of the shoulders. */
export const TIED: readonly Appearance['hair'][] = ['ponytail', 'plait'];
