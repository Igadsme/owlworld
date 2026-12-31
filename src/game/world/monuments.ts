import * as THREE from 'three';
import { GATE_COLUMNS } from '../../../shared/world/campus';
import type { Building, Point } from '../../../shared/world/types';
import type { V3 } from '../render/mesher';
import type { SurfaceName } from '../render/textures';
import type { BuildingChannel, BuildingParts } from './buildings';

/** What a building lends to the parts that rise above it. */
export interface Shell {
  eaves: number;
  top: number;
  detailed: boolean;
  wall: SurfaceName;
  tint: THREE.Color;
  trim: THREE.Color;
  frame: THREE.Color;
  glazing: THREE.Color;
}

const WHITE = new THREE.Color('#e9e9e4');
const STEEL = new THREE.Color('#8b9397');
const ROOFING = new THREE.Color('#a9adad');

/** Corners of a circle, anticlockwise seen from above. */
const circle = (x: number, z: number, radius: number, sides: number): Point[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * Math.PI * 2;
    return [x + Math.sin(angle) * radius, z + Math.cos(angle) * radius];
  });

/** Corners of a rectangle turned about Y, in the same order. */
const rectangle = (x: number, z: number, w: number, d: number, turn = 0): Point[] =>
  (
    [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ] as const
  ).map(([a, b]) => {
    const [u, v] = [(a * w) / 2, (b * d) / 2];
    return [
      x + u * Math.cos(turn) + v * Math.sin(turn),
      z - u * Math.sin(turn) + v * Math.cos(turn),
    ];
  });

class Mason {
  constructor(
    private readonly parts: BuildingParts,
    readonly shell: Shell,
  ) {}

  /** Upright walls around an outline, with an optional lid and underside. */
  prism(
    outline: readonly Point[],
    low: number,
    high: number,
    channel: BuildingChannel,
    tint: THREE.Color,
    lids: { top?: THREE.Color; bottom?: boolean } = { top: ROOFING },
  ): void {
    const rise = channel === 'pane' ? 4 / (high - low) : 1;
    let run = 0;
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      this.parts
        .on(channel)
        .quad(
          [ax, low, az],
          [bx, low, bz],
          [bx, high, bz],
          [ax, high, az],
          tint,
          [run, channel === 'pane' ? 0 : low],
          [1, rise],
        );
      run += Math.hypot(bx - ax, bz - az);
    });
    const fan = Array.from({ length: outline.length - 2 }, (_, i) => [0, i + 1, i + 2]);
    const at = (y: number): V3[] => outline.map(([x, z]) => [x, y, z]);
    if (lids.top) this.parts.on('main').polygon(at(high), fan.flat(), [0, 1, 0], lids.top);
    if (lids.bottom)
      this.parts.on('main').polygon(
        at(low),
        fan.flatMap(([a, b, c]) => [a, c, b]),
        [0, -1, 0],
        tint,
      );
  }

  /** A thin roof that overhangs what it covers. */
  plate(outline: readonly Point[], y: number, thickness = 0.35, tint = WHITE): void {
    this.prism(outline, y, y + thickness, 'main', tint, { top: tint, bottom: true });
  }

  /** Glass walls with posts between the panes. */
  lantern(outline: readonly Point[], low: number, high: number, spacing = 1.6): void {
    const { glazing, frame, detailed } = this.shell;
    this.prism(outline, low, high, 'pane', glazing, {});
    if (!detailed) return;
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      const length = Math.hypot(bx - ax, bz - az);
      const turn = Math.atan2(-(bz - az), bx - ax);
      const posts = Math.max(1, Math.round(length / spacing));
      const main = this.parts.on('main');
      for (let k = 0; k < posts; k += 1) {
        const t = k / posts;
        main.box(
          [ax + (bx - ax) * t, low, az + (bz - az) * t],
          [0.1, high - low, 0.16],
          turn,
          frame,
        );
      }
      for (
        let y = low;
        y < high + 0.1;
        y += (high - low) / Math.max(1, Math.round((high - low) / 2))
      )
        main.box([(ax + bx) / 2, y - 0.05, (az + bz) / 2], [length, 0.1, 0.14], turn, frame, {
          bottom: true,
        });
    });
  }

  /** Half-round roof along Z between two gables of glass. */
  vault(x: number, z0: number, z1: number, half: number, base: number, rise: number): void {
    const steps = 14;
    const at = (i: number, z: number): V3 => {
      const angle = (i / steps) * Math.PI;
      return [x + Math.cos(angle) * half, base + Math.sin(angle) * rise, z];
    };
    for (let i = 0; i < steps; i += 1) {
      this.parts.on('metal').quad(at(i, z1), at(i, z0), at(i + 1, z0), at(i + 1, z1), STEEL);
      for (const [z, flip] of [
        [z1 - 0.4, false],
        [z0 + 0.4, true],
      ] as const) {
        const [a, b] = flip ? [i, i + 1] : [i + 1, i];
        const [p, q] = [at(a, z), at(b, z)];
        const foot = (point: V3): V3 => [point[0], base, z];
        this.parts
          .on('pane')
          .quad(foot(p), foot(q), q, p, this.shell.glazing, [p[0] + 400, 0], [1, 4 / rise]);
      }
    }
  }

  /** Half-round roof along any line, closed at both ends by a glazed gable in a solid surround. */
  barrel(
    from: Point,
    to: Point,
    half: number,
    base: number,
    rise: number,
    tint: THREE.Color,
    /** Colour of ribbed metal gables, for a roof without glass in its ends. */
    solid?: THREE.Color,
  ): void {
    const steps = 20;
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [ux, uz] = [(to[0] - from[0]) / span, (to[1] - from[1]) / span];
    const at = (i: number, u: number, k = 1): V3 => {
      const angle = (i / steps) * Math.PI;
      const v = Math.cos(angle) * half * k;
      return [
        from[0] + ux * u - uz * v,
        base + Math.sin(angle) * rise * k,
        from[1] + uz * u + ux * v,
      ];
    };
    const { glazing, trim } = this.shell;
    const metal = this.parts.on('metal');
    for (let i = 0; i < steps; i += 1) {
      metal.quad(at(i, 0), at(i, span), at(i + 1, span), at(i + 1, 0), tint);
      for (const [u, flip] of [
        [0, false],
        [span, true],
      ] as const) {
        const [a, b] = flip ? [i, i + 1] : [i + 1, i];
        // The edge of the roof, then the dark gable, then the glass in it.
        const deep = flip ? u - (solid ? 0.25 : 1.2) : u + (solid ? 0.25 : 1.2);
        this.parts.on('main').quad(at(b, u, 0.94), at(a, u, 0.94), at(a, u), at(b, u), trim);
        this.parts
          .on('main')
          .quad(at(a, u, 0.94), at(b, u, 0.94), at(b, deep, 0.94), at(a, deep, 0.94), tint);
        const middle: V3 = [from[0] + ux * deep, base, from[1] + uz * deep];
        this.parts
          .on(solid ? 'metal' : 'main')
          .quad(middle, at(b, deep, 0.94), at(a, deep, 0.94), middle, solid ?? tint);
        if (solid) continue;
        const pane = flip ? deep + 0.06 : deep - 0.06;
        const foot = (p: V3): V3 => [p[0], base, p[2]];
        const [p, q] = [at(a, pane, 0.66), at(b, pane, 0.66)];
        this.parts
          .on('pane')
          .quad(
            foot(p),
            foot(q),
            q,
            p,
            glazing,
            [Math.cos((a / steps) * Math.PI) * half + 400, 0],
            [1, 4 / rise],
          );
      }
    }
  }

  /** A thin roof whose height follows the place, so it can sweep up at one end. */
  sheet(
    outline: readonly Point[],
    height: (x: number, z: number) => number,
    thickness = 0.4,
    tint = WHITE,
  ): void {
    const at = ([x, z]: Point, drop: number): V3 => [x, height(x, z) - drop, z];
    const roof = this.parts.on('main');
    const normal: V3 = [0, 1, 0];
    const fan = Array.from({ length: outline.length - 2 }, (_, i) => [0, i + 1, i + 2]);
    roof.polygon(
      outline.map((p) => at(p, 0)),
      fan.flat(),
      normal,
      tint,
    );
    roof.polygon(
      outline.map((p) => at(p, thickness)),
      fan.flatMap(([a, b, c]) => [a, c, b]),
      [0, -1, 0],
      tint,
    );
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length];
      roof.quad(at(a, thickness), at(b, thickness), at(b, 0), at(a, 0), tint);
    });
  }

  /** A level hoop of steel. */
  ring(x: number, z: number, radius: number, y: number, size: number): void {
    const [outer, inner] = [
      circle(x, z, radius + size / 2, 40),
      circle(x, z, radius - size / 2, 40),
    ];
    this.prism(outer, y, y + size, 'main', STEEL, {});
    this.prism(inner.slice().reverse(), y, y + size, 'main', STEEL, {});
    outer.forEach((a, i) => {
      const j = (i + 1) % outer.length;
      const lift = ([px, pz]: Point): V3 => [px, y + size, pz];
      this.parts.on('main').quad(lift(a), lift(outer[j]), lift(inner[j]), lift(inner[i]), STEEL);
    });
  }

  /** Posts and a beam around an outline, open to the air. */
  loggia(
    outline: readonly Point[],
    low: number,
    high: number,
    tint: THREE.Color,
    spacing = 4.4,
    channel: BuildingChannel = 'precast',
  ): void {
    const main = this.parts.on(channel);
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      const length = Math.hypot(bx - ax, bz - az);
      const turn = Math.atan2(-(bz - az), bx - ax);
      const posts = Math.max(1, Math.round(length / spacing));
      for (let k = 0; k < posts; k += 1) {
        const t = k / posts;
        main.box(
          [ax + (bx - ax) * t, low, az + (bz - az) * t],
          [0.62, high - low, 0.62],
          turn,
          tint,
        );
      }
      main.box([(ax + bx) / 2, high - 0.75, (az + bz) / 2], [length + 0.6, 0.75, 0.6], turn, tint, {
        bottom: true,
      });
    });
  }

  /** A bent steel tube between two points, rising to `rise` above their height. */
  arch(from: Point, to: Point, y: number, rise: number, size: number, tint = STEEL): void {
    const steps = 18;
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    const span = Math.hypot(dx, dz);
    const [ux, uz] = [dx / span, dz / span];
    const at = (i: number, radial: number, side: number): V3 => {
      const angle = Math.PI - (i / steps) * Math.PI;
      const u = span / 2 + Math.cos(angle) * (span / 2 + radial);
      return [
        from[0] + ux * u - uz * side,
        y + Math.sin(angle) * (rise + radial),
        from[1] + uz * u + ux * side,
      ];
    };
    const h = size / 2;
    const mesher = this.parts.on('main');
    for (let i = 0; i < steps; i += 1) {
      mesher.quad(at(i, -h, h), at(i + 1, -h, h), at(i + 1, h, h), at(i, h, h), tint);
      mesher.quad(at(i + 1, -h, -h), at(i, -h, -h), at(i, h, -h), at(i + 1, h, -h), tint);
      mesher.quad(at(i, h, h), at(i + 1, h, h), at(i + 1, h, -h), at(i, h, -h), tint);
      mesher.quad(at(i, -h, -h), at(i + 1, -h, -h), at(i + 1, -h, h), at(i, -h, h), tint);
    }
  }

  /** A pitched roof along a line, with a boarded gable at the first end. */
  gable(
    from: Point,
    to: Point,
    half: number,
    base: number,
    rise: number,
    boards: THREE.Color,
    slate: THREE.Color,
    trim: THREE.Color,
  ): void {
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [ux, uz] = [(to[0] - from[0]) / span, (to[1] - from[1]) / span];
    const at = (u: number, v: number, y: number): V3 => [
      from[0] + ux * u - uz * v,
      base + y,
      from[1] + uz * u + ux * v,
    ];
    const over = half + 0.5;
    const drop = (-0.5 * rise) / half;
    for (const side of [1, -1]) {
      const slope = [
        at(-0.5, side * over, drop),
        at(span, side * over, drop),
        at(span, 0, rise),
        at(-0.5, 0, rise),
      ] as const;
      const [a, b, c, d] = side > 0 ? [slope[1], slope[0], slope[3], slope[2]] : slope;
      this.parts.on('shingle').quad(a, b, c, d, slate);
      this.parts.on('shingle').quad(b, a, d, c, slate);
      // The white board along the edge of the roof.
      const lower = (p: V3): V3 => [p[0], p[1] - 0.32, p[2]];
      const [low, high] = [at(-0.52, side * over, drop), at(-0.52, 0, rise)];
      const [p, q] = side > 0 ? [high, low] : [low, high];
      this.parts.on('main').quad(lower(q), lower(p), p, q, trim);
      this.parts.on('main').quad(lower(p), lower(q), q, p, trim);
    }
    const [l, r, top] = [at(0, half, 0), at(0, -half, 0), at(0, 0, rise)];
    this.parts.on('siding').quad(l, r, top, top, boards);
    this.parts.on('siding').quad(r, l, top, top, boards);
  }

  /** Four slopes that meet in a point. */
  cap(outline: readonly Point[], y: number, rise: number, tint: THREE.Color): void {
    const x = outline.reduce((sum, p) => sum + p[0], 0) / outline.length;
    const z = outline.reduce((sum, p) => sum + p[1], 0) / outline.length;
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length];
      const tip: V3 = [x, y + rise, z];
      this.parts.on('shingle').quad([a[0], y, a[1]], [b[0], y, b[1]], tip, tip, tint);
    });
  }

  /** A round clock face on a wall, at ten past ten. */
  dial(at: Point, y: number, radius: number, turn: number, tint: THREE.Color): void {
    const [ux, uz] = [Math.cos(turn), -Math.sin(turn)];
    const point = (angle: number, r: number, out: number): V3 => [
      at[0] + ux * Math.sin(angle) * r + uz * out,
      y + Math.cos(angle) * r,
      at[1] + uz * Math.sin(angle) * r - ux * out,
    ];
    const main = this.parts.on('main');
    const dark = new THREE.Color('#24282b');
    const disc = (r: number, out: number, colour: THREE.Color): void => {
      for (let i = 0; i < 24; i += 1) {
        const [a, b] = [(i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2];
        const hub = point(0, 0, out);
        main.quad(hub, point(a, r, out), point(b, r, out), hub, colour);
        main.quad(hub, point(b, r, out), point(a, r, out), hub, colour);
      }
    };
    disc(radius, 0.05, dark);
    disc(radius * 0.92, 0.08, tint);
    const mark = (angle: number, from: number, to: number, wide: number): void => {
      const [a, b] = [point(angle, from, 0.11), point(angle, to, 0.11)];
      const side: V3 = [ux * Math.cos(angle) * wide, -Math.sin(angle) * wide, uz * Math.cos(angle) * wide]; // prettier-ignore
      const move = (p: V3, k: number): V3 => [p[0] + side[0] * k, p[1] + side[1] * k, p[2] + side[2] * k]; // prettier-ignore
      main.quad(move(a, -1), move(a, 1), move(b, 1), move(b, -1), dark);
      main.quad(move(a, 1), move(a, -1), move(b, -1), move(b, 1), dark);
    };
    for (let hour = 0; hour < 12; hour += 1)
      mark((hour / 6) * Math.PI, radius * 0.72, radius * 0.86, radius * 0.035);
    mark(-Math.PI / 3 + 0.09, 0, radius * 0.48, radius * 0.05);
    mark(Math.PI / 3, 0, radius * 0.72, radius * 0.035);
  }

  /** A thin square bar between two points of different height. */
  strut(from: Point, to: Point, low: number, high: number, size: number, tint = WHITE): void {
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    const span = Math.hypot(dx, dz);
    const [sx, sz] = [(-dz / span) * size, (dx / span) * size];
    const [a, b]: V3[] = [
      [from[0], low, from[1]],
      [to[0], high, to[1]],
    ];
    const main = this.parts.on('main');
    const up = size;
    for (const [px, py, pz, qx, qy, qz] of [
      [sx, up, sz, sx, -up, sz],
      [-sx, -up, -sz, -sx, up, -sz],
      [-sx, up, -sz, sx, up, sz],
      [sx, -up, sz, -sx, -up, -sz],
    ])
      main.quad(
        [a[0] + qx, a[1] + qy, a[2] + qz],
        [b[0] + qx, b[1] + qy, b[2] + qz],
        [b[0] + px, b[1] + py, b[2] + pz],
        [a[0] + px, a[1] + py, a[2] + pz],
        tint,
      );
  }

  /** Plant room behind louvres. */
  plant(x: number, z: number, w: number, d: number, height: number, turn = 0): void {
    const { top, detailed } = this.shell;
    this.prism(rectangle(x, z, w, d, turn), top - 0.8, top + height, 'panel', ROOFING);
    if (!detailed) return;
    for (let y = top + 0.3; y < top + height - 0.3; y += 0.34)
      this.plate(rectangle(x, z, w + 0.24, d + 0.24, turn), y, 0.07, STEEL);
  }

  /** One wedge of roof that climbs from `low` at the back to `high` at the front edge. */
  tilted(
    front: readonly [Point, Point],
    back: readonly [Point, Point],
    high: number,
    low: number,
  ): void {
    const [a, b] = front;
    const [d, c] = back;
    const lift = ([x, z]: Point, y: number): V3 => [x, y, z];
    const { glazing } = this.shell;
    const foot = this.shell.top - 0.7;
    const roof = this.parts.on('metal');
    roof.quad(lift(a, high), lift(b, high), lift(c, low), lift(d, low), WHITE);
    roof.quad(
      lift(d, low - 0.3),
      lift(c, low - 0.3),
      lift(b, high - 0.3),
      lift(a, high - 0.3),
      WHITE,
    );
    const edge = this.parts.on('main');
    edge.quad(lift(a, high - 0.3), lift(b, high - 0.3), lift(b, high), lift(a, high), WHITE);
    edge.quad(lift(b, high - 0.3), lift(c, low - 0.3), lift(c, low), lift(b, high), WHITE);
    edge.quad(lift(d, low - 0.3), lift(a, high - 0.3), lift(a, high), lift(d, low), WHITE);
    // Glass under the raised edge, set back from it.
    const inset = (p: Point, q: Point): Point => {
      const run = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) * 1.6) / run, p[1] + ((q[1] - p[1]) * 1.6) / run];
    };
    const [e, f] = [inset(a, d), inset(b, c)];
    const pane = this.parts.on('pane');
    const sill = high - 0.3 - ((high - low) * 1.6) / Math.hypot(d[0] - a[0], d[1] - a[1]);
    pane.quad(
      lift(e, foot),
      lift(f, foot),
      lift(f, sill),
      lift(e, sill),
      glazing,
      [0, 0],
      [1, 4 / (sill - foot)],
    );
    const cheek = this.parts.on('panel');
    cheek.quad(lift(d, foot), lift(e, foot), lift(e, sill), lift(d, low - 0.3), WHITE);
    cheek.quad(lift(f, foot), lift(c, foot), lift(c, low - 0.3), lift(f, sill), WHITE);
  }
}

/** A floor that reaches out over the ground along part of the outline, with a glass rail. */
function terrace(
  mason: Mason,
  parts: BuildingParts,
  ring: Point[],
  y: number,
  depth: number,
): void {
  const { shell } = mason;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    const [a, b] = [ring[i], ring[i + 1]];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (run < 0.3) continue;
    const turn = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const [nx, nz] = [(b[1] - a[1]) / run, -(b[0] - a[0]) / run];
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const at = (out: number): Point => [mx + nx * out, mz + nz * out];
    mason.plate(
      rectangle(...at(depth / 2 - 0.4), run + 0.9, depth + 0.8, turn),
      y - 0.4,
      0.4,
      shell.trim,
    );
    const rail = at(depth - 0.12);
    parts.on('glass').box([rail[0], y, rail[1]], [run + 0.7, 1, 0.03], turn, shell.glazing);
    parts.on('main').box([rail[0], y + 1, rail[1]], [run + 0.8, 0.06, 0.08], turn, shell.frame);
  }
}

type Extra = (mason: Mason, building: Building, parts: BuildingParts, ground: Ground) => void;
type Ground = (x: number, z: number) => number;

const village: Extra = (mason, { ring }) => {
  const { eaves, top, trim } = mason.shell;
  // The corner furthest from the middle carries the turret, set in far enough to stand on the roof.
  const [cx, cz] = ring.reduce(
    ([x, z], point) => [x + point[0] / ring.length, z + point[1] / ring.length],
    [0, 0],
  );
  const far = ring.reduce((best, point) =>
    Math.hypot(point[0] - cx, point[1] - cz) > Math.hypot(best[0] - cx, best[1] - cz)
      ? point
      : best,
  );
  const reach = Math.hypot(far[0] - cx, far[1] - cz);
  const inset = 4.6 / reach;
  const [x, z] = [far[0] + (cx - far[0]) * inset, far[1] + (cz - far[1]) * inset];
  mason.prism(circle(x, z, 3, 20), eaves - 0.4, top + 0.6, 'precast', trim, {});
  mason.lantern(circle(x, z, 2.9, 12), top + 0.6, top + 2.6);
  mason.plate(circle(x, z, 4.7, 28), top + 2.6, 0.3);
};

const EXTRAS: Record<string, Extra> = {
  'kennesaw/kennesaw-hall': (mason, { base }) => {
    const sand = new THREE.Color('#e6cfae');
    const slate = new THREE.Color('#4b5056');
    const [low, high] = [base + 15.4, base + 20];
    const [x, z] = [223.8, -4.6];
    mason.loggia(rectangle(x, z, 44.6, 22.8), low, high, sand);
    // The rooms behind it stand back at the corners.
    mason.lantern(rectangle(x, z, 40, 17.2), low, high - 0.3, 2.2);
    mason.plate(rectangle(x, z, 40.6, 17.8), high - 0.4, 0.4, sand);
    mason.barrel([200.6, z], [245.6, z], 8.4, high, 5.3, slate);
    // The middle bay stands forward and carries the balcony.
    for (const side of [-5.2, 5.2])
      mason.prism(rectangle(200.7, z + side, 1.3, 1), base - 0.6, high + 0.2, 'precast', sand, {
        top: sand,
      });
    mason.prism(rectangle(200.6, z, 1.4, 11.4), base + 13.6, base + 15.9, 'precast', sand, {
      top: sand,
      bottom: true,
    });
    mason.lantern(rectangle(200.75, z, 0.7, 9.4), base + 4.2, base + 13.6, 3.1);
    mason.lantern(rectangle(200.9, z, 0.7, 9.4), base + 15.9, high + 0.4, 1.9);
    mason.plant(214, -62, 16, 26, -7.5);
  },
  'kennesaw/bagwell-education-building': (mason, { base, ring }) => {
    // Rows of metal blades that shade the glass.
    const front = ring.slice(2, 8);
    const [x, z] = [167.2, -103];
    const wide = (reach: number): Point[] =>
      front.map(([px, pz]) => {
        const far = Math.hypot(px - x, pz - z);
        return [px + ((px - x) / far) * reach, pz + ((pz - z) / far) * reach];
      });
    for (const floor of [1, 2, 3])
      for (const rise of [2.3, 2.75, 3.2]) {
        const y = base + floor * 4.02 + rise;
        const outer = wide(0.95);
        const inner = wide(0.5);
        for (let i = 0; i + 1 < front.length; i += 1)
          mason.plate([inner[i + 1], inner[i], outer[i], outer[i + 1]], y, 0.07, STEEL);
      }
    mason.plate(circle(166.6, -101.6, 8.6, 40), base + 17.05, 0.4);
  },
  'kennesaw/burruss-building': (mason, { base }) => {
    const slate = new THREE.Color('#8d9498');
    mason.barrel([68.6, -123.6], [114.2, -123.4], 4.7, base + 16.6, 3.4, slate);
    mason.plant(91, -146, 16, 8, -2.4);
  },
  'kennesaw/social-sciences-building': (mason, { base }, parts) => {
    const { eaves, top, glazing } = mason.shell;
    mason.lantern(rectangle(-238.4, -89.6, 9.2, 5.2), eaves - 0.2, top + 2.4);
    mason.plate(rectangle(-237.4, -89.6, 14.4, 9.2), top + 2.4, 0.32);
    mason.plant(-256, -62, 26, 18, 3);
    // The long box window that stands out of the east wall.
    const [low, high] = [base + 8.4, base + 12.2];
    const pale = new THREE.Color('#d5d9da');
    const [x, z] = [-223, -63];
    mason.plate(rectangle(x, z, 1.6, 20.6), low - 0.35, 0.35, pale);
    mason.plate(rectangle(x, z, 1.6, 20.6), high, 0.35, pale);
    for (const side of [-10.1, 10.1])
      mason.prism(rectangle(x, z + side, 1.6, 0.35), low, high, 'main', pale);
    mason.lantern(rectangle(x - 0.1, z, 1.2, 19.8), low, high, 1.6);
    parts.on('glow').box([x, high - 0.1, z], [0.1, 0.05, 18], 0, glazing);
  },
  'kennesaw/academic-learning-center': (mason) => {
    const { top } = mason.shell;
    mason.lantern(rectangle(-4, -128, 24, 9), top - 0.8, top + 2.6);
    mason.plate(rectangle(-4, -128, 24.8, 9.8), top + 2.6, 0.35, new THREE.Color('#3b3f42'));
    mason.plant(-24, -150, 26, 16, 2.6);
  },
  'kennesaw/the-commons': (mason, { ring, base }, parts, ground) => {
    const { trim } = mason.shell;
    const roofing = new THREE.Color('#8b8f90');
    terrace(mason, parts, ring.slice(14, 29), base + 5.2, 2.6);
    const [x, z] = [60.5, -201.6];
    const eave = base + 11.6;
    // The eave sweeps out over the columns, and a steel ring crowns the drum.
    mason.plate(circle(x, z, 11.4, 40), eave, 0.5, trim);
    mason.prism(circle(x, z, 7.6, 36), eave + 0.5, eave + 2, 'precast', trim, { top: roofing });
    for (const y of [2.6, 3.4]) mason.ring(x, z, 8.1, eave + y, 0.09);
    for (let i = 0; i < 20; i += 1) {
      const angle = (i / 20) * Math.PI * 2;
      parts
        .on('main')
        .box(
          [x + Math.sin(angle) * 8.1, eave + 0.5, z + Math.cos(angle) * 8.1],
          [0.09, 2.95, 0.09],
          angle,
          STEEL,
        );
    }
    for (const degrees of [198, 220, 243, 266, 288]) {
      const angle = (degrees / 180) * Math.PI;
      const [px, pz] = [x + Math.sin(angle) * 10.1, z + Math.cos(angle) * 10.1];
      mason.prism(circle(px, pz, 0.42, 14), ground(px, pz) - 0.3, eave, 'precast', trim, {});
    }
    mason.plate(circle(x, z, 10.7, 40), base + 5, 0.55, trim);
  },
  'kennesaw/prillaman-health-sciences': (mason, { base }, parts, ground) => {
    const { trim } = mason.shell;
    // The deep roof over the brick box, carried by round columns at its corner.
    mason.plate(rectangle(92, -265, 33, 34), base + 12.5, 0.5, trim);
    for (const [px, pz] of [
      [107.4, -249.6],
      [98, -249.4],
      [107.6, -262],
    ])
      mason.prism(circle(px, pz, 0.45, 16), ground(px, pz) - 0.3, base + 12.5, 'precast', trim, {});
    mason.plate(circle(65, -249, 15.6, 44), base + 16.6, 0.45, trim);
    mason.lantern(circle(65, -252, 8, 24), base + 17, base + 20);
    mason.plate(circle(65, -252, 9.6, 36), base + 20, 0.4, trim);
    mason.plant(60, -300, 18, 30, 1.6);
    parts.on('metal').box([60, base + 19, -352], [16, 2.2, 12], 0.3, trim);
  },
  'marietta/atrium-building': (mason, { base }) => {
    const { tint, trim } = mason.shell;
    // Open tops: brick piers and beams against the sky.
    const crown = (x: number, z: number, w: number, d: number, y: number, rise: number): void => {
      mason.loggia(rectangle(x, z, w, d), y - 0.4, y + rise, tint, 2.4, 'brick');
      mason.plate(rectangle(x, z, w + 0.8, 0.9), y + rise, 0.2, trim);
      for (const side of [-1, 1]) {
        mason.plate(rectangle(x, z + (side * d) / 2, w + 0.8, 0.8), y + rise, 0.22, trim);
        mason.plate(rectangle(x + (side * w) / 2, z, 0.8, d + 0.8), y + rise, 0.22, trim);
      }
    };
    crown(43, 3.7, 6.6, 9.4, base + 15.4, 2.8);
    crown(41.9, 31, 6.6, 8.8, base + 12.4, 2.8);
    crown(13.2, 3.7, 6.8, 10, base + 12.4, 2.6);
    crown(13, 30.6, 7, 9.4, base + 12.4, 2.6);
    // The hall the building is named after, and a square porch at its door.
    mason.lantern(rectangle(28, 17.3, 15, 14), base + 11.8, base + 14.6);
    mason.plate(rectangle(28, 17.3, 16.4, 15.4), base + 14.6, 0.4, trim);
    mason.prism(rectangle(44.6, 17.4, 2.6, 5.6), base + 3.4, base + 5, 'brick', tint, {
      top: trim,
      bottom: true,
    });
    for (const side of [-2.5, 2.5])
      mason.prism(
        rectangle(45.3, 17.4 + side, 1.1, 0.7),
        base - 0.6,
        base + 3.4,
        'brick',
        tint,
        {},
      );
  },
  'marietta/wilson-student-center': (mason, { base }) => {
    // The curved gable over the porch, square to the north-west wall.
    const [ux, uz] = [-0.53, -0.848];
    const [x, z] = [-20.4, -341];
    const at = (out: number): Point => [x + ux * out, z + uz * out];
    mason.barrel(at(4.2), at(-16), 16.5, base + 4.4, 4.8, WHITE, WHITE);
    for (const side of [-15.6, 15.6]) {
      const [px, pz] = [x + ux * 3.4 - uz * side, z + uz * 3.4 + ux * side];
      mason.prism(
        rectangle(px, pz, 1.5, 1.5, Math.atan2(ux, uz)),
        base - 0.8,
        base + 4.4,
        'brick',
        mason.shell.tint,
        {},
      );
    }
    const lintel = at(3.5);
    mason.prism(
      rectangle(...lintel, 32.6, 0.8, Math.atan2(ux, uz)),
      base + 3.5,
      base + 4.5,
      'brick',
      mason.shell.tint,
      { bottom: true },
    );
  },
  'marietta/engineering-technology-center': (mason, { base, ring }) => {
    const pale = mason.shell.trim;
    // The white frame: a deep edge above and below the glass.
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length];
      const run = Math.hypot(bx - ax, bz - az);
      if (run < 6) return;
      const turn = Math.atan2(-(bz - az), bx - ax);
      const [nx, nz] = [(bz - az) / run, -(bx - ax) / run];
      const [mx, mz] = [(ax + bx) / 2 + nx * 0.5, (az + bz) / 2 + nz * 0.5];
      mason.plate(rectangle(mx, mz, run + 1.6, 1.6, turn), base + 7.3, 0.7, pale);
    });
    mason.plant(-200, -64, 30, 14, 2.2);
  },
  'marietta/howell-hall': (mason, { base }, parts, ground) => {
    const cream = mason.shell.trim;
    // Pierced screens on both sides of the door, under a flat slab.
    const turn = 0.316;
    const [ux, uz] = [Math.cos(turn), -Math.sin(turn)];
    const [x, z] = [152.3, -21.2];
    mason.plate(rectangle(x + 0.4, z + 1.2, 13, 3.4, turn), base + 3.2, 0.35, cream);
    for (const side of [-1, 1])
      for (let i = 0; i < 9; i += 1) {
        const u = side * (2.5 + i * 0.45);
        const [px, pz] = [x + 0.5 + ux * u, z + 1.6 + uz * u];
        parts
          .on('precast')
          .box(
            [px, ground(px, pz) - 0.2, pz],
            [0.16, base + 3.3 - ground(px, pz), 0.3],
            turn,
            cream,
          );
        if (i < 8)
          for (let k = 0; k < 7; k += 1)
            parts
              .on('precast')
              .box(
                [
                  px + ux * side * 0.22,
                  base + 0.3 + k * 0.42 + (i % 2) * 0.2,
                  pz + uz * side * 0.22,
                ],
                [0.32, 0.1, 0.24],
                turn,
                cream,
              );
      }
  },
  'marietta/johnson-library': (mason, { base }) => {
    // The white beam over the recessed entrance.
    const turn = Math.atan2(0.849, -0.529);
    mason.plate(rectangle(54.4, -168.7, 24, 3.6, turn), base + 3.3, 0.9, WHITE);
  },
  'marietta/stingers': (mason, { base, ring }) => {
    // The roof climbs towards the glass corner and sails past it.
    const tip = ring[2];
    const tail = [(ring[4][0] + ring[1][0]) / 2, (ring[4][1] + ring[1][1]) / 2] as const;
    const run = Math.hypot(tip[0] - tail[0], tip[1] - tail[1]);
    const along = (x: number, z: number): number =>
      ((x - tail[0]) * (tip[0] - tail[0]) + (z - tail[1]) * (tip[1] - tail[1])) / run / run;
    const [cx, cz] = [(ring[1][0] + ring[3][0]) / 2, (ring[1][1] + ring[3][1]) / 2];
    const corners = [ring[4], ring[3], ring[2], ring[1]].map(([x, z]): Point => {
      const far = Math.hypot(x - cx, z - cz);
      return [cx + ((x - cx) * (far + 2)) / far, cz + ((z - cz) * (far + 2)) / far];
    });
    mason.sheet(corners, (x, z) => base + 8.4 + along(x, z) * 2.4, 0.5);
    mason.plate(rectangle(-139.6, 35.6, 5, 5, 0.9), base + 3.1, 0.14, STEEL);
  },
  'kennesaw/science-building': (mason, { base }) => {
    // Curved canopies, one above the other, in the corner between the two wings.
    const [x, z] = [-100, 229.5];
    const pale = mason.shell.trim;
    for (const [radius, y] of [
      [10.4, 3.4],
      [8, 6.2],
      [6.4, 8],
    ])
      mason.plate(circle(x, z, radius, 44), base + y, 0.75, pale);
    mason.lantern(circle(x, z, 6.6, 28), base + 4.1, base + 6.2);
    mason.plant(-140, 245, 18, 34, 2.4);
    mason.plant(-111, 218, 9, 26, 2);
  },
  'kennesaw/science-laboratory': (mason, { base }) => {
    // Rows of metal blades in front of the glass beside the pond court.
    const [x, z] = [-107.9, 262.6];
    for (let y = 3.6; y < 18.6; y += 0.62)
      mason.plate(rectangle(x, z, 0.5, 23.2), base + y, 0.05, STEEL);
    for (const side of [-11, -5.5, 0, 5.5, 11])
      mason.prism(rectangle(x - 0.1, z + side, 0.14, 0.14), base + 3.2, base + 19, 'main', STEEL);
    mason.plant(-120, 286, 40, 12, 2.6);
  },
  'kennesaw/visual-arts-building': (mason, { base, ring }, parts, ground) => {
    // The porch on steel posts that runs along the front from the glass.
    const dark = new THREE.Color('#5a6166');
    const [a, b] = [ring[7], ring[6]];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
    const turn = Math.atan2(-uz, ux);
    // Out of the wall is away from the middle of the building.
    const at = (u: number, out: number): Point => [
      a[0] + ux * u + uz * out,
      a[1] + uz * u - ux * out,
    ];
    mason.plate(rectangle(...at(19, 1.4), 17, 2.8, turn), base + 3.7, 0.22, dark);
    for (let u = 11; u <= 27; u += 4) {
      const [x, z] = at(u, 2.6);
      parts
        .on('main')
        .box([x, ground(x, z) - 0.2, z], [0.2, base + 3.9 - ground(x, z), 0.2], turn, dark);
    }
  },
  'kennesaw/convocation-center': (mason, { base }) => {
    const [x, z] = [184, 148.6];
    // Glass above the low walls, then the roof that climbs towards the lawn.
    mason.lantern(rectangle(x, z, 11.4, 13.6), base + 9.2, base + 14.6, 2.3);
    mason.sheet(
      [
        [175, 137],
        [174, 160.6],
        [251, 161],
        [251, 105],
        [185, 105],
        [185, 137],
      ],
      (px) => base + 14.4 + Math.max(0, 196 - px) * 0.075,
      0.7,
    );
    mason.prism(rectangle(177.6, 153, 1.6, 2.4), base - 0.8, base + 11, 'stone', new THREE.Color('#b9a68e')); // prettier-ignore
    for (const side of [-7, 7])
      mason.prism(rectangle(178, z + side, 0.9, 0.9), base - 0.6, base + 14.8, 'panel', WHITE);
  },
  'kennesaw/austin-residence-complex-town-hall': (mason, { base, ring }) => {
    // The gable over the door, its clock, and the steeple.
    const [a, b] = [ring[7], ring[8]];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
    const turn = Math.atan2(-uz, ux);
    const at = (u: number, out: number): Point => [
      a[0] + ux * u + uz * out,
      a[1] + uz * u - ux * out,
    ];
    const { tint, trim } = mason.shell;
    const slate = new THREE.Color('#5d6066');
    const eaves = base + 5.6;
    mason.gable(at(run / 2, 0.35), at(run / 2, -9), run / 2, eaves, 4.6, tint, slate, trim);
    const [cx, cz] = at(run / 2, -1.2);
    mason.prism(rectangle(cx, cz, 2.6, 2.6, turn), eaves, eaves + 7, 'siding', tint, {});
    mason.plate(rectangle(cx, cz, 3.1, 3.1, turn), eaves + 6.9, 0.25, trim);
    mason.prism(rectangle(cx, cz, 2.2, 2.2, turn), eaves + 7.1, eaves + 9, 'siding', tint, {});
    mason.cap(rectangle(cx, cz, 2.8, 2.8, turn), eaves + 9, 2.1, slate);
    mason.dial(at(run / 2, 0.42), eaves + 1.9, 0.95, turn, trim);
  },
  'marietta/academic-building': (mason, { base, door }, parts, ground) => {
    // The canopy of steel struts on two round columns.
    const [nx, nz] = [door.nx, door.nz];
    const turn = Math.atan2(nx, nz);
    const at = (out: number, side: number): Point => [
      door.x + nx * out + nz * side,
      door.z + nz * out - nx * side,
    ];
    const [low, high] = [base + 3.5, base + 4.7];
    for (const side of [-4.4, 4.4]) {
      const [x, z] = at(3.4, side);
      mason.prism(circle(x, z, 0.32, 16), ground(x, z) - 0.3, low + 0.1, 'main', WHITE, {});
    }
    const main = parts.on('main');
    const [cx, cz] = at(2, 0);
    parts.on('glass').box([cx, high + 0.05, cz], [10, 0.05, 4.2], turn, mason.shell.glazing);
    for (const out of [0.2, 2, 3.8]) {
      const [x, z] = at(out, 0);
      for (const y of [low, high]) main.box([x, y, z], [10, 0.09, 0.09], turn, WHITE);
      for (let i = 0; i < 8; i += 1) {
        const [px, pz] = at(out, -4.4 + i * 1.257);
        mason.strut(
          at(out, -5 + i * 1.25 + (i % 2) * 1.25),
          at(out, -5 + i * 1.25 + ((i + 1) % 2) * 1.25),
          low,
          high,
          0.07,
        );
        main.box([px, high, pz], [0.07, 0.07, 0.07], turn, WHITE);
      }
    }
    for (let i = 0; i <= 8; i += 1) {
      const [x, z] = at(2, -5 + i * 1.25);
      main.box([x, high, z], [0.08, 0.08, 3.7], turn, WHITE);
    }
  },
  'kennesaw/carmichael-student-center': (mason, { base }, parts, ground) => {
    const { eaves, top, trim } = mason.shell;
    // The gate on the lawn side: cream columns either side of a recess, joined by two arches.
    for (const [x, z] of GATE_COLUMNS.kennesaw) {
      const y = Math.min(base, ground(x, z)) - 0.3;
      mason.prism(rectangle(x, z, 2.4, 1.3), y, top + 1.2, 'precast', trim);
      mason.plate(rectangle(x, z, 2.9, 1.8), top + 1.2, 0.4, trim);
      mason.prism(rectangle(x, z, 2.7, 1.6), y, base + 1.1, 'stone', trim, { top: trim });
    }
    for (const x of [-6, -4.4]) {
      mason.arch([x, -42.6], [x, -29.3], eaves - 0.6, 5.6, 0.42);
      mason.arch([x, -41.2], [x, -30.7], eaves - 0.6, 4.4, 0.22);
      parts.on('main').box([x, eaves - 0.8, -36], [0.3, 0.35, 12], 0, STEEL, { bottom: true });
    }
    for (let i = 1; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI;
      parts
        .on('main')
        .box(
          [-5.2, eaves - 0.7 + Math.sin(angle) * 5.6, -36 + Math.cos(angle) * 6.6],
          [1.7, 0.16, 0.16],
          0,
          STEEL,
          { bottom: true },
        );
    }
    // The round tower at the north end.
    mason.prism(
      circle(-26.9, -98.4, 5.6, 28),
      eaves - 0.5,
      top + 2.2,
      'brick-tan',
      mason.shell.tint,
      {},
    );
    mason.lantern(circle(-26.9, -98.4, 5.4, 20), top + 2.2, top + 4.4);
    mason.plate(circle(-26.9, -98.4, 7.4, 36), top + 4.4, 0.4);
    mason.vault(-24, -82, 18, 9.5, top - 0.5, 4.2);
  },
  'kennesaw/siegel-recreation-center': (mason) => {
    const { top } = mason.shell;
    for (const [z0, z1] of [
      [85, 100.6],
      [101.8, 117.8],
      [119, 134.8],
      [142, 168],
    ])
      mason.tilted(
        [
          [40.2, z0],
          [40.2, z1],
        ],
        [
          [66, z0],
          [66, z1],
        ],
        top + 4,
        top + 0.6,
      );
    mason.vault(98, 96, 214, 20, top - 0.6, 5);
  },
  'kennesaw/university-village-tower': village,
};

/** Towers, vaults, gates, and lanterns that one building has and no other. */
export function addMonuments(
  building: Building,
  parts: BuildingParts,
  ground: Ground,
  shell: Shell,
): void {
  EXTRAS[`${building.campus}/${building.id}`]?.(new Mason(parts, shell), building, parts, ground);
}
