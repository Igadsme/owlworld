import { BufferGeometry, Float32BufferAttribute } from 'three';
import { GeoBuilder } from '../src/game/render/geo';

/**
 * Source models for outdoor props. `npm run assets` turns each entry into quantised, compressed
 * meshes with a simplified distance version. Every shape here is original work for this project.
 *
 * Primitives are split by material:
 * - `main`   vertex colours as authored
 * - `tint`   multiplied by a per-instance colour (foliage, car paint)
 * - `glow`   lights up after dark
 * - `glass`  dark and reflective
 */
export type PropMaterial = 'main' | 'tint' | 'glow' | 'glass';
export type PropModel = Partial<Record<PropMaterial, GeoBuilder>>;

const model = (draw: (m: Record<PropMaterial, GeoBuilder>) => void): PropModel => {
  const parts = {
    main: new GeoBuilder(),
    tint: new GeoBuilder(),
    glow: new GeoBuilder(),
    glass: new GeoBuilder(),
  };
  draw(parts);
  return Object.fromEntries(Object.entries(parts).filter(([, part]) => !part.empty));
};

const WOOD = '#8a6446';
const WOOD_DARK = '#5c4230';
const IRON = '#1c1f21';
const STONE = '#b3aca0';

/** One slice across a car: distance along it, half width, and the heights of its edges. */
interface Slice {
  z: number;
  low: number;
  wide: number;
  belt: number;
  top: number;
  topWide: number;
}

/** Skins a row of matching outlines, sharing vertices so the shading runs smoothly along the body. */
function skin(outlines: [number, number, number][][]): BufferGeometry {
  const geometry = new BufferGeometry();
  const across = outlines[0].length;
  const index: number[] = [];
  for (let i = 1; i < outlines.length; i += 1)
    for (let j = 1; j < across; j += 1) {
      const a = (i - 1) * across + j - 1;
      const b = i * across + j - 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  geometry.setAttribute('position', new Float32BufferAttribute(outlines.flat(2), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const mirrored = (half: [number, number, number][]): [number, number, number][] => [
  ...half,
  ...half.map(([x, y, z]): [number, number, number] => [-x, y, z]).reverse(),
];

/** A car as two skinned shells, body and cabin, over wheels. The front faces +Z. */
function car(
  body: Slice[],
  cabin: { z: number; wide: number; y: number }[],
  wheels: { front: number; rear: number; radius: number },
): PropModel {
  return model(({ main, tint, glow, glass }) => {
    tint.add(
      skin(
        body.map(({ z, low, wide, belt, top, topWide }) =>
          mirrored([
            [wide * 0.86, low, z],
            [wide * 0.97, low + 0.08, z],
            [wide, (low + belt) / 2, z],
            [wide * 0.985, belt, z],
            [(wide + topWide) / 2, (belt + top * 2) / 3, z],
            [topWide, top, z],
            [topWide * 0.5, top + 0.02, z],
          ]),
        ),
      ),
      '#ffffff',
    );
    const ends = [body[0], body[body.length - 1]];
    ends.forEach(({ z, low, belt, wide }, i) => {
      const out = i === 0 ? -1 : 1;
      main.soft(wide * 1.84, 0.2, 0.1, '#17191b', { y: low + 0.02, z: z + out * 0.02 }, 0.03);
      tint.soft(wide * 1.86, belt - low - 0.16, 0.12, '#ffffff', { y: low + 0.18, z }, 0.05);
      for (const side of [-1, 1]) {
        const lens = { x: side * wide * 0.72, y: belt - 0.17, z: z + out * 0.05 };
        if (out > 0) main.soft(0.36, 0.13, 0.08, '#dfe5e8', lens, 0.03);
        else glow.soft(0.34, 0.14, 0.08, '#8e1d18', lens, 0.03);
      }
      main.box(0.32, 0.15, 0.02, '#d9dad6', { y: belt - 0.38, z: z + out * 0.075 });
    });
    main.soft(0.86, 0.13, 0.04, '#101213', { y: ends[1].belt - 0.18, z: ends[1].z + 0.05 });
    // The cabin: glass all round with a painted roof and pillars set over it.
    const base = cabin.map(({ z, wide, y }) => ({ z, wide, y }));
    const [rear, back, fore, front] = base;
    const side = (x: number): void => {
      const points = [rear, back, fore, front].map(({ z, wide, y }) => [x * wide, y, z] as const);
      const shape = new BufferGeometry();
      shape.setAttribute('position', new Float32BufferAttribute(points.flat(), 3));
      shape.setIndex(x > 0 ? [0, 1, 3, 1, 2, 3] : [0, 3, 1, 1, 3, 2]);
      shape.computeVertexNormals();
      glass.add(shape, '#11181c');
    };
    side(1);
    side(-1);
    const pane = (a: (typeof base)[0], b: (typeof base)[0], into: GeoBuilder, tone: string) =>
      into.add(
        skin(
          [a, b].map(({ z, wide, y }) => [
            [wide, y, z],
            [0, y + 0.015, z],
            [-wide, y, z],
          ]),
        ),
        tone,
      );
    pane(rear, back, glass, '#11181c');
    pane(fore, front, glass, '#11181c');
    tint.soft(back.wide * 2 + 0.05, 0.06, fore.z - back.z + 0.12, '#ffffff', {
      y: back.y - 0.02,
      z: (back.z + fore.z) / 2,
    });
    const pillar = (a: (typeof base)[0], b: (typeof base)[0], x: number, thick: number): void => {
      const length = Math.hypot(b.y - a.y, b.z - a.z);
      tint.box(thick, length, thick * 1.5, '#ffffff', {
        x: x * ((a.wide + b.wide) / 2),
        y: a.y,
        z: a.z,
        rx: Math.atan2(b.z - a.z, b.y - a.y),
        rz: x * ((a.wide - b.wide) / length),
      });
    };
    for (const x of [-1, 1]) {
      pillar(rear, back, x, 0.07);
      pillar(front, fore, x, 0.055);
      const middle = (back.z + fore.z) / 2;
      tint.box(0.05, back.y - rear.y, 0.09, '#ffffff', {
        x: x * (rear.wide + back.wide) * 0.5,
        y: rear.y,
        z: middle - 0.05,
        rz: x * 0.14,
      });
      tint.soft(
        0.16,
        0.11,
        0.09,
        '#ffffff',
        { x: x * (front.wide + 0.1), y: front.y, z: front.z - 0.2 },
        0.03,
      );
      for (const z of [wheels.front, wheels.rear]) {
        const wheel = { x: x * (body[2].wide - 0.2), y: wheels.radius, z };
        main.cylinder(
          wheels.radius + 0.06,
          wheels.radius + 0.06,
          0.3,
          '#0c0d0e',
          { ...wheel, x: wheel.x - 0.14, rz: -Math.PI / 2 },
          18,
        );
        main.cylinder(
          wheels.radius,
          wheels.radius,
          0.2,
          '#1a1b1c',
          { ...wheel, x: wheel.x + (x > 0 ? 0.02 : -0.22), rz: -Math.PI / 2 },
          18,
        );
        const rim = wheel.x + x * 0.225;
        main.cylinder(
          wheels.radius * 0.66,
          wheels.radius * 0.66,
          0.01,
          '#8d9296',
          { ...wheel, x: rim, rz: -Math.PI / 2 },
          14,
        );
        main.cylinder(
          wheels.radius * 0.2,
          wheels.radius * 0.2,
          0.02,
          '#3c4043',
          { ...wheel, x: rim, rz: -Math.PI / 2 },
          8,
        );
        for (let i = 0; i < 5; i += 1) {
          const angle = (i / 5) * Math.PI * 2 + 0.63;
          main.box(0.012, 0.12, 0.07, '#25282a', {
            x: rim + x * 0.008,
            y: wheels.radius + Math.sin(angle) * wheels.radius * 0.4 - 0.05,
            z: z + Math.cos(angle) * wheels.radius * 0.4,
          });
        }
      }
    }
  });
}

export const PROP_MODELS: Record<string, PropModel> = {
  'car-sedan': car(
    [
      { z: -2.32, low: 0.36, wide: 0.8, belt: 0.84, top: 0.94, topWide: 0.66 },
      { z: -2.2, low: 0.25, wide: 0.87, belt: 0.87, top: 0.98, topWide: 0.7 },
      { z: -1.4, low: 0.2, wide: 0.92, belt: 0.88, top: 0.99, topWide: 0.74 },
      { z: -0.4, low: 0.2, wide: 0.92, belt: 0.86, top: 0.95, topWide: 0.76 },
      { z: 0.75, low: 0.2, wide: 0.92, belt: 0.84, top: 0.94, topWide: 0.74 },
      { z: 1.6, low: 0.21, wide: 0.9, belt: 0.78, top: 0.86, topWide: 0.68 },
      { z: 2.15, low: 0.24, wide: 0.85, belt: 0.7, top: 0.76, topWide: 0.62 },
      { z: 2.32, low: 0.36, wide: 0.76, belt: 0.64, top: 0.68, topWide: 0.55 },
    ],
    [
      { z: -1.75, wide: 0.72, y: 0.97 },
      { z: -0.95, wide: 0.57, y: 1.42 },
      { z: 0.15, wide: 0.59, y: 1.43 },
      { z: 1.05, wide: 0.74, y: 0.92 },
    ],
    { front: 1.42, rear: -1.4, radius: 0.33 },
  ),
  'car-suv': car(
    [
      { z: -2.28, low: 0.45, wide: 0.86, belt: 1.02, top: 1.1, topWide: 0.78 },
      { z: -2.18, low: 0.32, wide: 0.92, belt: 1.05, top: 1.12, topWide: 0.8 },
      { z: -1.4, low: 0.28, wide: 0.95, belt: 1.05, top: 1.13, topWide: 0.82 },
      { z: -0.4, low: 0.28, wide: 0.95, belt: 1.03, top: 1.11, topWide: 0.82 },
      { z: 0.8, low: 0.28, wide: 0.95, belt: 1.01, top: 1.11, topWide: 0.8 },
      { z: 1.6, low: 0.29, wide: 0.94, belt: 0.97, top: 1.06, topWide: 0.76 },
      { z: 2.12, low: 0.32, wide: 0.9, belt: 0.9, top: 0.98, topWide: 0.7 },
      { z: 2.28, low: 0.45, wide: 0.82, belt: 0.82, top: 0.88, topWide: 0.62 },
    ],
    [
      { z: -2.12, wide: 0.79, y: 1.11 },
      { z: -1.75, wide: 0.66, y: 1.7 },
      { z: 0.2, wide: 0.67, y: 1.72 },
      { z: 0.98, wide: 0.79, y: 1.1 },
    ],
    { front: 1.4, rear: -1.42, radius: 0.37 },
  ),
  bench: model(({ main }) => {
    for (const x of [-0.82, 0.82]) {
      main.soft(0.05, 0.42, 0.05, IRON, { x, z: 0.2 }, 0.01);
      main.soft(0.05, 0.42, 0.05, IRON, { x, z: -0.2 }, 0.01);
      main.soft(0.05, 0.05, 0.5, IRON, { x, y: 0.38 }, 0.01);
      main.soft(0.05, 0.5, 0.05, IRON, { x, y: 0.4, z: -0.22, rx: -0.2 }, 0.01);
      main.soft(0.05, 0.035, 0.44, IRON, { x, y: 0.64 }, 0.01);
      main.soft(0.05, 0.24, 0.035, IRON, { x, y: 0.42, z: 0.2 }, 0.01);
    }
    for (let i = 0; i < 5; i += 1)
      main.soft(1.8, 0.03, 0.075, WOOD, { y: 0.425, z: -0.17 + i * 0.09, jitter: 0.25 }, 0.008);
    for (let i = 0; i < 4; i += 1)
      main.soft(
        1.8,
        0.075,
        0.028,
        WOOD,
        { y: 0.52 + i * 0.092, z: -0.235 - i * 0.019, rx: -0.2, jitter: 0.25 },
        0.008,
      );
  }),
  lamp: model(({ main, glow }) => {
    main.cylinder(0.16, 0.18, 0.12, STONE, {}, 14);
    main.cylinder(0.09, 0.13, 0.42, IRON, { y: 0.12 }, 12);
    main.cylinder(0.045, 0.06, 3.5, IRON, { y: 0.5 }, 10);
    main.cylinder(0.11, 0.05, 0.1, IRON, { y: 3.98 }, 12);
    glow.cylinder(0.2, 0.11, 0.2, '#f1ead6', { y: 4.08 }, 14);
    glow.cylinder(0.11, 0.2, 0.17, '#f1ead6', { y: 4.28 }, 14);
    main.cylinder(0.025, 0.12, 0.09, IRON, { y: 4.45 }, 12);
  }),
  // The shrub in the bowl is one of the grown ones, placed by the client.
  planter: model(({ main }) => {
    main.cylinder(0.62, 0.44, 0.56, STONE, { shade: 0.8 }, 20);
    main.cylinder(0.66, 0.66, 0.07, '#bdb6aa', { y: 0.55 }, 20);
    main.cylinder(0.56, 0.56, 0.012, '#3e2f25', { y: 0.62 }, 16);
  }),
  sign: model(({ main }) => {
    for (const x of [-0.72, 0.72]) main.soft(0.09, 1.55, 0.09, IRON, { x }, 0.01);
    main.soft(1.36, 0.92, 0.07, '#2b2e31', { y: 0.56 }, 0.01);
    main.soft(1.36, 0.2, 0.074, '#b0872f', { y: 1.28 }, 0.008);
    for (const [y, w] of [
      [1.35, 0.8],
      [1.12, 1.1],
      [1.0, 0.94],
      [0.88, 1.04],
      [0.76, 0.6],
    ])
      main.box(w, y > 1.2 ? 0.07 : 0.035, 0.076, '#e9e6de', { x: (w - 1.18) / 2, y });
  }),
  'bus-shelter': model(({ main, glow, glass }) => {
    for (const x of [-2.1, 2.1])
      for (const z of [-0.85, 0.75]) main.soft(0.08, 2.5, 0.08, IRON, { x, z }, 0.01);
    main.soft(4.7, 0.1, 2.1, '#2b2f32', { y: 2.5 }, 0.02);
    main.soft(4.74, 0.05, 2.14, '#8f9498', { y: 2.58 }, 0.02);
    for (const x of [-1.4, 0, 1.4]) glass.box(1.36, 1.85, 0.02, '#31424a', { x, y: 0.4, z: -0.86 });
    main.box(4.2, 0.05, 0.05, IRON, { y: 0.35, z: -0.86 });
    main.box(4.2, 0.05, 0.05, IRON, { y: 2.25, z: -0.86 });
    for (let i = 0; i < 4; i += 1)
      main.soft(3, 0.035, 0.1, WOOD, { y: 0.43, z: -0.62 + i * 0.115, jitter: 0.2 }, 0.008);
    for (const x of [-1.2, 1.2]) main.soft(0.06, 0.42, 0.4, IRON, { x, z: -0.45 }, 0.01);
    glow.box(1, 1.5, 0.04, '#dfe3df', { x: 2.12, y: 0.75, z: 0, ry: Math.PI / 2 });
    main.cylinder(0.035, 0.035, 2.8, '#6d7377', { x: 2.8, z: 0.7 }, 8);
    main.soft(0.45, 0.6, 0.03, '#1f3f66', { x: 2.8, y: 2.2, z: 0.72 }, 0.01);
  }),
  trash: model(({ main }) => {
    main.cylinder(0.27, 0.24, 0.78, '#26302c', { shade: 0.75 }, 12);
    main.torus(0.265, 0.025, IRON, { y: 0.79, rx: Math.PI / 2 }, undefined, 12);
    main.cylinder(0.12, 0.3, 0.13, IRON, { y: 0.8 }, 12);
  }),
  'bike-rack': model(({ main }) => {
    for (const z of [-1.2, -0.4, 0.4, 1.2])
      main
        .torus(0.38, 0.03, '#7c8a8f', { y: 0.42, z }, Math.PI, 10)
        .cylinder(0.03, 0.03, 0.42, '#7c8a8f', { x: -0.38, z }, 6)
        .cylinder(0.03, 0.03, 0.42, '#7c8a8f', { x: 0.38, z }, 6);
    const bike = (z: number, paint: string): void => {
      main.at(0.08, 0, z, 0.06, () => {
        for (const x of [-0.5, 0.5])
          main.torus(0.31, 0.025, '#23282b', { x, y: 0.33 }, undefined, 14);
        main.cylinder(0.02, 0.02, 0.62, paint, { x: 0.36, y: 0.72, rz: Math.PI / 2 }, 6);
        main.cylinder(0.02, 0.02, 0.62, paint, { x: 0.02, y: 0.34, rz: -0.62 }, 6);
        main.cylinder(0.02, 0.02, 0.46, paint, { x: -0.12, y: 0.34, rz: 0.26 }, 6);
        main.cylinder(0.02, 0.02, 0.56, paint, { x: 0.5, y: 0.33, rz: 0.22 }, 6);
        main.soft(0.26, 0.05, 0.12, '#23282b', { x: -0.24, y: 0.82 });
        main.cylinder(
          0.018,
          0.018,
          0.46,
          '#23282b',
          { x: 0.36, y: 0.9, z: -0.23, rx: Math.PI / 2 },
          6,
        );
      });
    };
    bike(-0.75, '#c8553d');
    bike(0.85, '#4f7db0');
  }),
  'picnic-table': model(({ main }) => {
    for (const z of [-0.33, -0.11, 0.11, 0.33])
      main.soft(1.9, 0.05, 0.2, WOOD, { y: 0.72, z, jitter: 0.2 }, 0.012);
    for (const z of [-0.85, 0.85])
      main.soft(1.9, 0.05, 0.28, WOOD, { y: 0.42, z, jitter: 0.2 }, 0.012);
    for (const x of [-0.66, 0.66]) {
      main.soft(0.08, 0.06, 1.86, WOOD_DARK, { x, y: 0.36 });
      main.soft(0.08, 0.84, 0.08, WOOD_DARK, { x, z: -0.38, rx: -0.42 });
      main.soft(0.08, 0.84, 0.08, WOOD_DARK, { x, z: 0.38, rx: 0.42 });
    }
  }),
  goal: model(({ main }) => {
    const white = '#f7f5ee';
    for (const x of [-3.7, 3.7]) {
      main.cylinder(0.06, 0.06, 2.5, white, { x }, 8);
      main.cylinder(0.03, 0.03, 3.1, white, { x, y: 0, z: -2.2, rx: 0.72 }, 6);
    }
    main.cylinder(0.06, 0.06, 7.52, white, { x: 3.76, y: 2.5, rz: Math.PI / 2 }, 8);
    main.cylinder(0.03, 0.03, 7.4, white, { x: 3.7, y: 0.03, z: -2.2, rz: Math.PI / 2 }, 6);
    for (let x = -3.6; x <= 3.7; x += 0.6)
      main.box(0.015, 3.24, 0.015, '#dfe3e0', { x, z: -2.2, rx: 0.72 });
    for (let i = 0; i < 6; i += 1)
      main.box(7.4, 0.015, 0.015, '#dfe3e0', {
        y: 0.35 + i * 0.4,
        z: -2.2 + (0.35 + i * 0.4) * 0.88,
      });
  }),
  hoop: model(({ main }) => {
    main.cylinder(0.1, 0.13, 3.3, IRON, {}, 8);
    main.box(0.12, 0.12, 1.1, IRON, { y: 3.2, z: 0.5 });
    main.soft(1.8, 1.1, 0.06, '#f7f5ee', { y: 2.9, z: 1.05 });
    main
      .box(0.62, 0.46, 0.02, '#c8553d', { y: 3.05, z: 1.09 })
      .box(0.52, 0.36, 0.02, '#f7f5ee', { y: 3.1, z: 1.095 });
    main.torus(0.24, 0.02, '#e0713a', { y: 3.05, z: 1.36, rx: Math.PI / 2 }, undefined, 14);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      main.box(0.012, 0.42, 0.012, '#f4f1e8', {
        x: Math.cos(a) * 0.2,
        y: 2.63,
        z: 1.36 + Math.sin(a) * 0.2,
      });
    }
  }),
  banner: model(({ main }) => {
    main.cylinder(0.05, 0.07, 4.7, IRON, {}, 8);
    main.sphere(0.09, '#d8a93c', { y: 4.76 }, 8);
    main.cylinder(0.02, 0.02, 0.8, IRON, { x: 0.8, y: 4.5, rz: Math.PI / 2 }, 6);
    main.box(0.66, 1.7, 0.03, '#2f6f73', { x: 0.42, y: 2.78 });
    main.box(0.66, 0.16, 0.035, '#e7b93f', { x: 0.42, y: 2.78 });
    // Owl face mark
    main.cylinder(0.2, 0.2, 0.05, '#fbf3df', { x: 0.42, y: 3.86, z: -0.025, rx: Math.PI / 2 }, 14);
    for (const side of [-1, 1])
      main
        .cylinder(
          0.075,
          0.075,
          0.075,
          '#2c3350',
          { x: 0.42 + side * 0.085, y: 3.89, z: -0.037, rx: Math.PI / 2 },
          10,
        )
        .box(0.1, 0.1, 0.05, '#fbf3df', { x: 0.42 + side * 0.13, y: 3.97, rz: 0.8 });
    main.box(0.06, 0.06, 0.075, '#e08a3c', { x: 0.42, y: 3.77, rz: 0.78 });
  }),
  'food-cart': model(({ main, glow }) => {
    const steel = '#b9bdbf';
    main.soft(2.1, 0.78, 1, '#e4e2dc', { y: 0.42 }, 0.03);
    main.soft(2.2, 0.05, 1.1, steel, { y: 1.2 }, 0.01);
    main.soft(2.12, 0.2, 1.02, '#33503c', { y: 0.52 }, 0.03);
    for (const x of [-0.62, 0.62])
      for (const z of [-0.52, 0.52])
        main
          .cylinder(0.26, 0.26, 0.06, '#17191a', { x, y: 0.26, z: z - 0.03, rx: Math.PI / 2 }, 18)
          .cylinder(0.13, 0.13, 0.07, steel, { x, y: 0.26, z: z - 0.035, rx: Math.PI / 2 }, 12);
    for (const x of [-1, 1])
      for (const z of [-0.45, 0.45]) main.cylinder(0.018, 0.018, 1.1, steel, { x, y: 1.2, z }, 8);
    main.hip(2.6, 0.42, 1.7, '#33503c', { y: 2.24 });
    for (const z of [-0.85, 0.85]) main.box(2.6, 0.18, 0.012, '#33503c', { y: 2.08, z });
    for (const x of [-1.3, 1.3]) main.box(0.012, 0.18, 1.7, '#33503c', { x, y: 2.08 });
    main.soft(0.7, 0.3, 0.5, steel, { x: -0.55, y: 1.25, z: -0.1 }, 0.02);
    main.soft(0.42, 0.4, 0.4, '#2a2d2f', { x: 0.2, y: 1.25, z: -0.15 }, 0.02);
    for (let i = 0; i < 4; i += 1)
      main.cylinder(0.035, 0.03, 0.12, '#e9e6de', { x: 0.62 + i * 0.09, y: 1.25, z: 0.1 }, 10);
    glow.box(0.9, 0.26, 0.02, '#e8dfc8', { y: 0.86, z: 0.512 });
  }),
  hammock: model(({ main }) => {
    for (const x of [-1.7, 1.7])
      main.cylinder(0.07, 0.1, 1.9, WOOD_DARK, { x, rz: x > 0 ? -0.1 : 0.1 }, 8);
    const stripes = ['#c8553d', '#fbf3df', '#2f6f73', '#fbf3df', '#e7b93f'];
    for (let i = 0; i < 12; i += 1) {
      const t = (i / 11) * 2 - 1;
      main.box(0.25, 0.03, 0.85 * (1 - t * t * 0.55), stripes[i % 5], {
        x: t * 1.28,
        y: 0.5 + t * t * 0.62,
        rz: t * 0.75,
      });
    }
    for (const side of [-1, 1])
      main.box(0.44, 0.02, 0.02, '#efe3cc', { x: side * 1.56, y: 1.42, rz: side * 0.95 });
  }),
  board: model(({ main }) => {
    for (const x of [-0.98, 0.98]) main.soft(0.11, 2.1, 0.11, WOOD_DARK, { x, shade: 0.75 });
    main.soft(1.95, 1.2, 0.09, WOOD, { y: 0.8 }).box(1.78, 1.04, 0.1, '#c99e6a', { y: 0.88 });
    main.gable(2.3, 0.28, 0.5, '#2f6f73', { y: 2.06 });
    for (const [x, y, w, h, c, r] of [
      [-0.6, 1.3, 0.36, 0.5, '#fbf3df', 0.05],
      [-0.12, 1.36, 0.34, 0.44, '#f2c5b2', -0.06],
      [0.36, 1.28, 0.4, 0.54, '#fbf3df', 0.03],
      [0.68, 1.02, 0.26, 0.3, '#e7b93f', -0.08],
      [-0.52, 0.94, 0.4, 0.28, '#a9c9c5', 0.04],
      [0.06, 0.94, 0.5, 0.3, '#fbf3df', -0.03],
    ] as const)
      main.box(w, h, 0.012, c, { x, y, z: 0.055, rz: r });
  }),
  bleacher: model(({ main }) => {
    main.soft(12, 0.07, 0.45, '#b7bfc1', { y: 0.4, z: 0.05 });
    main.soft(12, 0.07, 0.45, '#b7bfc1', { y: 0.86, z: -0.62 });
    main.soft(12, 0.05, 0.4, '#8d979b', { y: 0.42, z: -0.42 });
    for (let x = -5.6; x <= 5.7; x += 1.6)
      main
        .box(0.07, 0.42, 0.07, IRON, { x, z: 0.1 })
        .box(0.07, 0.88, 0.07, IRON, { x, z: -0.62 })
        .box(0.05, 0.05, 1.1, IRON, { x, y: 0.05, z: -0.26 });
  }),
  feather: model(({ main }) => {
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      main.sphere(
        0.075 * (1.15 - Math.abs(t - 0.45) * 1.2),
        i % 2 ? '#f6cf5b' : '#ffdf80',
        {
          x: Math.sin(t * 1.5) * 0.06,
          y: 0.1 + t * 0.4,
          sz: 0.18,
          sy: 1.25,
          rz: -0.12 - t * 0.2,
        },
        8,
      );
    }
    main.cylinder(0.006, 0.012, 0.6, '#b98526', { y: -0.04, rz: -0.12 }, 5);
  }),
  ball: model(({ main }) => {
    main.sphere(0.22, '#fbfaf5', {}, 16);
    const phi = (1 + Math.sqrt(5)) / 2;
    for (const [x, y, z] of [
      [0, 1, phi],
      [0, 1, -phi],
      [0, -1, phi],
      [0, -1, -phi],
      [1, phi, 0],
      [1, -phi, 0],
      [-1, phi, 0],
      [-1, -phi, 0],
      [phi, 0, 1],
      [phi, 0, -1],
      [-phi, 0, 1],
      [-phi, 0, -1],
    ]) {
      const length = Math.hypot(x, y, z);
      main.sphere(
        0.075,
        '#2c3350',
        { x: (x / length) * 0.16, y: (y / length) * 0.16, z: (z / length) * 0.16 },
        8,
      );
    }
  }),
};
