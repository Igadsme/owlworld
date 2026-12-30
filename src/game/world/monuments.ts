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
  'kennesaw/kennesaw-hall': (mason) => {
    const { top } = mason.shell;
    const [x, z] = [195.6, 15.2];
    mason.plate(circle(x, z, 17.2, 48), top + 0.05, 0.45);
    mason.lantern(circle(x, z, 9, 24), top + 0.5, top + 2.7);
    mason.plate(circle(x, z, 10.4, 36), top + 2.7, 0.3);
    mason.plant(209, -60, 18, 26, 2.8);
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
  'kennesaw/burruss-building': (mason) => {
    const { top, tint, trim } = mason.shell;
    const [x, z] = [91, -115];
    const steps: [number, number, number][] = [
      [15, 13, 2.6],
      [11.5, 10, 2.4],
    ];
    let y = top - 0.9;
    for (const [w, d, rise] of steps) {
      mason.prism(rectangle(x, z, w, d), y, y + rise, 'brick-tan', tint);
      mason.plate(rectangle(x, z, w + 0.6, d + 0.6), y + rise, 0.35, trim);
      y += rise + 0.35;
    }
    mason.lantern(rectangle(x, z, 8, 7), y, y + 2.6);
    mason.plate(rectangle(x, z, 9.6, 8.6), y + 2.6, 0.35, trim);
    mason.plant(91, -140, 16, 10, 2.4);
  },
  'kennesaw/social-sciences-building': (mason) => {
    const { eaves, top } = mason.shell;
    mason.lantern(rectangle(-238.4, -89.6, 9.2, 5.2), eaves - 0.2, top + 2.4);
    mason.plate(rectangle(-238.4, -89.6, 13.4, 9.2), top + 2.4, 0.32);
    mason.plant(-256, -62, 26, 18, 3);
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
  'kennesaw/the-commons': (mason, { ring, base, floors }, parts) => {
    const { eaves, top, trim } = mason.shell;
    const y = base + (eaves - base) / floors;
    terrace(mason, parts, ring.slice(14, 29), y, 2.6);
    mason.prism(rectangle(92, -190, 40, 24), top - 0.8, top + 1.4, 'pane', mason.shell.glazing, {});
    mason.plate(rectangle(92, -190, 43, 27), top + 1.4, 0.4, trim);
  },
  'kennesaw/academic-learning-center': (mason) => {
    const { top, trim } = mason.shell;
    mason.plant(-20, -148, 34, 20, 3.6);
    mason.plate(rectangle(10.2, -136, 4.2, 19), top + 0.1, 0.35, trim);
  },
  'marietta/atrium-building': (mason, { ring }) => {
    const { eaves, top } = mason.shell;
    const [xs, zs] = [ring.map(([x]) => x), ring.map(([, z]) => z)];
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
    mason.vault(x, z0 + 8, z1 - 8, 5, top - 0.5, 3.2);
    mason.lantern(rectangle(x, z0 + (z1 - z0) * 0.44, 17, 15), eaves - 0.3, top + 2.2);
    mason.plate(rectangle(x, z0 + (z1 - z0) * 0.44, 20, 18), top + 2.2, 0.35);
  },
  ...Object.fromEntries(
    ['deck-hall', 'east', 'gate', 'north', 'south', 'tower', 'west'].map((name) => [
      `kennesaw/university-village-${name}`,
      village,
    ]),
  ),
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
