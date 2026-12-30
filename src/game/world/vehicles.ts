import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES, type VehicleKind } from '../../../shared/traffic/kinds';
import { GeoBuilder } from '../render/geo';

/**
 * Vehicles, built from curves instead of downloaded. Every model points to local -Z, stands on
 * y = 0, and is our own design: no maker, no badge.
 */
export type VehiclePart = 'paint' | 'trim' | 'glass' | 'white' | 'red' | 'amber' | 'sign';

export interface VehicleModel {
  body: Map<VehiclePart, THREE.BufferGeometry>;
  /** Tyres and rims, centred on their axle, rolling about X. */
  wheel: THREE.BufferGeometry;
  /** x, y, z of each axle end; the first ones steer. */
  wheels: { at: [number, number, number]; steers: boolean; mirrored: boolean }[];
  radius: number;
  /** Door leaves of the shuttle, and which way each slides. */
  doors: { geometry: THREE.BufferGeometry; glass: THREE.BufferGeometry; slide: number }[];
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
const SHUTTLE = { body: '#eef0ee', band: '#e3a92c', skirt: '#2b2f36' };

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

const corners = (half: number, y: number, front: number, rear = front): VehicleModel['wheels'] =>
  [front, -rear].flatMap((forward, i) =>
    [-1, 1].map((side) => ({
      at: [side * half, y, -forward] as [number, number, number],
      steers: i === 0,
      mirrored: side < 0,
    })),
  );

function car(kind: 'sedan' | 'suv', paint: string, coarse = false): VehicleModel {
  const suv = kind === 'suv';
  const lift = suv ? 0.12 : 0;
  const [body, trim, glass, white, red, amber] = Array.from({ length: 6 }, () => new GeoBuilder());
  const axle = suv ? 0.37 : 0.335;
  const arch = axle + 0.065;
  body.add(
    hull(
      [
        [-2.33, 0.7, 0.42 + lift, 0.86 + lift * 1.4, 4],
        [-2.24, 0.83, 0.3 + lift, 0.97 + lift * 1.4, 5],
        [-1.7, 0.905, 0.22 + lift, 1.0 + lift * 1.4, 5],
        [-0.8, 0.925, 0.2 + lift, 0.975 + lift * 1.4, 5.5],
        [0.4, 0.925, 0.2 + lift, 0.955 + lift * 1.4, 5.5],
        [1.1, 0.915, 0.2 + lift, 0.93 + lift * 1.4, 5],
        [1.75, 0.885, 0.23 + lift, 0.86 + lift * 1.4, 4.5],
        [2.15, 0.82, 0.27 + lift, 0.76 + lift * 1.3, 4],
        [2.33, 0.68, 0.34 + lift, 0.64 + lift * 1.2, 3.5],
      ],
      [1.375, -1.375].map((forward) => ({ forward, y: axle, radius: arch })),
      coarse,
    ),
    paint,
  );
  const sill = 0.9 + lift * 1.4;
  const cabin: Section[] = suv
    ? [
        [-2.12, 0.7, sill, sill + 0.04, 5],
        [-1.95, 0.72, sill, 1.5, 5],
        [-1.6, 0.73, sill, 1.69, 5],
        [-0.6, 0.73, sill, 1.72, 5],
        [0.2, 0.72, sill, 1.68, 5],
        [0.62, 0.71, sill, 1.46, 4.5],
        [1.2, 0.68, sill, sill + 0.04, 4],
      ]
    : [
        [-1.95, 0.66, sill, sill + 0.04, 5],
        [-1.35, 0.7, sill, 1.24, 4.5],
        [-0.85, 0.71, sill, 1.41, 4.5],
        [-0.3, 0.71, sill, 1.45, 4.5],
        [0.2, 0.71, sill, 1.4, 4.5],
        [0.6, 0.7, sill, 1.24, 4.5],
        [1.22, 0.67, sill, sill + 0.03, 4],
      ];
  glass.add(hull(cabin, [], coarse), '#0c1114');
  // Roof skin, pillars, and door lines go over the glass.
  const roof = cabin
    .slice(1, -1)
    .map(([f, half, , high, square]): Section => [
      f * (f > 0 ? 0.86 : 0.93),
      half - 0.055,
      high - 0.13,
      high + 0.012,
      square,
    ]);
  body.add(hull(roof, [], coarse), paint);
  const top = suv ? 1.6 : 1.36;
  for (const side of [-1, 1]) {
    const pillar = (from: number, to: number, wide: number, high = top): void =>
      bar(body, [side * 0.79, sill - 0.02, -from], [side * 0.655, high, -to], wide, paint);
    pillar(1.1, 0.42, 0.024);
    pillar(-0.42, -0.42, 0.026);
    pillar(suv ? -1.95 : -1.75, suv ? -1.78 : -1.0, 0.032, suv ? 1.55 : 1.34);
    trim.box(0.012, 0.012, 1.5, DARK, { x: side * 0.931, y: sill - 0.09, z: 0.1 });
    for (const f of [0.92, -0.42, -1.45])
      trim.box(0.01, sill - 0.42 - lift, 0.012, DARK, { x: side * 0.924, y: 0.34 + lift, z: -f });
    for (const f of [-0.1, -1.18])
      body.soft(0.03, 0.03, 0.2, paint, { x: side * 0.935, y: sill - 0.16, z: -f }, 0.012);
    // Mirrors.
    body.soft(0.2, 0.13, 0.1, paint, { x: side * 1.0, y: sill - 0.02, z: -0.78 }, 0.04);
    trim.box(0.16, 0.09, 0.01, '#5d666c', { x: side * 1.0, y: sill, z: -0.725 });
    for (const f of [1.375, -1.375])
      body.torus(
        arch,
        0.014,
        suv ? '#24272a' : paint,
        { x: side * 0.905, y: axle, z: -f, ry: Math.PI / 2 },
        Math.PI,
        26,
      );
    trim.box(0.05, 0.1, 1.95, DARK, { x: side * 0.88, y: 0.2 + lift, z: 0 });
    white.soft(
      0.34,
      0.1,
      0.12,
      '#f2f5f7',
      { x: side * 0.56, y: 0.6 + lift * 1.3, z: -2.235, ry: side * -0.32 },
      0.04,
    );
    amber.soft(
      0.1,
      0.06,
      0.05,
      '#e08a1a',
      { x: side * 0.76, y: 0.62 + lift * 1.3, z: -2.13, ry: side * -0.6 },
      0.02,
    );
    red.soft(
      0.34,
      0.13,
      0.08,
      '#a3161a',
      { x: side * 0.55, y: 0.72 + lift * 1.6, z: suv ? 2.335 : 2.32, ry: side * 0.2 },
      0.03,
    );
  }
  // Dark inside the wheel openings and under the floor.
  trim.box(1.3, 0.3, 4.2, '#0b0c0d', { y: 0.26 + lift });
  for (const f of [1.375, -1.375]) trim.box(1.6, 0.52, 0.8, '#0b0c0d', { y: 0.3 + lift, z: -f });
  trim.soft(0.72, 0.14, 0.05, '#101113', { y: 0.42 + lift, z: -2.315 }, 0.02);
  for (let i = 0; i < 4; i += 1)
    trim.box(0.66, 0.012, 0.06, '#575c61', { y: 0.445 + lift + i * 0.03, z: -2.32 });
  trim.soft(1.3, 0.12, 0.12, DARK, { y: 0.27 + lift, z: -2.22 }, 0.03);
  trim.soft(1.4, 0.14, 0.12, DARK, { y: 0.3 + lift, z: 2.25 }, 0.03);
  trim.box(0.32, 0.16, 0.015, '#e8e6da', { y: 0.52 + lift, z: 2.335 });
  for (const f of [0.95, 0.55])
    bar(
      trim,
      [-0.1 * (f > 0.6 ? 1 : -4), sill + 0.05, -1.2],
      [f > 0.6 ? -0.62 : -0.1, sill + 0.09, -1.08],
      0.008,
      DARK,
      5,
    );
  return {
    body: collect({ paint: body, trim, glass, white, red, amber }),
    wheel: roadWheel(axle, 0.21, suv ? 6 : 5),
    wheels: corners(0.8, axle, 1.375),
    radius: axle,
    doors: [],
  };
}

function seatRow(g: GeoBuilder, x: number, y: number, forward: number, turn = 0): void {
  g.at(x, y, -forward, turn, () => {
    g.soft(0.42, 0.09, 0.42, '#2f4a6b', { y: 0, z: 0 }, 0.035)
      .soft(0.42, 0.62, 0.08, '#2f4a6b', { y: 0.06, z: 0.23, rx: 0.12 }, 0.035)
      .soft(0.3, 0.12, 0.05, '#c9952b', { y: 0.55, z: 0.31, rx: 0.12 }, 0.02)
      .box(0.05, y > 0.7 ? 0.3 : 0.12, 0.05, '#5a5e63', { y: -0.3, x: 0.14 })
      .box(0.05, y > 0.7 ? 0.3 : 0.12, 0.05, '#5a5e63', { y: -0.3, x: -0.14 });
  });
}

const FLOOR = 0.56;

function shuttle(): VehicleModel {
  const spec = VEHICLES.shuttle;
  const [paint, trim, glass, white, red, amber, sign] = Array.from(
    { length: 7 },
    () => new GeoBuilder(),
  );
  const half = spec.width / 2;
  const nose = spec.length / 2;
  const { body, band, skirt } = SHUTTLE;
  const doors = [3.95, 0.05];
  const gap = 0.62;
  /** Lengths of wall along one side that are not doorways. */
  const spans = (side: number): [number, number][] =>
    side < 0
      ? [[-nose + 0.12, nose - 0.3]]
      : [
          [-nose + 0.12, doors[1] - gap],
          [doors[1] + gap, doors[0] - gap],
          [doors[0] + gap, nose - 0.3],
        ];
  for (const side of [-1, 1]) {
    for (const [from, to] of spans(side)) {
      const length = to - from;
      const z = -(from + to) / 2;
      // Below the band the wall makes room for the wheels.
      let start = from;
      for (const f of [-2.7, 2.7, Infinity]) {
        const end = Math.min(to, f - 0.66);
        if (end <= start) continue;
        const low = { x: side * (half - 0.025), z: -(start + end) / 2 };
        paint.box(0.05, 0.4, end - start, body, { ...low, y: 0.62 });
        trim.box(0.05, 0.36, end - start, skirt, { ...low, y: 0.27 });
        if (end === to) break;
        start = f + 0.66;
      }
      paint
        .box(0.05, 0.22, length, body, { x: side * (half - 0.025), y: 1.02, z })
        .box(0.056, 0.1, length, band, { x: side * (half - 0.025), y: 0.98, z })
        .box(0.052, 0.035, length, band, { x: side * (half - 0.025), y: 1.12, z });
      const panes = Math.max(1, Math.round(length / 1.35));
      for (let i = 0; i <= panes; i += 1)
        trim.box(0.06, 1.12, 0.075, DARK, {
          x: side * (half - 0.03),
          y: 1.24,
          z: -(from + (length * i) / panes),
        });
      glass.box(0.02, 1.12, length, '#182226', { x: side * (half - 0.03), y: 1.24, z });
      trim.box(0.055, 0.04, length, DARK, { x: side * (half - 0.03), y: 1.86, z });
    }
    // Everything over the windows runs the whole length.
    paint.box(0.05, 0.42, 2 * nose - 0.42, body, { x: side * (half - 0.025), y: 2.36, z: 0.09 });
    paint.box(0.054, 0.06, 2 * nose - 0.42, band, { x: side * (half - 0.025), y: 2.4, z: 0.09 });
    paint.cylinder(
      0.16,
      0.16,
      2 * nose - 0.4,
      body,
      {
        x: side * (half - 0.16),
        y: 2.78,
        z: nose - 0.12,
        rx: -Math.PI / 2,
      },
      20,
    );
    for (const f of [2.7, -2.7]) {
      const panel = new THREE.Shape();
      panel.moveTo(-0.66, 0.27).lineTo(-0.57, 0.27).lineTo(-0.57, 0.48);
      panel.absarc(0, 0.48, 0.57, Math.PI, 0, true);
      panel.lineTo(0.57, 0.27).lineTo(0.66, 0.27).lineTo(0.66, 1.03).lineTo(-0.66, 1.03);
      paint.add(
        new THREE.ExtrudeGeometry(panel, { depth: 0.05, bevelEnabled: false, curveSegments: 24 }),
        body,
        { x: side > 0 ? half - 0.05 : -half, z: -f, ry: Math.PI / 2 },
      );
      paint.torus(
        0.57,
        0.018,
        skirt,
        { x: side * (half + 0.002), y: 0.48, z: -f, ry: Math.PI / 2 },
        Math.PI,
        28,
      );
      // Boxes over the wheels, inside.
      trim.soft(0.5, 0.78, 1.24, '#17191b', { x: side * (half - 0.31), y: 0.3, z: -f }, 0.05);
    }
    // Mirrors on arms.
    bar(
      trim,
      [side * (half - 0.1), 2.35, -nose + 0.1],
      [side * (half + 0.22), 2.2, -nose - 0.22],
      0.018,
      DARK,
    );
    trim.soft(0.2, 0.4, 0.1, DARK, { x: side * (half + 0.24), y: 1.84, z: -nose - 0.22 }, 0.04);
    white.soft(0.3, 0.14, 0.08, '#f4f6f6', { x: side * 0.9, y: 0.66, z: -nose - 0.015 }, 0.04);
    amber.soft(0.12, 0.1, 0.08, '#e0891c', { x: side * 1.13, y: 0.68, z: -nose + 0.02 }, 0.03);
    red.soft(0.14, 0.4, 0.05, '#a81a1e', { x: side * 1.08, y: 0.9, z: nose + 0.005 }, 0.03);
    amber.soft(0.14, 0.13, 0.05, '#e0891c', { x: side * 1.08, y: 1.34, z: nose + 0.005 }, 0.03);
    // Grab rails.
    bar(trim, [side * 0.62, 2.3, nose - 0.6], [side * 0.62, 2.3, -nose + 1.6], 0.016, '#d3a63a');
    for (const f of [2.05, 0.75, -0.9, -2.6])
      bar(trim, [side * 0.28, FLOOR, -f], [side * 0.28, 2.62, -f], 0.017, '#d3a63a');
  }
  // Roof, floor, ends.
  paint
    .box(spec.width - 0.32, 0.05, 2 * nose - 0.36, body, { y: 2.9, z: 0.05 })
    .soft(1.5, 0.2, 2.4, '#dfe2e0', { y: 2.94, z: 1.6 }, 0.07)
    .soft(1.1, 0.12, 1.1, '#dfe2e0', { y: 2.94, z: -2.2 }, 0.05);
  trim
    .box(spec.width - 0.1, 0.08, 2 * nose - 0.3, '#5b6167', { y: FLOOR - 0.08 })
    .box(spec.width - 0.1, 0.03, 2 * nose - 0.36, '#d9d8d2', { y: 2.72 });
  for (const x of [-0.55, 0.55])
    white.box(0.16, 0.02, 2 * nose - 1.6, '#f3efe2', { x, y: 2.7, z: 0.2 });
  // Front: a wide windscreen leaning back under the destination sign.
  paint.soft(spec.width - 0.04, 0.72, 0.16, body, { y: 0.44, z: -nose + 0.06 }, 0.07);
  paint.box(spec.width - 0.1, 0.09, 0.17, band, { y: 0.98, z: -nose + 0.06 });
  trim.soft(spec.width - 0.02, 0.24, 0.2, skirt, { y: 0.24, z: -nose + 0.04 }, 0.06);
  glass.box(spec.width - 0.2, 1.38, 0.03, '#182226', { y: 1.14, z: -nose + 0.02, rx: 0.045 });
  for (const x of [-half + 0.07, 0, half - 0.07])
    trim.box(x === 0 ? 0.035 : 0.13, 1.42, 0.07, DARK, { x, y: 1.12, z: -nose + 0.04, rx: 0.045 });
  trim.soft(spec.width - 0.06, 0.44, 0.3, '#15171a', { y: 2.44, z: -nose + 0.2 }, 0.09);
  bar(trim, [-0.15, 1.14, -nose - 0.01], [-0.72, 1.86, -nose + 0.0], 0.012, DARK, 5);
  bar(trim, [0.95, 1.14, -nose - 0.01], [0.38, 1.86, -nose + 0.0], 0.012, DARK, 5);
  // Back.
  paint
    .box(spec.width - 0.08, 0.8, 0.1, body, { y: 0.5, z: nose - 0.05 })
    .box(spec.width - 0.08, 0.66, 0.1, body, { y: 2.24, z: nose - 0.05 })
    .box(spec.width - 0.08, 0.1, 0.11, band, { y: 0.98, z: nose - 0.05 });
  for (const side of [-1, 1])
    paint.box(0.3, 1.3, 0.1, body, { x: side * (half - 0.19), y: 1.1, z: nose - 0.05 });
  glass.box(spec.width - 0.6, 1.0, 0.04, '#182226', { y: 1.27, z: nose - 0.04 });
  trim.soft(spec.width - 0.02, 0.26, 0.2, skirt, { y: 0.27, z: nose - 0.05 }, 0.06);
  for (let i = 0; i < 6; i += 1)
    trim.box(1.3, 0.02, 0.02, '#74797e', { y: 0.6 + i * 0.055, z: nose + 0.005 });
  // The driver's corner.
  trim
    .soft(1.0, 0.3, 0.5, '#24272b', { x: -0.6, y: 1.0, z: -nose + 0.4 }, 0.08)
    .torus(0.24, 0.018, '#111214', { x: -0.62, y: 1.36, z: -nose + 0.74, rx: -1.05 })
    .box(0.04, 1.15, 1.1, '#6a7076', { x: 0.02, y: FLOOR, z: -nose + 1.0 })
    .soft(0.5, 0.12, 0.46, '#1d1f22', { x: -0.62, y: 1.0, z: -nose + 1.22 }, 0.04)
    .soft(0.5, 0.75, 0.1, '#1d1f22', { x: -0.62, y: 1.08, z: -nose + 1.48, rx: 0.1 }, 0.04)
    .box(0.4, 0.44, 0.3, '#3a3e43', { x: -0.62, y: FLOOR, z: -nose + 1.22 })
    .soft(0.22, 0.9, 0.22, '#c9952b', { x: 0.24, y: FLOOR, z: -nose + 0.95 }, 0.04);
  for (const { right, forward, up } of spec.seats) seatRow(trim, right, up - 0.18, forward - 0.02);
  // Signs: dot-matrix panels, lit day and night. The picture is painted on at run time.
  const panel = new THREE.PlaneGeometry(1, 1);
  sign.add(panel, '#ffffff', { y: 2.66, z: -nose + 0.04, ry: Math.PI }, [1.9, 0.27, 1]);
  sign.add(panel, '#ffffff', { x: half + 0.006, y: 2.57, z: -2.0, ry: Math.PI / 2 }, [1.4, 0.2, 1]);
  const leaves = doors.flatMap((forward) =>
    [-1, 1].map((end) => {
      const z = -(forward + (end * gap) / 2);
      const frame = new GeoBuilder();
      const pane = new GeoBuilder();
      const x = half - 0.03;
      for (const edge of [-1, 1])
        frame.box(0.04, 1.86, 0.05, DARK, { x, y: 0.5, z: z + (edge * (gap - 0.05)) / 2 });
      for (const y of [0.5, 1.2, 2.31]) frame.box(0.04, 0.05, gap, DARK, { x, y, z });
      pane.box(0.015, 1.82, gap - 0.06, '#182226', { x, y: 0.52, z });
      return { geometry: frame.build(), glass: pane.build(), slide: -end };
    }),
  );
  return {
    body: collect({ paint, trim, glass, white, red, amber, sign }),
    wheel: roadWheel(0.48, 0.3, 10),
    wheels: corners(half - 0.17, 0.48, 2.7),
    radius: 0.48,
    doors: leaves,
  };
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

export function buildVehicle(kind: VehicleKind, paint: string): VehicleModel {
  switch (kind) {
    case 'shuttle':
      return shuttle();
    case 'cart':
      return cart(paint);
    case 'bike':
      return bike(paint);
    case 'scooter':
      return scooter(paint);
    default:
      return car(kind, paint);
  }
}

/** A car that stands still, in one piece, with white paint for others to colour. It points to +Z. */
export function parkedCar(
  kind: 'sedan' | 'suv',
): Map<'tint' | 'main' | 'glass', THREE.BufferGeometry> {
  const model = car(kind, '#ffffff', true);
  const main = [...model.body].flatMap(([part, geometry]) =>
    part === 'paint' || part === 'glass' ? [] : [geometry],
  );
  for (const { at, mirrored } of model.wheels) {
    const wheel = model.wheel.clone();
    if (mirrored) wheel.rotateY(Math.PI);
    main.push(wheel.translate(...at));
  }
  const parts = new Map([
    ['tint', model.body.get('paint')!],
    ['main', mergeGeometries(main)],
    ['glass', model.body.get('glass')!],
  ] as const);
  for (const geometry of parts.values()) geometry.rotateY(Math.PI);
  for (const geometry of [...main, model.wheel]) geometry.dispose();
  return parts;
}

export function disposeVehicle(model: VehicleModel): void {
  for (const geometry of model.body.values()) geometry.dispose();
  model.wheel.dispose();
  for (const door of model.doors) {
    door.geometry.dispose();
    door.glass.dispose();
  }
  model.steering?.geometry.dispose();
  model.cranks?.geometry.dispose();
}
