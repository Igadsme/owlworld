import * as THREE from 'three';
import { createRng, hashString } from '../../../shared/core/math';
import { insideRing, ringDistance } from '../../../shared/world/polygon';
import type { Building, Point } from '../../../shared/world/types';
import { MesherSet, type V3 } from '../render/mesher';
import type { SurfaceName } from '../render/textures';
import { designOf, lookOf, wallRun, type Look, type Mass, type WallMode } from './designs';
import { addMonuments, type Shell } from './monuments';
import { hipRoof } from './roofs';
import { fillRing, growRing, orientedBox, signedArea } from './shape';
import { balcony, deckCar, downpipe, porch, portal, type Pen } from './trimmings';

export type BuildingChannel = SurfaceName | 'main' | 'glass' | 'pane' | 'glow';
export type BuildingParts = MesherSet<BuildingChannel>;

const DARK = new THREE.Color('#131516');
/** What the middle of a parking deck looks like from outside. */
const SHADE = new THREE.Color('#2c2d2c');
const FOUNDATION = new THREE.Color('#b9b2a5');

export const DOOR_WIDTH = 3.6;
const REVEAL = 0.2;

/** A stretch of wall: `at(u, y, out)` gives points along it, up it, and out from it. */
export interface Face {
  length: number;
  at: (u: number, y: number, out: number) => V3;
  middle: (u: number) => Point;
}

function faceOf(a: Point, b: Point, sign: number): Face {
  const [from, to] = sign > 0 ? [b, a] : [a, b];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uz] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  // Seen from outside, u runs left to right and the wall faces (-uz, ux).
  return {
    length,
    at: (u, y, out) => [from[0] + ux * u - uz * out, y, from[1] + uz * u + ux * out],
    middle: (u) => [from[0] + ux * u, from[1] + uz * u],
  };
}

/**
 * Exteriors drawn from the mapped footprint, height, and floor count of every building. Openings,
 * materials, and roofs follow its design in `designs.ts`, which says what each one is based on.
 */
class Exterior {
  private readonly rng: () => number;
  private readonly look: Look;
  private readonly wall: THREE.Color;
  private readonly upper: THREE.Color;
  private readonly trim: THREE.Color;
  private readonly frame: THREE.Color;
  private readonly lower: THREE.Color;
  private readonly glazing: THREE.Color;
  private readonly spandrel: THREE.Color;
  /** Moves the rooms behind the windows, so no two buildings show the same ones. */
  private readonly shift: number;
  private readonly ring: Point[];
  private readonly sign: number;
  private readonly top: number;
  private readonly storey: number;
  private readonly pen: Pen;
  /** What the wall being drawn is made of, when it is not the building's own. */
  private made: { surface: SurfaceName; tint: THREE.Color } | null = null;
  /** A house or a hall of residence, with a porch and balconies. */
  private readonly home: boolean;
  /** A university hall without a front of its own. */
  private readonly hall: boolean;

  constructor(
    private readonly building: Building,
    private readonly ground: (x: number, z: number) => number,
    private readonly detailed: boolean,
    readonly parts: BuildingParts,
    private readonly mass?: Mass,
  ) {
    const { base, height, floors } = building;
    this.rng = createRng(hashString(`exterior:${building.id}`));
    this.look = lookOf(building, mass);
    const pick = (from: string[]): THREE.Color =>
      new THREE.Color(from[Math.floor(this.rng() * from.length)]);
    this.wall = pick(this.look.tints);
    this.upper = this.look.upper ? pick(this.look.upper.tints) : this.wall;
    this.lower = this.look.lower ? pick(this.look.lower.tints) : this.wall;
    this.glazing = new THREE.Color(this.look.glazing);
    this.spandrel = this.glazing.clone().multiplyScalar(0.22);
    this.shift = Math.floor(this.rng() * 400) * 3.6;
    this.trim = new THREE.Color(this.look.trim);
    this.frame = new THREE.Color(this.look.frame);
    this.ring = building.ring;
    this.pen = { parts: this.parts, bar: this.bar.bind(this) };
    const design = designOf(building);
    const own = !building.context && design === undefined;
    this.home = design?.home ?? (own && ['residence', 'siding', 'house'].includes(building.style));
    this.hall = own && ['brick', 'brick-glass'].includes(building.style) && height > 5;
    this.sign = signedArea(this.ring);
    this.top = base + height;
    // Pitched roofs take part of the mapped height.
    const eaves = this.look.roof === 'pitched' ? height * (floors > 2 ? 0.86 : 0.72) : height - 0.9;
    this.storey = eaves / floors;
  }

  build(): BuildingParts {
    const { style } = this.building;
    if (style === 'canopy' || style === 'gazebo') this.canopy(style === 'gazebo');
    else if (style === 'deck' && !this.mass) this.deck();
    else if (style === 'grandstand') this.grandstand();
    else {
      this.walls();
      this.roof();
    }
    return this.parts;
  }

  /** What this block lends to the parts that rise above it. */
  get shell(): Shell {
    return {
      eaves: this.building.base + this.building.floors * this.storey,
      top: this.top,
      detailed: this.detailed,
      wall: this.look.wall,
      tint: this.wall,
      trim: this.trim,
      frame: this.frame,
      glazing: this.glazing,
    };
  }

  private wallAt(floor: number): { surface: SurfaceName; tint: THREE.Color } {
    if (this.made) return this.made;
    const { lower, upper, wall } = this.look;
    if (lower && floor < lower.floors) return { surface: lower.wall, tint: this.lower };
    return upper && floor >= upper.from && this.building.floors > upper.from
      ? { surface: upper.wall, tint: this.upper }
      : { surface: wall, tint: this.wall };
  }

  /** Flat rectangle on a face. */
  private panel(
    face: Face,
    channel: BuildingChannel,
    tint: THREE.Color,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    out = 0,
  ): void {
    if (u1 - u0 < 0.005 || y1 - y0 < 0.005) return;
    this.parts
      .on(channel)
      .quad(
        face.at(u0, y0, out),
        face.at(u1, y0, out),
        face.at(u1, y1, out),
        face.at(u0, y1, out),
        tint,
        [u0, y0],
      );
  }

  /** A bar standing proud of the face, drawn without its hidden back. */
  private bar(
    face: Face,
    channel: BuildingChannel,
    tint: THREE.Color,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    back: number,
    front: number,
  ): void {
    const mesher = this.parts.on(channel);
    const at = face.at;
    this.panel(face, channel, tint, u0, u1, y0, y1, front);
    mesher.quad(at(u0, y1, front), at(u1, y1, front), at(u1, y1, back), at(u0, y1, back), tint);
    mesher.quad(at(u0, y0, back), at(u1, y0, back), at(u1, y0, front), at(u0, y0, front), tint);
    mesher.quad(at(u0, y0, back), at(u0, y0, front), at(u0, y1, front), at(u0, y1, back), tint);
    mesher.quad(at(u1, y0, front), at(u1, y0, back), at(u1, y1, back), at(u1, y1, front), tint);
  }

  private walls(): void {
    const { building, look, ring } = this;
    const { base, floors, door, context } = building;
    const hasDoor = (door.nx !== 0 || door.nz !== 0) && !this.mass?.lift;
    const longest = Math.max(
      ...ring.map((point, i) => {
        const next = ring[(i + 1) % ring.length];
        return Math.hypot(next[0] - point[0], next[1] - point[1]);
      }),
    );
    let entrance: { face: Face; u: number } | null = null;
    let nearest = 1.2;
    const faces: { face: Face; low: number; mode: WallMode; made: Exterior['made'] }[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const [, , mode, made] = wallRun(building, i, this.mass);
      if (mode === 'none' || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) return;
      const face = faceOf(a, b, this.sign);
      const steps = Math.max(1, Math.ceil(face.length / 4));
      let low = base;
      for (let k = 0; k <= steps; k += 1)
        low = Math.min(low, this.ground(...face.middle((face.length * k) / steps)));
      faces.push({
        face,
        low: low - 0.4,
        mode,
        made: made ? { surface: made[0], tint: new THREE.Color(made[1]) } : null,
      });
      if (!hasDoor) return;
      const origin = face.middle(0);
      const end = face.middle(face.length);
      const u =
        ((door.x - origin[0]) * (end[0] - origin[0]) +
          (door.z - origin[1]) * (end[1] - origin[1])) /
        face.length;
      const spot = face.middle(Math.min(face.length, Math.max(0, u)));
      const distance = Math.hypot(spot[0] - door.x, spot[1] - door.z);
      const facing =
        (-(end[1] - origin[1]) * door.nx + (end[0] - origin[0]) * door.nz) / face.length;
      if (distance < nearest && facing > 0.7) {
        nearest = distance;
        entrance = { face, u };
      }
    });
    const eaves = base + floors * this.storey;
    for (const { face, low, mode, made } of faces) {
      const { length } = face;
      this.made = made;
      if (!this.mass?.lift)
        this.panel(face, 'concrete', FOUNDATION, 0, length, low, base + 0.12, 0.03);
      const isEntrance = entrance !== null && (entrance as { face: Face }).face === face;
      let sections: [number, number][] = [[0, length]];
      let doorway: [number, number] | null = null;
      if (isEntrance && entrance) {
        const width = Math.min(length, context || building.style === 'house' ? 1.6 : DOOR_WIDTH);
        const u = Math.min(length - width / 2, Math.max(width / 2, (entrance as { u: number }).u));
        doorway = [u - width / 2, u + width / 2];
        sections = [
          [0, doorway[0]],
          [doorway[1], length],
        ];
      }
      // Halls get glass on both sides of the door, as far up as the building goes.
      const flank =
        doorway && this.hall ? Math.min(1.9, doorway[0] - 0.7, length - doorway[1] - 0.7) : 0;
      const tall = flank > 0.9;
      if (doorway && tall) {
        const [a, b] = doorway;
        this.curtain(face, a - flank, a, base, eaves);
        this.curtain(face, b, b + flank, base, eaves);
        sections = [
          [0, a - flank],
          [b + flank, length],
        ];
      }
      for (const [from, to] of sections) this.section(face, from, to, longest, mode);
      if (doorway)
        this.entrance(
          face,
          doorway[0],
          doorway[1],
          eaves,
          tall || mode === 'curtain' || mode === 'bands',
        );
      if (doorway && tall && this.detailed)
        portal(
          this.pen,
          face,
          [doorway[0] - flank, doorway[1] + flank],
          low,
          floors > 1 ? eaves - 0.35 : eaves + 0.3,
          this.shift % 7.2 < 3.6 ? 'precast' : look.wall,
          this.shift % 7.2 < 3.6 ? this.trim : this.wall,
        );
      if (!this.detailed || length < 1 || mode === 'curtain' || mode === 'bands') continue;
      if (this.home || this.hall) this.pipes(face, eaves, low, doorway);
      if (this.hall)
        for (const [from, to] of sections)
          if (to - from > 0.5)
            this.bar(face, 'precast', this.trim, from, to, base + 0.1, base + 0.62, 0, 0.06);
      if (look.bands)
        for (let floor = 1; floor < floors; floor += 1) {
          if (floors > 3 && floor % 2 === 0 && floor !== floors - 1) continue;
          const y = base + floor * this.storey;
          this.bar(face, 'precast', this.trim, 0, length, y - 0.16, y + 0.1, 0, 0.05);
        }
      // A ledge where one material gives way to another.
      for (const change of [look.lower?.floors, look.upper?.from]) {
        if (!change || change >= floors || look.bands) continue;
        const y = base + change * this.storey;
        this.bar(face, 'precast', this.trim, 0, length, y - 0.1, y + 0.08, 0, 0.07);
      }
    }
    this.made = null;
  }

  /** Rain pipes, at the ends of long walls and in between. */
  private pipes(
    face: Face,
    eaves: number,
    low: number,
    doorway: readonly [number, number] | null,
  ): void {
    const { length } = face;
    if (length < 9) return;
    const count = Math.max(1, Math.round(length / 24));
    const tint = this.home ? this.trim : this.frame;
    for (let i = 0; i <= count; i += 1) {
      const u = 0.35 + ((length - 0.7) * i) / count;
      if (i > 0 && i < count && !this.look.piers) continue;
      if (doorway && u > doorway[0] - 3 && u < doorway[1] + 3) continue;
      downpipe(this.pen, face, u, Math.max(low + 0.4, this.building.base - 1.5), eaves, tint);
    }
  }

  /** Glass with a room behind it. Texture coordinates count metres across and quarters of a storey up. */
  private glass(face: Face, u0: number, u1: number, y0: number, y1: number, out: number): void {
    if (u1 - u0 < 0.005 || y1 - y0 < 0.005) return;
    const rise = 4 / this.storey;
    this.parts
      .on('pane')
      .quad(
        face.at(u0, y0, out),
        face.at(u1, y0, out),
        face.at(u1, y1, out),
        face.at(u0, y1, out),
        this.glazing,
        [u0 + this.shift, (y0 - this.building.base) * rise],
        [1, rise],
      );
  }

  private section(face: Face, from: number, to: number, longest: number, mode: WallMode): void {
    const { building, look } = this;
    const { base, floors } = building;
    const width = to - from;
    if (width < 0.01) return;
    const eaves = base + floors * this.storey;
    if (mode === 'curtain') {
      this.curtain(face, from, to, base, eaves);
      return;
    }
    if (mode === 'bands') {
      this.banded(face, from, to);
      return;
    }
    const bays = width < 2.3 || mode === 'blank' ? 0 : Math.max(1, Math.round(width / look.bay));
    // Glass bays run the full height, in the middle of the longer walls.
    const share = width > 9 ? look.curtain : width > 4 && look.curtain > 0.6 ? 1 : 0;
    const glazed = Math.round(bays * share);
    const first = Math.floor((bays - glazed) / 2);
    if (bays === 0) {
      for (let floor = 0; floor < floors; floor += 1) {
        const { surface, tint } = this.wallAt(floor);
        const y = base + floor * this.storey;
        this.panel(face, surface, tint, from, to, y, y + this.storey);
      }
      return;
    }
    const bay = width / bays;
    for (let floor = 0; floor < floors; floor += 1) {
      const y = base + floor * this.storey;
      const { surface, tint } = this.wallAt(floor);
      const strip =
        mode === 'ribbon' && !(floor === 0 && width > 14 && !this.mass?.lift)
          ? { sill: 0.95, height: Math.min(this.mass?.lift ? 2.6 : 1.75, this.storey - 1.6) }
          : look.clerestory && floor === floors - 1
            ? { sill: 0.35, height: this.storey - 0.8 }
            : mode === 'open-ground' && floor === 0
              ? { sill: 0.12, height: Math.min(this.storey - 0.75, 3.1) }
              : null;
      for (let i = 0; i < bays; i += 1) {
        const u0 = from + i * bay;
        const u1 = u0 + bay;
        const [x, z] = face.middle((u0 + u1) / 2);
        const soil = this.ground(x, z);
        if (i >= first && i < first + glazed && soil < base + 1) {
          if (i === first && floor === 0) this.curtain(face, u0, u0 + glazed * bay, base, eaves);
          continue;
        }
        const plain =
          soil > y + (strip?.sill ?? look.window.sill) - 0.1 ||
          (building.context && longest > 30 && this.rng() < 0.3) ||
          (building.style === 'shed' && this.rng() < 0.6);
        if (plain) this.panel(face, surface, tint, u0, u1, y, y + this.storey);
        else if (floor > 0 && this.home && floors > 2 && bays > 5 && i % 5 === 2) {
          const middle = (u0 + u1) / 2;
          this.opening(face, surface, tint, [u0, u1], [middle - 0.95, middle + 0.95], y, 0.04, 2.2);
          if (this.detailed) balcony(this.pen, face, middle, y, Math.min(2.7, bay - 0.1));
        } else if (strip) {
          const [a, b] = [i === 0 ? u0 + 0.5 : u0, i === bays - 1 ? u1 - 0.5 : u1];
          this.opening(face, surface, tint, [u0, u1], [a, b], y, strip.sill, strip.height);
        } else this.window(face, surface, tint, u0, u1, y, i, floor);
      }
    }
    if (!look.piers || !this.detailed || width < 7) return;
    const [low, high] = [base + 0.1, base + floors * this.storey - 0.25];
    for (let i = 0; i <= bays; i += 1) {
      if (glazed > 0 && i > first && i < first + glazed) continue;
      const u = Math.min(to - 0.35, Math.max(from + 0.35, from + i * bay));
      const [x, z] = face.middle(u);
      if (this.ground(x, z) > base + this.storey) continue;
      for (let floor = 0; floor < floors; floor += 1) {
        const { surface, tint } = this.wallAt(floor);
        const y = base + floor * this.storey;
        this.bar(
          face,
          surface,
          tint,
          u - 0.35,
          u + 0.35,
          Math.max(low, y),
          Math.min(high, y + this.storey),
          0,
          0.24,
        );
      }
      this.bar(face, 'precast', this.trim, u - 0.4, u + 0.4, high, high + 0.16, 0, 0.29);
    }
  }

  private window(
    face: Face,
    surface: SurfaceName,
    tint: THREE.Color,
    u0: number,
    u1: number,
    y: number,
    bay: number,
    floor: number,
  ): void {
    const { width, height, sill, kind } = this.look.window;
    const h = Math.min(height, this.storey - sill - 0.35);
    // Small square windows come in pairs that shift from floor to floor.
    const w = Math.min(width, (u1 - u0) * (width > 3 ? 0.86 : 0.72));
    if (kind === 'slot') {
      // Tall slots that step sideways from floor to floor.
      const at = u0 + 0.35 + ((bay * 5 + floor * 3) % 4) * Math.max(0, (u1 - u0 - w - 0.7) / 3);
      this.opening(face, surface, tint, [u0, u1], [at, at + w], y, sill, this.storey - 0.5);
      return;
    }
    const slide = kind === 'square' ? (((bay + floor * 2) % 3) - 1) * (u1 - u0 - w) * 0.24 : 0;
    const middle = (u0 + u1) / 2 + slide;
    this.opening(face, surface, tint, [u0, u1], [middle - w / 2, middle + w / 2], y, sill, h);
  }

  /** One storey of one bay: wall around an opening, and the window set back in it. */
  private opening(
    face: Face,
    surface: SurfaceName,
    tint: THREE.Color,
    [u0, u1]: readonly [number, number],
    [a, b]: readonly [number, number],
    y: number,
    sill: number,
    h: number,
  ): void {
    const w = b - a;
    const [low, high] = [y + sill, y + sill + h];
    const top = y + this.storey;
    if (!this.detailed || h < 0.3) {
      this.panel(face, surface, tint, u0, u1, y, top);
      if (h >= 0.3) this.glass(face, a, b, low, high, 0.03);
      return;
    }
    this.panel(face, surface, tint, u0, u1, y, low);
    this.panel(face, surface, tint, u0, u1, high, top);
    this.panel(face, surface, tint, u0, a, low, high);
    this.panel(face, surface, tint, b, u1, low, high);
    const { at } = face;
    const side = this.parts.on(surface);
    const shaded = tint.clone().multiplyScalar(0.8);
    const [openLeft, openRight] = [a - u0 > 0.01, u1 - b > 0.01];
    if (openLeft)
      side.quad(at(a, low, 0), at(a, low, -REVEAL), at(a, high, -REVEAL), at(a, high, 0), shaded, [
        0,
        low,
      ]);
    if (openRight)
      side.quad(at(b, low, -REVEAL), at(b, low, 0), at(b, high, 0), at(b, high, -REVEAL), shaded, [
        0,
        low,
      ]);
    side.quad(at(a, high, -REVEAL), at(b, high, -REVEAL), at(b, high, 0), at(a, high, 0), shaded, [
      a,
      0,
    ]);
    // A sill that throws rain clear of the wall, and a course of upright bricks over the opening.
    const lip = openLeft ? 0.08 : 0;
    this.bar(
      face,
      'precast',
      this.trim,
      a - lip,
      b + (openRight ? 0.08 : 0),
      low - 0.12,
      low,
      -REVEAL,
      0.07,
    );
    if (surface === 'brick' || surface === 'brick-tan')
      this.soldiers(face, surface, tint, a, b, high);
    else this.bar(face, 'main', this.trim, a - lip, b + lip, high, high + 0.1, 0, 0.03);
    this.glass(face, a, b, low, high, -REVEAL);
    const bar = 0.055;
    const back = -REVEAL + 0.005;
    const strip = (x0: number, x1: number, y0: number, y1: number, deep = 0.06): void =>
      this.bar(face, 'main', this.frame, x0, x1, y0, y1, back, back + deep);
    strip(a, a + bar, low, high);
    strip(b - bar, b, low, high);
    strip(a + bar, b - bar, high - bar, high);
    strip(a + bar, b - bar, low, low + bar);
    const lights = Math.max(1, Math.round(w / 1.25));
    for (let i = 1; i < lights; i += 1) {
      const u = a + (w * i) / lights;
      strip(u - bar / 2, u + bar / 2, low + bar, high - bar);
    }
    if (this.look.roof === 'pitched')
      strip(a + bar, b - bar, (low + high) / 2 - 0.03, (low + high) / 2 + 0.03, 0.08);
    else if (h > 1.7) strip(a + bar, b - bar, high - 0.6, high - 0.55);
  }

  /** Bricks stood on end over an opening: the wall's own picture turned on its side. */
  private soldiers(
    face: Face,
    surface: SurfaceName,
    tint: THREE.Color,
    a: number,
    b: number,
    y: number,
  ): void {
    const { at } = face;
    const [low, high] = [y, y + 0.203];
    this.parts
      .on(surface)
      .quad(
        at(b, low, 0.012),
        at(b, high, 0.012),
        at(a, high, 0.012),
        at(a, low, 0.012),
        tint.clone().multiplyScalar(0.9),
        [0.02, 0.01],
      );
  }

  private curtain(face: Face, u0: number, u1: number, base: number, top: number): void {
    const { floors } = this.building;
    const lift = this.detailed ? -0.08 : 0;
    for (let floor = 0; floor < floors; floor += 1) {
      const y = base + floor * this.storey;
      const ceiling = floor === floors - 1 ? top : y + this.storey;
      const panes = Math.max(1, Math.round((u1 - u0) / 1.5));
      const step = (u1 - u0) / panes;
      this.panel(face, 'glass', this.spandrel, u0, u1, ceiling - 0.7, ceiling, lift);
      this.glass(face, u0, u1, y, ceiling - 0.7, lift);
      if (!this.detailed) continue;
      for (const line of [y + 0.05, y + 2.4, ceiling - 0.7, ceiling - 0.04])
        this.bar(face, 'main', this.frame, u0, u1, line - 0.035, line + 0.035, lift, lift + 0.07);
      for (let i = 0; i <= panes; i += 1) {
        const u = Math.min(u1 - 0.04, Math.max(u0 + 0.04, u0 + i * step));
        this.bar(face, 'main', this.frame, u - 0.032, u + 0.032, y, ceiling, lift, lift + 0.15);
      }
    }
    if (!this.detailed) return;
    const { at } = face;
    const jamb = this.parts.on('main');
    const { frame } = this;
    jamb.quad(at(u0, base, 0.02), at(u0, base, lift), at(u0, top, lift), at(u0, top, 0.02), frame);
    jamb.quad(at(u1, base, lift), at(u1, base, 0.02), at(u1, top, 0.02), at(u1, top, lift), frame);
  }

  /** Storeys of glass between metal bands, each shaded by a thin shelf. */
  private banded(face: Face, u0: number, u1: number): void {
    const { base, floors } = this.building;
    const metal = new THREE.Color('#aeb4b6');
    for (let floor = 0; floor < floors; floor += 1) {
      const y = base + floor * this.storey;
      const sill = floor === 0 ? 0.1 : 0.75;
      const head = this.storey - 0.35;
      this.panel(face, 'panel', metal, u0, u1, y, y + sill, 0.02);
      this.panel(face, 'panel', metal, u0, u1, y + head, y + this.storey, 0.02);
      this.glass(face, u0, u1, y + sill, y + head, this.detailed ? -0.1 : 0);
      if (!this.detailed) continue;
      this.bar(face, 'main', this.frame, u0, u1, y + sill - 0.03, y + sill + 0.04, -0.1, 0.05);
      this.bar(face, 'main', this.frame, u0, u1, y + head - 0.04, y + head + 0.03, -0.1, 0.05);
      if (floor > 0)
        this.bar(face, 'main', this.trim, u0, u1, y + head + 0.03, y + head + 0.09, 0, 0.55);
      const panes = Math.max(1, Math.round((u1 - u0) / 1.4));
      for (let i = 0; i <= panes; i += 1) {
        const u = Math.min(u1 - 0.03, Math.max(u0 + 0.03, u0 + ((u1 - u0) * i) / panes));
        this.bar(face, 'main', this.frame, u - 0.03, u + 0.03, y + sill, y + head, -0.1, 0.06);
      }
    }
  }

  private entrance(face: Face, u0: number, u1: number, eaves: number, glazed: boolean): void {
    const { building, look } = this;
    const { base, floors } = building;
    const head = Math.min(this.storey - 0.35, 2.75);
    const home = building.style === 'house' || building.style === 'siding' || building.context;
    // Wall, or glass on the glassier buildings, above the doorway.
    if ((glazed || look.curtain > 0.3) && u1 - u0 > 3) {
      this.curtainAbove(face, u0, u1, base + head + 0.35, eaves);
      this.panel(face, 'main', this.frame, u0, u1, base + head, base + head + 0.35);
    } else
      for (let floor = 0; floor < floors; floor += 1) {
        const { surface, tint } = this.wallAt(floor);
        const y = base + floor * this.storey;
        if (floor === 0) this.panel(face, surface, tint, u0, u1, y + head, y + this.storey);
        else if (u1 - u0 > 2.3) this.window(face, surface, tint, u0, u1, y, 0, floor);
        else this.panel(face, surface, tint, u0, u1, y, y + this.storey);
      }
    const inset = -0.32;
    const { at } = face;
    const jamb = this.parts.on(look.wall);
    const shade = this.wall.clone().multiplyScalar(0.7);
    const [low, high] = [base, base + head];
    jamb.quad(at(u0, low, 0), at(u0, low, inset), at(u0, high, inset), at(u0, high, 0), shade);
    jamb.quad(at(u1, low, inset), at(u1, low, 0), at(u1, high, 0), at(u1, high, inset), shade);
    jamb.quad(at(u0, high, inset), at(u1, high, inset), at(u1, high, 0), at(u0, high, 0), shade);
    this.parts
      .on('concrete')
      .quad(
        at(u0, low + 0.02, 0.6),
        at(u1, low + 0.02, 0.6),
        at(u1, low + 0.02, inset),
        at(u0, low + 0.02, inset),
        FOUNDATION,
      );
    if (home) {
      if (this.home && this.detailed)
        porch(
          this.pen,
          face,
          (u0 + u1) / 2,
          high + 0.12,
          u1 - u0 + 1.4,
          this.trim,
          new THREE.Color(look.roofTint),
        );
      const paint = new THREE.Color(
        ['#5b2f2a', '#2f4350', '#39463a', '#3b322b'][Math.floor(this.rng() * 4)],
      );
      const middle = (u0 + u1) / 2;
      this.panel(face, 'main', this.trim, u0, u1, low, high, inset);
      this.bar(
        face,
        'main',
        paint,
        middle - 0.46,
        middle + 0.46,
        low + 0.04,
        low + 2.1,
        inset,
        inset + 0.05,
      );
      for (const [y0, y1] of [
        [0.25, 0.9],
        [1.05, 1.85],
      ])
        this.panel(
          face,
          'main',
          paint.clone().multiplyScalar(0.8),
          middle - 0.32,
          middle + 0.32,
          low + y0,
          low + y1,
          inset + 0.056,
        );
      return;
    }
    this.glass(face, u0, u1, low, high, inset);
    const metal = this.frame;
    const frame = (x0: number, x1: number, y0: number, y1: number): void =>
      this.bar(face, 'main', metal, x0, x1, y0, y1, inset, inset + 0.06);
    const middle = (u0 + u1) / 2;
    for (const u of [u0 + 0.04, middle - 0.95, middle, middle + 0.95, u1 - 0.04])
      frame(u - 0.035, u + 0.035, low, high);
    frame(u0, u1, low + 2.15, low + 2.22);
    frame(u0, u1, high - 0.07, high);
    frame(u0, u1, low, low + 0.1);
    const steel = new THREE.Color('#b9bdbe');
    for (const side of [-1, 1])
      this.bar(
        face,
        'main',
        steel,
        middle + side * 0.12 - 0.015,
        middle + side * 0.12 + 0.015,
        low + 0.85,
        low + 1.35,
        inset + 0.09,
        inset + 0.12,
      );
    // A steel canopy over the doors.
    const canopy = new THREE.Color('#34383a');
    const y = high + 0.1;
    this.bar(face, 'main', canopy, u0 - 0.6, u1 + 0.6, y, y + 0.22, 0, 1.9);
    this.panel(
      face,
      'glow',
      new THREE.Color('#fff0d0'),
      middle - 0.6,
      middle + 0.6,
      y - 0.012,
      y - 0.004,
      1.2,
    );
  }

  private curtainAbove(face: Face, u0: number, u1: number, low: number, top: number): void {
    const panes = Math.max(1, Math.round((u1 - u0) / 1.3));
    const step = (u1 - u0) / panes;
    this.glass(face, u0, u1, low, top, -0.06);
    if (!this.detailed) return;
    for (let i = 0; i <= panes; i += 1) {
      const u = Math.min(u1 - 0.035, Math.max(u0 + 0.035, u0 + i * step));
      this.bar(face, 'main', this.frame, u - 0.03, u + 0.03, low, top, -0.06, 0.07);
    }
    for (let y = low + 1.6; y < top - 0.4; y += 1.6)
      this.panel(face, 'main', this.frame, u0, u1, y - 0.03, y + 0.03, -0.03);
  }

  // Roofs --------------------------------------------------------------------------------------------

  private edges(ring: readonly Point[], draw: (a: Point, b: Point, i: number) => void): void {
    // Seen from outside, left to right.
    ring.forEach((point, i) => {
      const next = ring[(i + 1) % ring.length];
      if (this.sign > 0) draw(next, point, i);
      else draw(point, next, i);
    });
  }

  private roof(): void {
    if (this.look.roof === 'pitched' && this.pitched()) return;
    const { base, floors } = this.building;
    const eaves = base + floors * this.storey;
    const rim = this.look.roof === 'pitched' ? eaves + 0.5 : this.top;
    const { surface, tint } = this.wallAt(floors - 1);
    const { crown } = this.look;
    const inner = growRing(this.ring, -0.34);
    const plate = crown === 'plate' && !this.building.context;
    const outer = growRing(this.ring, plate ? 0.85 : crown === 'cornice' ? 0.32 : 0.07);
    const parapet = this.parts.on(surface);
    this.edges(this.ring, (a, b) =>
      parapet.quad(
        [a[0], eaves, a[1]],
        [b[0], eaves, b[1]],
        [b[0], rim, b[1]],
        [a[0], rim, a[1]],
        tint,
        [0, eaves],
      ),
    );
    const coping = this.parts.on(this.look.wall === 'metal' ? 'main' : 'precast');
    const at = (ring: Point[], i: number, y: number): V3 => {
      const [x, z] = ring[i % ring.length];
      return [x, y, z];
    };
    const count = this.ring.length;
    // Deeper edges need an underside, and a cornice a second step below the first.
    const step = growRing(this.ring, 0.16);
    const depth = crown === 'cornice' ? 0.3 : 0.14;
    for (let i = 0; i < count; i += 1) {
      const [p, q] = this.sign > 0 ? [i + 1, i] : [i, i + 1];
      if (crown !== 'cap') {
        const y = rim - depth;
        coping.quad(
          at(this.ring, p, y),
          at(this.ring, q, y),
          at(outer, q, y),
          at(outer, p, y),
          this.trim,
        );
      }
      if (crown === 'cornice' && this.detailed) {
        const [low, high] = [rim - 0.62, rim - depth];
        coping.quad(
          at(step, p, low),
          at(step, q, low),
          at(step, q, high),
          at(step, p, high),
          this.trim,
        );
        coping.quad(
          at(this.ring, p, low),
          at(this.ring, q, low),
          at(step, q, low),
          at(step, p, low),
          this.trim,
        );
      }
      coping.quad(
        at(outer, p, rim - depth),
        at(outer, q, rim - depth),
        at(outer, q, rim + 0.06),
        at(outer, p, rim + 0.06),
        this.trim,
      );
      coping.quad(
        at(outer, p, rim + 0.06),
        at(outer, q, rim + 0.06),
        at(inner, q, rim + 0.06),
        at(inner, p, rim + 0.06),
        this.trim,
      );
      if (this.detailed)
        coping.quad(
          at(inner, q, eaves),
          at(inner, p, eaves),
          at(inner, p, rim + 0.06),
          at(inner, q, rim + 0.06),
          this.trim,
        );
    }
    const deck = eaves + 0.06;
    this.parts.on('concrete').polygon(
      this.ring.map(([x, z]) => [x, deck, z] as const),
      fillRing(this.ring),
      [0, 1, 0],
      new THREE.Color(this.look.roofTint),
    );
    if (!this.building.context) this.plant(deck);
  }

  /** Air handlers and vents, kept back from the edge. */
  private plant(y: number): void {
    const { bounds, floors } = this.building;
    const area = Math.abs(this.sign);
    if (area < 180) return;
    const grey = new THREE.Color('#a9adac');
    const turn = orientedBox(this.ring).turn;
    const placed: Point[] = [];
    const wanted = Math.min(7, Math.floor(area / 420) + 1);
    for (let i = 0; i < 60 && placed.length < wanted; i += 1) {
      const x = bounds.minX + this.rng() * (bounds.maxX - bounds.minX);
      const z = bounds.minZ + this.rng() * (bounds.maxZ - bounds.minZ);
      if (!insideRing(this.ring, x, z) || ringDistance(this.ring, x, z) < 4) continue;
      if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 7)) continue;
      placed.push([x, z]);
      const size: V3 = [
        2.2 + this.rng() * 2.6,
        1.1 + this.rng() * (floors > 2 ? 1 : 0.5),
        1.8 + this.rng(),
      ];
      this.parts.on('metal').box([x, y, z], size, turn, grey);
      this.parts
        .on('main')
        .box([x, y + size[1], z], [size[0] * 0.5, 0.16, size[2] * 0.6], turn, DARK);
    }
  }

  /** Slopes from every side; false when the building is too narrow for them. */
  private pitched(): boolean {
    const { base, floors } = this.building;
    const eaves = base + floors * this.storey;
    const rise = this.top - eaves;
    const box = orientedBox(this.ring);
    const tint = new THREE.Color(this.look.roofTint);
    const surface: SurfaceName = this.look.wall === 'metal' ? 'metal' : 'shingle';
    if (box.fill > 0.86) {
      this.gable(box, eaves, rise, tint, surface);
      return true;
    }
    const eave = growRing(this.ring, 0.5);
    const { slopes, top, run } = hipRoof(eave, Math.min(8, (rise + 1.2) / 0.4));
    if (run < 1.4) return false;
    const pitch = Math.min(0.5, Math.max(0.3, (rise + 1) / run));
    const low = eaves - 0.12 + 0.18;
    const slope = this.parts.on(surface);
    for (const { low: foot, high: head, from, to } of slopes) {
      const [y0, y1] = [low + from * pitch, low + to * pitch];
      slope.slope(
        [foot[0][0], y0, foot[0][1]],
        [foot[1][0], y0, foot[1][1]],
        [head[1][0], y1, head[1][1]],
        [head[0][0], y1, head[0][1]],
        tint,
        from * Math.hypot(1, pitch),
      );
    }
    if (top.length > 0)
      this.parts.on(run > 6 ? 'concrete' : surface).polygon(
        top.map(([x, z]) => [x, low + run * pitch, z] as const),
        fillRing(top),
        [0, 1, 0],
        tint,
      );
    // Gutter board and the underside of the overhang.
    const fascia = this.parts.on('main');
    const count = this.ring.length;
    for (let i = 0; i < count; i += 1) {
      const [p, q] = this.sign > 0 ? [(i + 1) % count, i] : [i, (i + 1) % count];
      const y = eaves - 0.12;
      const [a, b, e, f] = [eave[p], eave[q], this.ring[q], this.ring[p]];
      fascia.quad(
        [a[0], y, a[1]],
        [b[0], y, b[1]],
        [b[0], low, b[1]],
        [a[0], low, a[1]],
        this.trim,
      );
      fascia.quad([f[0], y, f[1]], [e[0], y, e[1]], [b[0], y, b[1]], [a[0], y, a[1]], this.trim);
    }
    return true;
  }

  private gable(
    box: ReturnType<typeof orientedBox>,
    eaves: number,
    rise: number,
    tint: THREE.Color,
    surface: SurfaceName,
  ): void {
    const { center, axis, length, width } = box;
    const over = 0.45;
    const [l, w] = [length / 2, width / 2];
    const peak = eaves + Math.min(rise, w * 0.75);
    const at = (u: number, v: number, y: number): V3 => [
      center[0] + axis[0] * u - axis[1] * v,
      y,
      center[1] + axis[1] * u + axis[0] * v,
    ];
    const drop = ((peak - eaves) / w) * over;
    const slope = this.parts.on(surface);
    const trim = this.parts.on('main');
    const { surface: wall, tint: wallTint } = this.wallAt(this.building.floors - 1);
    // Big houses get hipped ends, small ones gables.
    const hip = this.building.floors > 2 || length > 32 ? Math.min(w, l * 0.8) : 0;
    for (const side of [-1, 1]) {
      const low = eaves - drop;
      const [e0, e1] = [
        at(-side * -(l + over), side * (w + over), low),
        at(side * -(l + over), side * (w + over), low),
      ];
      const [r0, r1] = [
        at(side * (l + (hip ? -hip : over)), 0, peak),
        at(-side * (l + (hip ? -hip : over)), 0, peak),
      ];
      // Left to right seen from outside depends on the side.
      slope.quad(e1, e0, r0, r1, tint);
      trim.quad([e1[0], e1[1] - 0.2, e1[2]], [e0[0], e0[1] - 0.2, e0[2]], e0, e1, this.trim);
      trim.quad(
        at(-side * l * -1, side * w, low - 0.2),
        at(-side * l, side * w, low - 0.2),
        [e1[0], e1[1] - 0.2, e1[2]],
        [e0[0], e0[1] - 0.2, e0[2]],
        this.trim,
      );
      if (hip) {
        const [a, b] = [
          at(side * (l + over), -side * (w + over), low),
          at(side * (l + over), side * (w + over), low),
        ];
        const r = at(side * (l - hip), 0, peak);
        slope.quad(b, a, r, r, tint);
        trim.quad([b[0], low - 0.2, b[2]], [a[0], low - 0.2, a[2]], a, b, this.trim);
      } else {
        const [a, b, r] = [
          at(side * l, -side * w, eaves),
          at(side * l, side * w, eaves),
          at(side * l, 0, peak),
        ];
        this.parts.on(wall).quad(b, a, r, r, wallTint);
        // The underside of the overhang at the gable end.
        const lip = at(side * (l + over), 0, peak);
        const [c, d] = [
          at(side * (l + over), -side * (w + over), low),
          at(side * (l + over), side * (w + over), low),
        ];
        const down = (p: V3): V3 => [p[0], p[1] - 0.2, p[2]];
        trim.quad(down(d), down(lip), lip, d, this.trim);
        trim.quad(down(lip), down(c), c, lip, this.trim);
      }
    }
  }

  // Open structures --------------------------------------------------------------------------------

  private canopy(peaked: boolean): void {
    const { base, height, context } = this.building;
    const steel = new THREE.Color(peaked ? '#6f4b34' : '#5c6264');
    const top = base + Math.min(height, 5.4);
    const main = this.parts.on('main');
    const roof = growRing(this.ring, 0.4);
    this.edges(roof, (a, b) =>
      main.quad(
        [a[0], top - 0.35, a[1]],
        [b[0], top - 0.35, b[1]],
        [b[0], top, b[1]],
        [a[0], top, a[1]],
        steel,
      ),
    );
    const flat = fillRing(roof);
    this.parts.on(peaked ? 'shingle' : 'metal').polygon(
      roof.map(([x, z]) => [x, top, z] as const),
      flat,
      [0, 1, 0],
      new THREE.Color(peaked ? '#6a6560' : '#b9bdbc'),
    );
    main.polygon(
      roof.map(([x, z]) => [x, top - 0.35, z] as const),
      flat.slice().reverse(),
      [0, -1, 0],
      steel,
    );
    if (peaked) {
      // Two tiers of cedar shingles with a gap for air between them.
      const [cx, cz] = this.building.center;
      const cedar = new THREE.Color('#8a7462');
      const tier = ([x, z]: Point, k: number, y: number): V3 => [
        cx + (x - cx) * k,
        y,
        cz + (z - cz) * k,
      ];
      for (const [wide, narrow, low, high] of [
        [1, 0.3, top, top + 1.55],
        [0.4, 0, top + 1.85, top + 2.75],
      ])
        this.edges(roof, (a, b) => {
          const slope = [
            tier(a, wide, low),
            tier(b, wide, low),
            tier(b, narrow, high),
            tier(a, narrow, high),
          ] as const;
          this.parts.on('shingle').quad(...slope, cedar);
          const [p, q, r, s] = slope;
          this.parts.on('shingle').quad(q, p, s, r, steel);
        });
      this.edges(roof, (a, b) => {
        main.quad(
          tier(a, 0.27, top + 1.4),
          tier(b, 0.27, top + 1.4),
          tier(b, 0.27, top + 2.1),
          tier(a, 0.27, top + 2.1),
          steel,
        );
      });
      // Eight posts, where buildCampusZone() puts what people bump into, joined by a beam.
      const spots = Array.from({ length: 8 }, (_, i): Point => {
        const angle = (Math.PI * (i + 0.5)) / 4;
        return [cx + Math.sin(angle) * 3.9, cz + Math.cos(angle) * 3.9];
      });
      spots.forEach((a, i) => {
        const b = spots[(i + 1) % spots.length];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const turn = Math.atan2(-dz, dx);
        const low = this.ground(...a) - 0.1;
        main.box([a[0], low, a[1]], [0.24, top - 0.3 - low, 0.24], turn, steel);
        const beam: V3 = [(a[0] + b[0]) / 2, top - 0.8, (a[1] + b[1]) / 2];
        main.box(beam, [Math.hypot(dx, dz), 0.2, 0.14], turn, steel, { bottom: true });
      });
      return;
    }
    if (context) return;
    this.edges(this.ring, (a, b) => {
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const posts = Math.max(1, Math.round(run / 5));
      if (run < 1.5) return;
      for (let i = 0; i < posts; i += 1) {
        const x = a[0] + ((b[0] - a[0]) * i) / posts;
        const z = a[1] + ((b[1] - a[1]) * i) / posts;
        const low = this.ground(x, z) - 0.1;
        main.box([x, low, z], [0.2, top - 0.3 - low, 0.2], 0, steel);
      }
    });
  }

  private deck(): void {
    const { base, height, floors } = this.building;
    const faced = designOf(this.building) !== undefined;
    const pale = new THREE.Color('#d3cec4');
    const step = height / floors;
    this.edges(this.ring, (a, b) => {
      const face = faceOf(a, b, -1);
      let low = base;
      for (let k = 0; k <= 8; k += 1)
        low = Math.min(low, this.ground(...face.middle((face.length * k) / 8)));
      this.panel(face, 'precast', pale, 0, face.length, low - 0.4, base + 0.5);
      for (let floor = 1; floor <= floors; floor += 1) {
        const y = base + floor * step;
        this.bar(face, 'precast', pale, 0, face.length, y - 0.75, y + 0.45, -0.25, 0.02);
        // Brick on the parapets, under a line of the pale concrete.
        if (faced)
          this.panel(face, this.look.wall, this.wall, 0, face.length, y - 0.75, y + 0.2, 0.05);
      }
      const columns = Math.max(1, Math.round(face.length / 8));
      for (let i = 0; i <= columns; i += 1) {
        const u = Math.min(face.length - 0.3, Math.max(0.3, (i / columns) * face.length));
        this.bar(
          face,
          'precast',
          pale,
          u - 0.28,
          u + 0.28,
          low - 0.4,
          base + height + 0.45,
          -0.4,
          0.06,
        );
      }
    });
    // Far enough in that the openings show parked cars and lit ceilings before the dark.
    const core = this.core();
    core.forEach((a, i) => {
      const b = core[(i + 1) % 4];
      this.parts
        .on('main')
        .quad(
          [a[0], base, a[1]],
          [b[0], base, b[1]],
          [b[0], base + height - 0.1, b[1]],
          [a[0], base + height - 0.1, a[1]],
          SHADE,
        );
    });
    const triangles = fillRing(this.ring);
    const under = triangles.slice().reverse();
    const layer = (y: number): V3[] => this.ring.map(([x, z]) => [x, y, z]);
    const concrete = this.parts.on('concrete');
    concrete.polygon(layer(base + 0.02), triangles, [0, 1, 0], new THREE.Color('#77746d'));
    for (let floor = 1; floor <= floors; floor += 1) {
      const y = base + floor * step;
      const tint = new THREE.Color(floor === floors ? '#aaa69d' : '#77746d');
      concrete.polygon(layer(y - 0.1), triangles, [0, 1, 0], tint);
      concrete.polygon(layer(y - 0.72), under, [0, -1, 0], new THREE.Color('#8f8c85'));
    }
    if (this.detailed) this.parked(step);
  }

  /** A plain block in the middle of the footprint that stays well clear of its sides. */
  private core(): Point[] {
    const { center, axis, length, width } = orientedBox(this.ring);
    for (let inset = 11; inset < width / 2 - 1; inset += 1.5) {
      const [l, w] = [length / 2 - inset, width / 2 - inset];
      const corners = [
        [l, -w],
        [-l, -w],
        [-l, w],
        [l, w],
      ].map(([u, v]): Point => [
        center[0] + axis[0] * u - axis[1] * v,
        center[1] + axis[1] * u + axis[0] * v,
      ]);
      if (
        corners.every(([x, z]) => insideRing(this.ring, x, z) && ringDistance(this.ring, x, z) > 6)
      )
        return corners;
    }
    return growRing(this.ring, -0.5).slice(0, 4);
  }

  /** Cars and strip lights along the open sides of a parking deck. */
  private parked(step: number): void {
    const { base, floors } = this.building;
    const light = new THREE.Color('#fff3d9');
    this.edges(this.ring, (a, b) => {
      const face = faceOf(a, b, -1);
      if (face.length < 9) return;
      const [out, on] = [face.at(0, 0, 1), face.at(0, 0, 0)];
      const normal: Point = [out[0] - on[0], out[2] - on[2]];
      for (let floor = 0; floor <= floors; floor += 1) {
        const y = base + floor * step - (floor > 0 ? 0.1 : 0);
        // Busy at the bottom, half empty on the roof.
        const share = 0.85 - (floor / floors) * 0.5;
        for (let u = 2.6; u < face.length - 2.6; u += 2.75) {
          const pick = this.rng();
          if (this.rng() > share) continue;
          const [x, , z] = face.at(u, 0, -0.9);
          deckCar(this.pen, [x, z], y, normal, pick);
        }
        if (floor === floors) continue;
        for (let u = 4; u < face.length - 4; u += 8) {
          const [x, , z] = face.at(u + 1, 0, -5);
          this.parts
            .on('glow')
            .box(
              [x, y + step - 0.75, z],
              [1.3, 0.05, 0.14],
              Math.atan2(normal[0], normal[1]),
              light,
              {
                bottom: true,
              },
            );
        }
      }
    });
  }

  private grandstand(): void {
    // One that was photographed is drawn row by row in monuments.ts.
    if (designOf(this.building)) return;
    const { base, height } = this.building;
    const { center, axis, length, width, turn } = orientedBox(this.ring);
    const rows = 8;
    const metal = new THREE.Color('#b4b8b8');
    // The seats climb away from the field, which lies on the side the door faces.
    const { door } = this.building;
    const side = -axis[1] * door.nx + axis[0] * door.nz > 0 ? 1 : -1;
    for (let i = 0; i < rows; i += 1) {
      const v = side * (width / 2 - ((i + 0.5) * width) / rows);
      const h = 0.45 + (i / rows) * (height - 2.4);
      this.parts
        .on('metal')
        .box(
          [center[0] - axis[1] * v, base, center[1] + axis[0] * v],
          [length, h, width / rows],
          turn,
          metal,
        );
    }
  }
}

/** Builds one exterior in campus coordinates. `detailed` adds window reveals, frames, and trim. */
export function buildExterior(
  building: Building,
  ground: (x: number, z: number) => number,
  detailed: boolean,
): BuildingParts {
  const parts: BuildingParts = new MesherSet<BuildingChannel>();
  const whole = new Exterior(building, ground, detailed, parts);
  const design = designOf(building);
  if (!design?.masses || building.style === 'deck') whole.build();
  if (design?.masses)
    for (const mass of design.masses) {
      const corners = mass.ring.map((at) => (typeof at === 'number' ? building.ring[at] : at));
      const ring = mass.inset ? growRing(corners, -mass.inset) : corners;
      const [xs, zs] = [ring.map(([x]) => x), ring.map(([, z]) => z)];
      const block: Building = {
        ...building,
        ring,
        bounds: {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minZ: Math.min(...zs),
          maxZ: Math.max(...zs),
        },
        base: building.base + (mass.lift ?? 0),
        floors: mass.floors,
        height: mass.height,
      };
      new Exterior(block, ground, detailed, parts, mass).build();
    }
  if (design) addMonuments(building, parts, ground, whole.shell);
  return parts;
}
