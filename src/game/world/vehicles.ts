import * as THREE from 'three';
import { VEHICLES, type CarKind, type VehicleKind } from '../../../shared/traffic/kinds';
import { GeoBuilder } from '../render/geo';

/**
 * Vehicles, built from curves instead of downloaded. Every model points to local -Z, stands on
 * y = 0, and is our own design: no maker, no badge.
 */
export type VehiclePart = 'paint' | 'trim' | 'glass' | 'white' | 'red' | 'amber' | 'sign' | 'lamp';

/** A part that opens: the leaf of a shuttle's door slides, the door of a car swings. */
export interface Door {
  body: Map<VehiclePart, THREE.BufferGeometry>;
  /** Which way it slides. */
  slide?: number;
  /** Where it hangs, -1 on the left or 1 on the right, and whether it is one of the back doors. */
  hinge?: { at: [number, number, number]; side: number; back: boolean };
}

export interface VehicleModel {
  body: Map<VehiclePart, THREE.BufferGeometry>;
  /** Tyres and rims, centred on their axle, rolling about X. */
  wheel: THREE.BufferGeometry;
  /** x, y, z of each axle end; the first ones steer. */
  wheels: { at: [number, number, number]; steers: boolean; mirrored: boolean }[];
  radius: number;
  doors: Door[];
  /** Turning parts: handlebars with the front wheel, and cranks. */
  steering?: { geometry: THREE.BufferGeometry; at: [number, number, number]; tilt: number };
  cranks?: { geometry: THREE.BufferGeometry; at: [number, number, number] };
}

export const CAR_PAINT = [
  '#d6d8da',
  '#17191c',
  '#74797e',
  '#23405f',
  '#7a1f24',
  '#eceae4',
  '#39423f',
  '#a9a294',
  '#2f3237',
  '#8c5a2b',
];
const TYRE = '#17181a';
const RIM = '#a9adb2';
const DARK = '#1c1e21';

type Section = readonly [
  /** Metres ahead of the middle. */
  forward: number,
  half: number,
  low: number,
  high: number,
  /** 2 is an ellipse; higher is squarer. */
  square?: number,
];

/** Round opening for a wheel, on both sides. */
interface Opening {
  forward: number;
  y: number;
  radius: number;
}

/** Smooth skin over cross-sections from tail to nose, with room for wheels. */
function hull(
  sections: readonly Section[],
  openings: readonly Opening[] = [],
  coarse = false,
): THREE.BufferGeometry {
  const wheels = openings.length > 0;
  const around = coarse ? (wheels ? 40 : 20) : wheels ? 64 : 32;
  const position: number[] = [];
  const index: number[] = [];
  const steps = coarse ? (wheels ? 6 : 3) : wheels ? 12 : 6;
  // Extra rings between the given ones, eased so that no crease shows.
  const rings: Section[] = [];
  const spline = (a: number, b: number, c: number, d: number, t: number): number => {
    // Monotone: never swells past the sections it joins.
    const slope = (p: number, q: number): number => (p * q <= 0 ? 0 : (2 * p * q) / (p + q));
    const m0 = slope(b - a, c - b);
    const m1 = slope(c - b, d - c);
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m1
    );
  };
  for (let i = 0; i < sections.length - 1; i += 1) {
    const a = sections[Math.max(0, i - 1)];
    const b = sections[i];
    const c = sections[i + 1];
    const d = sections[Math.min(sections.length - 1, i + 2)];
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      const at = (n: number): number => spline(a[n] ?? 5, b[n] ?? 5, c[n] ?? 5, d[n] ?? 5, t);
      rings.push([b[0] + (c[0] - b[0]) * t, at(1), at(2), at(3), at(4)]);
    }
  }
  rings.push(sections[sections.length - 1]);
  for (const [forward, half, low, high, square = 5] of rings) {
    const middle = (low + high) / 2;
    const tall = (high - low) / 2;
    for (let i = 0; i <= around; i += 1) {
      const angle = (i / around) * Math.PI * 2;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const reach = (Math.abs(c) ** square + Math.abs(s) ** square) ** (-1 / square);
      position.push(c * reach * half, middle + s * reach * tall, -forward);
    }
  }
  const stride = around + 1;
  // Points inside an opening move to its rim, and faces wholly inside it go.
  const gone = new Uint8Array(position.length / 3);
  for (const { forward, y, radius } of openings)
    for (let i = 0; i < gone.length; i += 1) {
      const df = -position[i * 3 + 2] - forward;
      const dy = position[i * 3 + 1] - y;
      const distance = Math.hypot(df, dy);
      if (Math.abs(position[i * 3]) < 0.55 || distance >= radius) continue;
      gone[i] = 1;
      const level = Math.sign(df || 1) * Math.sqrt(radius * radius - dy * dy);
      position[i * 3 + 2] = -(forward + (dy < 0 ? level : (df / distance) * radius));
      if (dy > 0) position[i * 3 + 1] = y + (dy / distance) * radius;
    }
  const face = (a: number, b: number, c: number): void => {
    if (!(gone[a] && gone[b] && gone[c])) index.push(a, b, c);
  };
  for (let r = 0; r < rings.length - 1; r += 1)
    for (let i = 0; i < around; i += 1) {
      const a = r * stride + i;
      face(a, a + stride, a + 1);
      face(a + 1, a + stride, a + stride + 1);
    }
  for (const r of [0, rings.length - 1]) {
    const [forward, , low, high] = rings[r];
    const centre = position.length / 3;
    position.push(0, (low + high) / 2, -forward);
    for (let i = 0; i < around; i += 1) {
      const a = r * stride + i;
      if (r === 0) index.push(centre, a, a + 1);
      else index.push(centre, a + 1, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The first and last point of a ring are the same place.
  const { normal } = geometry.attributes;
  for (let r = 0; r < rings.length; r += 1) {
    const a = r * stride;
    const [x, y, z] = [0, 1, 2].map(
      (i) => (normal.getComponent(a, i) + normal.getComponent(a + around, i)) / 2,
    );
    normal.setXYZ(a, x, y, z);
    normal.setXYZ(a + around, x, y, z);
  }
  return geometry;
}

const START = new THREE.Vector3();
const END = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const TURN = new THREE.Quaternion();
const ANGLES = new THREE.Euler();

/** Round bar between two points. */
function bar(
  g: GeoBuilder,
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  radius: number,
  tint: string,
  segments = 8,
): void {
  START.fromArray(from);
  END.fromArray(to).sub(START);
  const length = END.length();
  ANGLES.setFromQuaternion(TURN.setFromUnitVectors(UP, END.normalize()), 'YXZ');
  g.cylinder(
    radius,
    radius,
    length,
    tint,
    { x: from[0], y: from[1], z: from[2], rx: ANGLES.x, ry: ANGLES.y, rz: ANGLES.z },
    segments,
  );
}

function roadWheel(radius: number, width: number, spokes: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const side = { rz: Math.PI / 2 };
  const shoulder = Math.min(0.035, width * 0.2);
  g.cylinder(radius, radius, width - shoulder * 2, TYRE, { ...side, x: width / 2 - shoulder }, 28);
  for (const s of [-1, 1])
    g.cylinder(
      s > 0 ? radius * 0.86 : radius,
      s > 0 ? radius : radius * 0.86,
      shoulder,
      TYRE,
      { ...side, x: s > 0 ? width / 2 : -width / 2 + shoulder },
      28,
    );
  g.cylinder(
    radius * 0.66,
    radius * 0.66,
    width * 0.9,
    '#33363a',
    { ...side, x: width * 0.47 },
    24,
  );
  g.torus(radius * 0.64, radius * 0.05, RIM, { ry: Math.PI / 2, x: width * 0.48 });
  for (let i = 0; i < spokes; i += 1) {
    const angle = (i / spokes) * Math.PI * 2;
    g.box(0.03, radius * 0.56, radius * 0.17, RIM, {
      x: width * 0.47,
      y: Math.cos(angle) * radius * 0.08,
      z: Math.sin(angle) * radius * 0.08,
      rx: angle,
    });
  }
  g.cylinder(radius * 0.15, radius * 0.15, 0.05, RIM, { ...side, x: width * 0.52 }, 12);
  return g.build();
}

const collect = (parts: Partial<Record<VehiclePart, GeoBuilder>>): VehicleModel['body'] =>
  new Map(
    Object.entries(parts).flatMap(([name, g]) =>
      g.empty ? [] : [[name as VehiclePart, g.build()] as const],
    ),
  );

export const corners = (
  half: number,
  y: number,
  front: number,
  rear = front,
): VehicleModel['wheels'] =>
  [front, -rear].flatMap((forward, i) =>
    [-1, 1].map((side) => ({
      at: [side * half, y, -forward] as [number, number, number],
      steers: i === 0,
      mirrored: side < 0,
    })),
  );

/** The two halves of each door of the shuttle, which slide apart. The rest is modelled, see `cars.ts`. */
export function shuttleDoors(): Door[] {
  const gap = 0.62;
  const x = VEHICLES.shuttle.width / 2 - 0.02;
  return [3.95, 0.05].flatMap((forward) =>
    [-1, 1].map((end) => {
      const z = -(forward + (end * gap) / 2);
      const trim = new GeoBuilder();
      const glass = new GeoBuilder();
      for (const edge of [-1, 1])
        trim.box(0.045, 2.02, 0.055, DARK, { x, y: 0.46, z: z + (edge * (gap - 0.055)) / 2 });
      for (const y of [0.46, 2.43]) trim.box(0.045, 0.06, gap, DARK, { x, y, z });
      // A handle to hold on to, inside.
      trim.box(0.02, 0.75, 0.025, '#d3a63a', { x: x - 0.06, y: 1.0, z: z + end * 0.16 });
      glass.box(0.015, 1.94, gap - 0.06, '#182226', { x, y: 0.5, z });
      return { body: collect({ trim, glass }), slide: -end };
    }),
  );
}

/** What is written on the shuttle: lit panels, painted on at run time. */
export function shuttleSigns(): THREE.BufferGeometry {
  const { length, width } = VEHICLES.shuttle;
  const sign = new GeoBuilder();
  const panel = new THREE.PlaneGeometry(1, 1);
  sign.add(
    panel,
    '#ffffff',
    { y: 2.58, z: -length / 2 + 0.115, rx: 0.1, ry: Math.PI },
    [1.35, 0.2, 1],
  );
  sign.add(
    panel,
    '#ffffff',
    { x: width / 2 + 0.012, y: 2.36, z: -2.65, ry: Math.PI / 2 },
    [1.05, 0.15, 1],
  );
  return sign.build();
}

function cart(paint: string): VehicleModel {
  const [body, trim, glass, white, red] = Array.from({ length: 5 }, () => new GeoBuilder());
  body.add(
    hull([
      [0.72, 0.52, 0.3, 0.5, 4],
      [0.95, 0.6, 0.27, 0.86, 4],
      [1.25, 0.57, 0.28, 0.78, 3.6],
      [1.5, 0.42, 0.34, 0.6, 3],
    ]),
    paint,
  );
  body.add(
    hull([
      [-1.5, 0.52, 0.34, 0.6, 4],
      [-1.38, 0.58, 0.3, 0.64, 5],
      [-0.35, 0.58, 0.3, 0.64, 5],
      [-0.22, 0.54, 0.3, 0.6, 5],
    ]),
    paint,
  );
  trim
    .box(1.12, 0.06, 1.2, '#2a2c2f', { y: 0.29, z: -0.35 })
    .box(1.0, 0.05, 0.42, '#2a2c2f', { y: 0.3, z: 1.62 });
  for (const [z, ry] of [
    [0.02, 0],
    [0.86, Math.PI],
  ] as const)
    trim.at(0, 0.6, z, ry, () => {
      trim
        .soft(1.08, 0.13, 0.46, '#d8cfbb', { z: 0 }, 0.05)
        .soft(1.08, 0.42, 0.11, '#d8cfbb', { y: 0.16, z: 0.27, rx: 0.14 }, 0.05);
    });
  for (const side of [-1, 1]) {
    bar(trim, [side * 0.54, 0.7, -1.0], [side * 0.52, 1.8, -0.72], 0.02, '#33363a');
    bar(trim, [side * 0.55, 0.6, 0.45], [side * 0.52, 1.8, 0.5], 0.02, '#33363a');
    bar(trim, [side * 0.52, 0.34, 1.75], [side * 0.52, 1.8, 1.3], 0.02, '#33363a');
    bar(trim, [side * 0.5, 0.98, 0.42], [side * 0.5, 0.98, 0.02], 0.016, '#33363a');
    white.sphere(0.07, '#f4f6f6', { x: side * 0.34, y: 0.62, z: -1.43, sz: 0.5 });
    red.soft(0.12, 0.08, 0.03, '#a81a1e', { x: side * 0.42, y: 0.5, z: 1.5 }, 0.02);
  }
  body.soft(1.24, 0.07, 2.4, '#f1efe8', { y: 1.8, z: 0.28 }, 0.05);
  glass.box(1.0, 0.86, 0.02, '#223035', { y: 0.86, z: -0.93, rx: 0.25 });
  bar(trim, [-0.32, 0.72, -0.82], [-0.32, 1.0, -0.56], 0.02, DARK);
  trim.torus(0.17, 0.016, DARK, { x: -0.32, y: 1.0, z: -0.55, rx: -0.75 });
  return {
    body: collect({ paint: body, trim, glass, white, red }),
    wheel: roadWheel(0.23, 0.18, 5),
    wheels: corners(0.52, 0.23, 0.98),
    radius: 0.23,
    doors: [],
  };
}

function spokedWheel(radius: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.torus(radius - 0.018, 0.019, TYRE, { ry: Math.PI / 2 }, Math.PI * 2, 32);
  g.torus(radius - 0.042, 0.01, RIM, { ry: Math.PI / 2 }, Math.PI * 2, 28);
  g.cylinder(0.022, 0.022, 0.09, RIM, { rz: Math.PI / 2, x: 0.045 }, 10);
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2;
    const lean = i % 2 === 0 ? 0.03 : -0.03;
    bar(
      g,
      [lean, Math.cos(a) * 0.02, Math.sin(a) * 0.02],
      [0, Math.cos(a) * (radius - 0.045), Math.sin(a) * (radius - 0.045)],
      0.0016,
      '#c9cdd1',
      4,
    );
  }
  return g.build();
}

function bike(paint: string): VehicleModel {
  const [body, trim, white, red] = Array.from({ length: 4 }, () => new GeoBuilder());
  const rear: [number, number, number] = [0, 0.34, 0.525];
  const bracket: [number, number, number] = [0, 0.29, -0.04];
  const seat: [number, number, number] = [0, 0.8, 0.16];
  const head: [number, number, number] = [0, 0.86, -0.37];
  const crown: [number, number, number] = [0, 0.66, -0.43];
  const tube = 0.016;
  // A step-through frame, as on most shared bicycles.
  bar(body, bracket, seat, tube, paint);
  bar(body, bracket, crown, 0.024, paint);
  bar(body, [0, 0.52, 0.06], head, tube, paint);
  for (const x of [-0.055, 0.055]) {
    bar(body, [x, rear[1], rear[2]], [x * 0.4, 0.62, 0.1], 0.009, paint);
    bar(body, [x, rear[1], rear[2]], [x * 0.5, bracket[1], bracket[2]], 0.01, paint);
  }
  bar(trim, seat, [0, 0.93, 0.21], 0.013, '#b9bdc1');
  trim
    .soft(0.17, 0.06, 0.16, '#1b1c1e', { y: 0.92, z: 0.28 }, 0.028)
    .soft(0.06, 0.05, 0.2, '#1b1c1e', { y: 0.925, z: 0.13 }, 0.022)
    .torus(
      0.365,
      0.012,
      DARK,
      { y: rear[1], z: rear[2], ry: Math.PI / 2, sx: 1 },
      Math.PI * 0.75,
      20,
    )
    .soft(0.15, 0.02, 0.36, '#6f7479', { y: 0.74, z: 0.52 }, 0.008);
  red.soft(0.05, 0.04, 0.02, '#b01a1e', { y: 0.68, z: 0.71 }, 0.01);
  const front = new GeoBuilder();
  // Handlebars and fork, about the steering axis.
  for (const x of [-0.05, 0.05]) bar(front, [x, -0.2, 0], [x * 0.8, -0.56, -0.04], 0.012, paint);
  bar(front, [0, -0.24, 0], [0, 0.26, 0], 0.017, '#2a2c2f');
  bar(front, [-0.29, 0.29, 0.12], [-0.1, 0.27, -0.02], 0.011, '#b9bdc1');
  bar(front, [0.29, 0.29, 0.12], [0.1, 0.27, -0.02], 0.011, '#b9bdc1');
  bar(front, [-0.1, 0.27, -0.02], [0.1, 0.27, -0.02], 0.011, '#b9bdc1');
  for (const x of [-1, 1])
    bar(front, [x * 0.29, 0.29, 0.12], [x * 0.25, 0.288, 0.22], 0.016, '#1b1c1e');
  // Basket.
  for (let i = 0; i < 5; i += 1)
    for (const z of [-0.34, -0.1])
      bar(
        front,
        [-0.15 + i * 0.075, 0.02, z + 0.02],
        [-0.16 + i * 0.08, 0.22, z],
        0.003,
        '#3b3e42',
        4,
      );
  for (const y of [0.02, 0.12, 0.22]) {
    for (const z of [-0.34, -0.1]) bar(front, [-0.17, y, z], [0.17, y, z], 0.004, '#3b3e42', 4);
    for (const x of [-0.17, 0.17]) bar(front, [x, y, -0.34], [x, y, -0.1], 0.004, '#3b3e42', 4);
  }
  white.sphere(0.02, '#f4f6f6', { y: 0.72, z: -0.5, sz: 0.6 });
  const cranks = new GeoBuilder();
  cranks.torus(0.085, 0.007, '#8d9196', { x: 0.05, ry: Math.PI / 2 });
  cranks.cylinder(0.02, 0.02, 0.15, '#6f7479', { rz: Math.PI / 2, x: 0.075 }, 10);
  for (const side of [-1, 1]) {
    // The left foot starts at the top, like the pose that rides it.
    const y = side < 0 ? 0.165 : -0.165;
    bar(cranks, [side * 0.08, 0, 0], [side * 0.09, y, 0], 0.01, '#8d9196');
    cranks.soft(0.09, 0.022, 0.08, '#1b1c1e', { x: side * 0.14, y: y - 0.011 }, 0.006);
  }
  return {
    body: collect({ paint: body, trim, white, red }),
    wheel: spokedWheel(0.34),
    wheels: [
      { at: [0, 0.34, -0.525], steers: true, mirrored: false },
      { at: rear, steers: false, mirrored: false },
    ],
    radius: 0.34,
    doors: [],
    steering: { geometry: front.build(), at: head, tilt: 0.3 },
    cranks: { geometry: cranks.build(), at: bracket },
  };
}

function scooter(paint: string): VehicleModel {
  const [body, trim, red] = Array.from({ length: 3 }, () => new GeoBuilder());
  body.soft(0.17, 0.055, 0.62, '#26282b', { y: 0.1, z: 0.06 }, 0.02);
  trim.soft(0.14, 0.008, 0.56, '#3f4246', { y: 0.153, z: 0.06 }, 0.003);
  body.soft(0.1, 0.05, 0.2, paint, { y: 0.17, z: 0.42, rx: -0.35 }, 0.02);
  bar(body, [0, 0.13, -0.24], [0, 0.3, -0.4], 0.03, paint);
  red.soft(0.05, 0.03, 0.015, '#b01a1e', { y: 0.2, z: 0.52 }, 0.006);
  const front = new GeoBuilder();
  bar(front, [0, -0.16, 0], [0, 0.92, 0], 0.022, paint);
  bar(front, [-0.23, 0.92, 0.03], [0.23, 0.92, 0.03], 0.013, '#26282b');
  for (const x of [-1, 1])
    bar(front, [x * 0.15, 0.92, 0.03], [x * 0.24, 0.92, 0.035], 0.018, '#17181a');
  front.soft(0.07, 0.03, 0.07, '#17181a', { y: 0.93, z: 0.0 }, 0.01);
  front.sphere(0.015, '#f4f6f6', { y: 0.8, z: -0.03 });
  for (const x of [-0.045, 0.045]) bar(front, [x, -0.02, 0], [x, -0.2, -0.02], 0.012, '#26282b');
  return {
    body: collect({ paint: body, trim, red }),
    wheel: roadWheel(0.115, 0.05, 5),
    wheels: [
      { at: [0, 0.115, -0.46], steers: true, mirrored: false },
      { at: [0, 0.115, 0.46], steers: false, mirrored: false },
    ],
    radius: 0.115,
    doors: [],
    steering: { geometry: front.build(), at: [0, 0.3, -0.42], tilt: 0.16 },
  };
}

/** The small vehicles. Cars and the shuttle are modelled, see `cars.ts`. */
export function buildVehicle(
  kind: Exclude<VehicleKind, CarKind | 'shuttle'>,
  paint: string,
): VehicleModel {
  switch (kind) {
    case 'cart':
      return cart(paint);
    case 'bike':
      return bike(paint);
    case 'scooter':
      return scooter(paint);
  }
}

export function disposeVehicle(model: VehicleModel): void {
  for (const geometry of model.body.values()) geometry.dispose();
  model.wheel.dispose();
  for (const { body } of model.doors) for (const geometry of body.values()) geometry.dispose();
  model.steering?.geometry.dispose();
  model.cranks?.geometry.dispose();
}
