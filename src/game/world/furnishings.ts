import * as THREE from 'three';
import type { FurnitureKind } from '../../../shared/world/furniture';
import { createRng, hashString } from '../../../shared/core/math';
import { GeoBuilder, type PartOptions } from '../render/geo';

const WOOD = '#d9c3a5';
const WOOD_LIGHT = '#eadcc6';
const WOOD_DARK = '#cbb3a0';
const BRASS = '#b9bfc1';
const METAL = '#8b9297';
const DARK = '#2a2d31';
const CREAM = '#e9e8e3';
const STONE = '#dcdad4';
const BOOKS = [
  '#7d3b33',
  '#33545a',
  '#b59a5a',
  '#333f58',
  '#5a6b4c',
  '#5c4450',
  '#d6cdb9',
  '#9a6b41',
];

const PRINTS = [
  ['#d9d2c0', '#3f5a63', '#7b8f86', '#b9b59c', '#c2703d'],
  ['#c9d3d6', '#2f3f55', '#5f7690', '#9fb0b8', '#e4b84c'],
  ['#e5d6bd', '#7a4a34', '#b5764a', '#d8a36a', '#8c2f28'],
  ['#dfe0d4', '#4c5f3f', '#7f9160', '#b4bd8b', '#f0e6c8'],
];

/** Oak and walnut parts go to their own geometry so that they can carry a photographed grain. */
class WoodRouter extends GeoBuilder {
  constructor(
    private readonly oak: GeoBuilder,
    private readonly walnut: GeoBuilder,
  ) {
    super();
  }

  override add(
    geometry: THREE.BufferGeometry,
    tint: string | THREE.Color,
    options: PartOptions = {},
    scale: [number, number, number] = [1, 1, 1],
    boxUv = false,
  ): this {
    if (tint === WOOD || tint === WOOD_LIGHT) this.oak.add(geometry, tint, options, scale, boxUv);
    else if (tint === WOOD_DARK) this.walnut.add(geometry, tint, options, scale, boxUv);
    else super.add(geometry, tint, options, scale, boxUv);
    return this;
  }
}

interface Kit {
  main: GeoBuilder;
  /** Screens, lamps, and signs that stay bright. */
  bright: GeoBuilder;
  accent: string;
  rng: () => number;
}

function legs(g: GeoBuilder, w: number, d: number, h: number, tint: string, size = 0.055): void {
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      g.box(size, h, size, tint, { x: (x * (w - size * 2)) / 2, z: (z * (d - size * 2)) / 2 });
}

function books(k: Kit, w: number, y: number, z: number, h: number): void {
  let x = -w / 2 + 0.03;
  while (x < w / 2 - 0.05) {
    const bw = 0.028 + k.rng() * 0.035;
    if (k.rng() < 0.09) {
      x += 0.1;
      continue;
    }
    k.main.box(bw, h * (0.68 + k.rng() * 0.28), 0.19, BOOKS[Math.floor(k.rng() * BOOKS.length)], {
      x: x + bw / 2,
      y,
      z,
    });
    x += bw + 0.004;
  }
}

function longTable(main: GeoBuilder): void {
  main.soft(3.2, 0.06, 0.9, WOOD, { y: 0.7 }, 0.02);
  for (const x of [-1.35, 1.35]) main.soft(0.1, 0.7, 0.7, WOOD_DARK, { x }, 0.02);
  main.box(2.6, 0.08, 0.06, WOOD_DARK, { y: 0.3 });
}

/** Every piece is drawn facing +Z at the origin, matching its size in the shared catalog. */
const DRAW: Partial<Record<FurnitureKind, (k: Kit) => void>> = {
  desk: ({ main }) => {
    main
      .soft(1.4, 0.05, 0.7, WOOD, { y: 0.71 }, 0.015)
      .soft(0.4, 0.6, 0.6, WOOD_DARK, { x: 0.45, y: 0.1 }, 0.02);
    for (const y of [0.18, 0.4])
      main.box(0.12, 0.02, 0.02, BRASS, { x: 0.45, y: y + 0.12, z: 0.31 });
    main
      .box(0.05, 0.71, 0.6, WOOD_DARK, { x: -0.65 })
      .soft(0.22, 0.02, 0.3, CREAM, { x: -0.2, y: 0.76 });
    main.cylinder(0.04, 0.035, 0.1, '#94473a', { x: 0.3, y: 0.76, z: 0.1 }, 10);
  },
  'student-desk': ({ main }) => {
    main.soft(0.7, 0.04, 0.55, WOOD_LIGHT, { y: 0.72 }, 0.015);
    legs(main, 0.66, 0.5, 0.72, METAL, 0.035);
    main.box(0.56, 0.1, 0.4, METAL, { y: 0.58 });
  },
  beanbag: ({ main, rng }) => {
    const tint = ['#94473a', '#c2a04e', '#3d5c60', '#664a57'][Math.floor(rng() * 4)];
    main
      .sphere(0.46, tint, { y: 0.24, sy: 0.6, shade: 0.7 }, 16)
      .sphere(0.32, tint, { y: 0.44, z: -0.2, sy: 0.8 }, 14);
  },
  'long-table': ({ main }) => longTable(main),
  'study-table': ({ main, bright }) => {
    longTable(main);
    // Library lamps: a round base, a thin stem, and a green glass shade.
    for (const x of [-0.8, 0.8]) {
      main
        .cylinder(0.075, 0.085, 0.02, '#a08444', { x, y: 0.76 }, 18)
        .cylinder(0.009, 0.009, 0.3, '#a08444', { x, y: 0.78 }, 8);
      bright.box(0.24, 0.006, 0.09, '#ffe9bd', { x, y: 1.066 });
      main
        .soft(0.3, 0.05, 0.14, '#24584a', { x, y: 1.07 }, 0.024)
        .soft(0.27, 0.035, 0.09, '#24584a', { x, y: 1.105 }, 0.017);
    }
  },
  bench: ({ main }) => {
    main.soft(3.2, 0.06, 0.4, WOOD_LIGHT, { y: 0.4 }, 0.02);
    for (const x of [-1.3, 0, 1.3]) main.soft(0.07, 0.4, 0.34, WOOD_DARK, { x }, 0.015);
  },
  bookshelf: (k) => {
    const { main } = k;
    main.box(2.6, 2.3, 0.05, WOOD_DARK, { z: -0.02 });
    for (const x of [-1.28, 1.28]) main.box(0.05, 2.3, 0.5, WOOD, { x });
    for (let i = 0; i < 6; i += 1) main.box(2.56, 0.04, 0.5, WOOD, { y: i * 0.452 });
    for (let i = 0; i < 5; i += 1)
      for (const z of [0.12, -0.14]) books(k, 2.44, 0.04 + i * 0.452, z, 0.34);
  },
  counter: ({ main, accent }) => {
    main
      .soft(3.4, 0.98, 0.72, CREAM, { shade: 0.85 }, 0.03)
      .soft(3.5, 0.07, 0.86, WOOD, { y: 0.98 }, 0.02);
    for (let i = 0; i < 9; i += 1)
      main.box(0.05, 0.86, 0.03, accent, { x: -1.6 + i * 0.4, y: 0.06, z: 0.365 });
    main
      .soft(0.5, 0.34, 0.03, DARK, { x: 0.8, y: 1.12, z: 0, rx: -0.2 })
      .box(0.06, 0.12, 0.06, DARK, { x: 0.8, y: 1.04, z: -0.03 });
    main.sphere(0.055, BRASS, { x: -0.6, y: 1.07, z: 0.18, sy: 0.7 }, 12);
  },
  'kitchen-counter': ({ main }) => {
    main
      .box(3.3, 0.1, 0.56, DARK)
      .box(3.4, 0.78, 0.62, WOOD_DARK, { y: 0.1 })
      .soft(3.44, 0.04, 0.68, STONE, { y: 0.88 }, 0.01)
      .box(3.44, 0.1, 0.02, STONE, { y: 0.92, z: -0.33 });
    for (const x of [-1.4, -0.84, 0.3, 0.86, 1.42])
      main
        .box(0.53, 0.74, 0.02, WOOD, { x, y: 0.12, z: 0.315 })
        .box(0.14, 0.014, 0.025, METAL, { x, y: 0.8, z: 0.335 });
    // Cooker with an oven below, and a sink with a tall tap.
    main
      .box(0.56, 0.74, 0.03, '#2c3033', { x: -0.27, y: 0.12, z: 0.315 })
      .box(0.42, 0.32, 0.034, '#11161a', { x: -0.27, y: 0.26, z: 0.316 })
      .box(0.46, 0.02, 0.04, METAL, { x: -0.27, y: 0.68, z: 0.34 })
      .box(0.54, 0.008, 0.5, '#15181b', { x: -0.27, y: 0.92 })
      .box(0.56, 0.006, 0.4, '#a8afb2', { x: 0.95, y: 0.92 })
      .box(0.48, 0.007, 0.32, '#6f777b', { x: 0.95, y: 0.92 })
      .cylinder(0.014, 0.016, 0.28, METAL, { x: 0.95, y: 0.92, z: -0.25 }, 10)
      .box(0.024, 0.02, 0.18, METAL, { x: 0.95, y: 1.19, z: -0.17 });
    for (const [x, z] of [
      [-0.4, -0.12],
      [-0.14, -0.12],
      [-0.4, 0.12],
      [-0.14, 0.12],
    ])
      main.torus(0.075, 0.006, '#6a3028', { x, y: 0.93, z, rx: Math.PI / 2 }, undefined, 20);
    main
      .cylinder(0.075, 0.06, 0.2, '#c8cccb', { x: -1.2, y: 0.92, z: -0.1 }, 16)
      .soft(0.36, 0.02, 0.24, WOOD_LIGHT, { x: 0.3, y: 0.92, z: 0.05 }, 0.006);
  },
  'food-counter': ({ main, bright, accent }) => {
    main
      .soft(3.6, 0.9, 0.95, accent, { shade: 0.82 }, 0.03)
      .soft(3.66, 0.06, 1, '#d7dcdc', { y: 0.9 }, 0.015);
    const foods = ['#d9793c', '#e7c35b', '#7fa94e', '#b5482f', '#f0dcb4'];
    for (let i = 0; i < 5; i += 1) {
      main.box(0.6, 0.05, 0.5, '#aab3b5', { x: -1.4 + i * 0.7, y: 0.95, z: 0.08 });
      for (let j = 0; j < 7; j += 1)
        main.sphere(
          0.08,
          foods[i],
          {
            x: -1.4 + i * 0.7 + ((j * 13) % 5) * 0.1 - 0.2,
            y: 1.01,
            z: ((j * 7) % 5) * 0.08 - 0.08,
            sy: 0.7,
          },
          7,
        );
    }
    for (const x of [-1.7, 1.7]) main.box(0.05, 0.75, 0.05, METAL, { x, y: 0.95, z: 0.38 });
    main
      .box(3.5, 0.03, 0.55, '#bcd3d6', { y: 1.42, z: 0.24, rx: 0.22 })
      .box(3.5, 0.08, 0.3, METAL, { y: 1.68, z: 0.36 });
    bright.box(3.3, 0.03, 0.16, '#ffdf9c', { y: 1.655, z: 0.36 });
  },
  'computer-desk': ({ main, bright, rng }) => {
    main.soft(1.3, 0.04, 0.7, WOOD_LIGHT, { y: 0.72 }, 0.015);
    legs(main, 1.24, 0.64, 0.72, METAL, 0.04);
    main
      .soft(0.62, 0.4, 0.035, DARK, { y: 0.9, z: 0.16 }, 0.012)
      .box(0.06, 0.16, 0.05, DARK, { y: 0.76, z: 0.17 })
      .soft(0.24, 0.015, 0.18, DARK, { y: 0.76, z: 0.17 }, 0.005);
    // Screens face the seat, which sits on the -Z side of the desk.
    bright.box(
      0.57,
      0.34,
      0.006,
      ['#7fc7d6', '#f0dfa8', '#a7d3a0', '#263a56'][Math.floor(rng() * 4)],
      { y: 0.935, z: 0.14 },
    );
    for (let i = 0; i < 5; i += 1)
      bright.box(0.18 + rng() * 0.26, 0.02, 0.006, '#f8fbf7', {
        x: -0.05,
        y: 1.19 - i * 0.05,
        z: 0.135,
      });
    main
      .soft(0.44, 0.02, 0.15, '#dfe3e0', { y: 0.76, z: -0.14 }, 0.006)
      .soft(0.06, 0.025, 0.1, '#dfe3e0', { x: -0.34, y: 0.76, z: -0.14 }, 0.01);
    main.soft(0.2, 0.42, 0.42, DARK, { x: 0.48, y: 0.05, z: 0.1 }, 0.01);
  },
  whiteboard: ({ main, rng }) => {
    main
      .box(4, 1.5, 0.06, '#b9c1c2', { y: 0.95 })
      .box(3.86, 1.36, 0.07, '#fbfcf9', { y: 1.02 })
      .box(3.4, 0.04, 0.14, '#b9c1c2', { y: 0.94, z: 0.06 });
    const ink = ['#34415a', '#94473a', '#3f6652', '#30343a'];
    /** Something that reads as handwriting from a few steps away, and says nothing. */
    const write = (x: number, y: number, width: number, tall: number, tint: string): void => {
      let at = x;
      while (at < x + width) {
        const word = 3 + Math.floor(rng() * 6);
        for (let i = 0; i < word && at < x + width; i += 1) {
          const high = tall * (rng() < 0.25 ? 1.5 : 0.8 + rng() * 0.3);
          main.box(0.008, high, 0.004, tint, { x: at, y, z: 0.036, rz: -0.2 + rng() * 0.35 });
          if (rng() < 0.75)
            main.box(tall * 0.6, 0.008, 0.004, tint, {
              x: at + tall * 0.28,
              y: y + (rng() < 0.5 ? 0 : high * 0.5),
              z: 0.036,
              rz: (rng() - 0.5) * 0.8,
            });
          at += tall * 0.62;
        }
        at += tall * 0.8;
      }
    };
    write(-1.8, 2.16, 1.1, 0.075, ink[0]);
    main.box(1.15, 0.009, 0.004, ink[0], { x: -1.23, y: 2.12, z: 0.036, rz: 0.01 });
    for (let i = 0; i < 5; i += 1)
      write(-1.72 + (i % 2) * 0.08, 1.93 - i * 0.16, 1 + rng() * 0.6, 0.05, ink[i === 3 ? 1 : 3]);
    if (rng() < 0.5) {
      // A curve between two axes.
      main
        .box(1.2, 0.01, 0.004, ink[3], { x: 1, y: 1.3, z: 0.036 })
        .box(0.01, 0.85, 0.004, ink[3], { x: 0.5, y: 1.24, z: 0.036 });
      const curve = (t: number): number => 1.36 + 0.55 * Math.exp(-(((t - 0.55) * 3.4) ** 2));
      for (let i = 0; i < 22; i += 1) {
        const [a, b] = [i / 22, (i + 1) / 22];
        const rise = curve(b) - curve(a);
        main.box(Math.hypot(1 / 22, rise) + 0.004, 0.012, 0.004, ink[1], {
          x: 0.52 + (a + b) / 2,
          y: (curve(a) + curve(b)) / 2,
          z: 0.037,
          rz: Math.atan2(rise, 1 / 22),
        });
      }
    } else
      // Boxes joined by arrows.
      for (let i = 0; i < 3; i += 1) {
        const [x, y] = [0.45 + i * 0.55, 1.86 - i * 0.24];
        for (const [dx, dy, wide, high] of [
          [0, 0, 0.4, 0.009],
          [0, 0.2, 0.4, 0.009],
          [-0.2, 0, 0.009, 0.2],
          [0.2, 0, 0.009, 0.2],
        ])
          main.box(wide, high, 0.004, ink[2], { x: x + dx, y: y + dy, z: 0.036 });
        write(x - 0.15, y + 0.08, 0.28, 0.04, ink[3]);
        if (i < 2)
          main.box(0.22, 0.01, 0.004, ink[1], { x: x + 0.29, y: y - 0.04, z: 0.036, rz: -0.75 });
      }
    for (const [x, c] of [
      [-0.4, '#94473a'],
      [-0.2, '#34415a'],
      [0, '#56713f'],
    ] as const)
      main.box(0.13, 0.025, 0.025, c, { x, y: 0.98, z: 0.09 });
    main.soft(0.14, 0.04, 0.05, '#3b4046', { x: 0.35, y: 0.98, z: 0.09 }, 0.008);
  },
  lectern: ({ main, bright }) => {
    main
      .soft(0.55, 1, 0.42, WOOD, { shade: 0.8 }, 0.03)
      .soft(0.7, 0.05, 0.5, WOOD_DARK, { y: 1.03, rx: 0.3 }, 0.02);
    bright.box(0.4, 0.012, 0.28, '#f6e7bd', { y: 1.085, rx: 0.3 });
    main.cylinder(0.13, 0.13, 0.03, BRASS, { y: 0.62, z: 0.205, rx: Math.PI / 2 }, 18);
  },
  treadmill: ({ main, bright }) => {
    main.soft(0.9, 0.2, 2, DARK, {}, 0.04).box(0.6, 0.02, 1.75, '#4a545b', { y: 0.2 });
    for (const x of [-0.36, 0.36])
      main
        .box(0.06, 1.15, 0.07, METAL, { x, y: 0.15, z: -0.78, rx: 0.1 })
        .box(0.05, 0.05, 0.62, METAL, { x, y: 1.05, z: -0.45 });
    main.soft(0.82, 0.32, 0.09, DARK, { y: 1.14, z: -0.68, rx: -0.45 }, 0.03);
    bright.box(0.4, 0.2, 0.01, '#8fd6c4', { y: 1.21, z: -0.625, rx: -0.45 });
  },
  bike: ({ main, bright }) => {
    main
      .box(0.5, 0.06, 0.12, METAL, { z: -0.5 })
      .box(0.5, 0.06, 0.12, METAL, { z: 0.5 })
      .box(0.09, 0.09, 1, METAL, { y: 0.08 });
    main
      .cylinder(0.26, 0.26, 0.09, DARK, { x: 0.045, y: 0.42, z: 0.32, rz: Math.PI / 2 }, 20)
      .box(0.08, 0.7, 0.08, '#94473a', { y: 0.12, z: -0.22, rx: -0.1 })
      .soft(0.26, 0.08, 0.3, DARK, { y: 0.84, z: -0.28 }, 0.035);
    main
      .box(0.08, 0.8, 0.08, '#94473a', { y: 0.2, z: 0.36, rx: 0.12 })
      .box(0.5, 0.04, 0.05, DARK, { y: 1.02, z: 0.46 });
    bright.box(0.2, 0.14, 0.01, '#8fd6c4', { y: 1.08, z: 0.45 });
  },
  'weight-bench': ({ main, accent }) => {
    main.soft(0.36, 0.1, 1.4, DARK, { y: 0.36 }, 0.04);
    for (const z of [-0.5, 0.5])
      main.box(0.5, 0.05, 0.07, METAL, { z }).box(0.07, 0.36, 0.07, METAL, { z });
    for (const x of [-0.32, 0.32]) main.box(0.06, 1.1, 0.06, METAL, { x, z: -0.62 });
    main.cylinder(0.018, 0.018, 1.7, '#c6cdce', { x: 0.85, y: 1.08, z: -0.6, rz: Math.PI / 2 }, 8);
    for (const x of [-0.72, -0.62, 0.62, 0.72])
      main.cylinder(
        0.19,
        0.19,
        0.05,
        Math.abs(x) > 0.7 ? accent : DARK,
        { x: x + 0.025, y: 1.08, z: -0.6, rz: Math.PI / 2 },
        18,
      );
  },
  'dumbbell-rack': ({ main }) => {
    for (const x of [-1.25, 1.25]) main.box(0.07, 1.1, 0.5, METAL, { x });
    for (const y of [0.25, 0.62, 0.98]) {
      main.box(2.5, 0.04, 0.34, METAL, { y, rx: 0.2 });
      for (let i = 0; i < 7; i += 1) {
        const r = 0.055 + y * 0.03;
        const x = -1.02 + i * 0.34;
        main.cylinder(
          0.014,
          0.014,
          0.2,
          '#c6cdce',
          { x, y: y + 0.09, z: -0.1, rx: Math.PI / 2 },
          6,
        );
        for (const z of [-0.12, 0.08])
          main.cylinder(r, r, 0.06, DARK, { x, y: y + 0.09, z, rx: Math.PI / 2 }, 8);
      }
    }
  },
  'climbing-wall': ({ main, rng }) => {
    main.box(7, 5.5, 0.5, '#b9b0a2', { shade: 0.85 });
    for (const [x, w, y, h, tilt] of [
      [-2, 2.4, 0.4, 2.6, 0.08],
      [1.7, 2.6, 1.8, 3, -0.05],
      [-1.1, 2, 3.2, 1.9, 0.05],
    ] as const)
      main.box(w, h, 0.4, '#a89d8c', { x, y, z: 0.14, rx: tilt });
    // Plywood panels are bolted on in a grid, with a coloured band at the foot.
    for (let x = -2.625; x < 3; x += 1.75)
      for (let y = 0; y < 5.4; y += 1.375)
        main.box(1.735, 1.36, 0.02, y < 1 ? '#5d7482' : '#cbb595', { x, y, z: 0.25 });
    const holds = ['#b8392c', '#e0ab27', '#2c7f86', '#7a3f7c', '#2f6cb5', '#4d8b3c'];
    for (let i = 0; i < 130; i += 1)
      main.sphere(
        0.06 + rng() * 0.1,
        holds[i % 6],
        {
          x: rng() * 6.6 - 3.3,
          y: 0.3 + rng() * 5,
          z: 0.34 + rng() * 0.05,
          sy: 0.7,
          rz: rng() * 3,
        },
        7,
      );
    main.cylinder(0.012, 0.012, 5.2, '#ab7340', { x: 0.4, y: 0.2, z: 0.46 }, 5);
  },
  locker: ({ main, accent }) => {
    main.box(2.4, 2, 0.46, accent, { shade: 0.85 });
    for (let i = 0; i < 6; i += 1) {
      const x = -1 + i * 0.4;
      main.box(0.375, 1.9, 0.03, new THREE.Color(accent).multiplyScalar(i % 2 ? 1.1 : 1.22), {
        x,
        y: 0.05,
        z: 0.23,
      });
      for (let v = 0; v < 3; v += 1)
        main.box(0.2, 0.02, 0.012, DARK, { x, y: 1.66 + v * 0.06, z: 0.247 });
      main.box(0.03, 0.12, 0.03, '#d8dcd8', { x: x + 0.13, y: 0.95, z: 0.25 });
    }
  },
  bed: ({ main, accent, rng }) => {
    main
      .soft(1.1, 0.3, 2.1, WOOD, { y: 0.08 }, 0.03)
      .soft(1.02, 0.18, 2, CREAM, { y: 0.34 }, 0.06)
      .box(1.1, 1, 0.07, WOOD_DARK, { z: -1.02 });
    const quilt = [accent, '#94473a', '#6b7f5c', '#664a57'][Math.floor(rng() * 4)];
    main
      .soft(1.08, 0.12, 1.36, quilt, { y: 0.45, z: 0.34 }, 0.05)
      .box(1.09, 0.02, 0.16, CREAM, { y: 0.565, z: -0.24 })
      .soft(0.7, 0.14, 0.4, '#fffaf0', { y: 0.49, z: -0.74 }, 0.06);
  },
  wardrobe: ({ main }) => {
    main.box(1.1, 2.1, 0.58, WOOD, { shade: 0.85 });
    for (const x of [-0.27, 0.27])
      main
        .box(0.5, 1.9, 0.03, WOOD_LIGHT, { x, y: 0.1, z: 0.29 })
        .sphere(0.025, BRASS, { x: x * 0.3, y: 1.05, z: 0.32 }, 8);
  },
  dresser: ({ main }) => {
    main.box(1, 0.92, 0.48, WOOD, { shade: 0.85 });
    for (let i = 0; i < 3; i += 1)
      main
        .box(0.9, 0.25, 0.03, WOOD_LIGHT, { y: 0.07 + i * 0.285, z: 0.24 })
        .sphere(0.022, BRASS, { y: 0.2 + i * 0.285, z: 0.27 }, 8);
    main
      .box(0.26, 0.34, 0.03, '#c2a04e', { x: -0.2, y: 0.94, z: -0.08, rx: -0.15 })
      .box(0.2, 0.27, 0.035, '#8fb9c4', { x: -0.2, y: 0.975, z: -0.078, rx: -0.15 })
      .cylinder(0.05, 0.04, 0.12, '#94473a', { x: 0.25, y: 0.94 }, 10)
      .sphere(0.1, '#56713f', { x: 0.25, y: 1.12 }, 8);
  },
  'floor-lamp': ({ main, bright }) => {
    main.cylinder(0.14, 0.15, 0.03, DARK, {}, 16).cylinder(0.015, 0.015, 1.45, '#c79a3d', {}, 8);
    bright.cylinder(0.13, 0.2, 0.28, '#ffe6b0', { y: 1.42 }, 18);
  },
  vending: ({ main, bright }) => {
    main
      .soft(1, 2, 0.85, '#94473a', { shade: 0.85 }, 0.04)
      .box(0.64, 1.3, 0.02, '#26313a', { x: -0.11, y: 0.55, z: 0.42 });
    for (let r = 0; r < 5; r += 1)
      for (let c = 0; c < 5; c += 1)
        bright.box(0.085, 0.16, 0.012, BOOKS[(r * 3 + c * 5) % BOOKS.length], {
          x: -0.36 + c * 0.125,
          y: 0.62 + r * 0.245,
          z: 0.432,
        });
    bright.box(0.16, 0.24, 0.012, '#f7e6b4', { x: 0.34, y: 1.25, z: 0.43 });
    main.box(0.6, 0.16, 0.02, DARK, { x: -0.11, y: 0.22, z: 0.42 });
  },
  fridge: ({ main }) => {
    main
      .soft(0.6, 1.1, 0.58, '#e6e9e6', { shade: 0.85 }, 0.04)
      .box(0.5, 0.012, 0.6, '#aab3b5', { y: 0.74 })
      .box(0.03, 0.26, 0.05, METAL, { x: -0.22, y: 0.4, z: 0.3 });
    main.box(0.1, 0.13, 0.012, '#c2a04e', { x: 0.1, y: 0.87, z: 0.295, rz: 0.1 });
  },
  'pool-table': ({ main }) => {
    main
      .soft(2.6, 0.22, 1.4, WOOD_DARK, { y: 0.62 }, 0.05)
      .box(2.34, 0.03, 1.14, '#2f7f5e', { y: 0.82 });
    legs(main, 2.4, 1.2, 0.64, WOOD_DARK, 0.14);
    for (const x of [-1.2, 0, 1.2])
      for (const z of [-0.6, 0.6]) main.cylinder(0.07, 0.07, 0.02, DARK, { x, y: 0.835, z }, 12);
    ['#c2a04e', '#34415a', '#94473a', '#664a57', '#ab7340', '#3d5c60'].forEach((tint, i) =>
      main.sphere(
        0.035,
        tint,
        {
          x: 0.55 + (i > 0 ? 0.07 : 0) + (i > 2 ? 0.07 : 0),
          y: 0.885,
          z: [0, -0.04, 0.04, -0.08, 0, 0.08][i],
        },
        10,
      ),
    );
    main
      .sphere(0.035, '#fffdf5', { x: -0.65, y: 0.885 }, 10)
      .cylinder(0.008, 0.014, 1.3, WOOD_LIGHT, { x: 0.35, y: 0.868, z: 0.36, rz: Math.PI / 2 }, 6);
  },
  arcade: ({ main, bright }) => {
    main
      .soft(0.8, 0.95, 0.8, '#34415a', { shade: 0.85 }, 0.03)
      .soft(0.8, 0.95, 0.42, '#34415a', { y: 0.92, z: -0.18 }, 0.03)
      .box(0.74, 0.06, 0.4, DARK, { y: 0.95, z: 0.16, rx: 0.2 });
    bright
      .box(0.6, 0.46, 0.012, '#6fa39a', { y: 1.1, z: 0.045, rx: -0.12 })
      .box(0.7, 0.2, 0.012, '#e8c26a', { y: 1.63, z: 0.042 });
    for (const [x, y] of [
      [-0.12, 1.32],
      [0.05, 1.42],
      [0.16, 1.3],
      [-0.02, 1.2],
    ])
      bright.box(0.07, 0.05, 0.012, '#fff7da', { x, y, z: 0.055 });
    main
      .cylinder(0.012, 0.012, 0.09, METAL, { x: -0.2, y: 1, z: 0.18 }, 6)
      .sphere(0.03, '#94473a', { x: -0.2, y: 1.1, z: 0.18 }, 8);
    for (const x of [0.05, 0.14, 0.23])
      main.sphere(0.025, '#c2a04e', { x, y: 1.0, z: 0.2, sy: 0.6 }, 8);
  },
  piano: ({ main }) => {
    main
      .soft(1.6, 1.2, 0.42, '#241a16', { z: -0.12 }, 0.03)
      .soft(1.5, 0.09, 0.42, '#241a16', { y: 0.66, z: 0.16 }, 0.02)
      .box(1.36, 0.025, 0.2, '#fffbf0', { y: 0.745, z: 0.22 });
    for (let i = 0; i < 24; i += 1)
      if (![2, 6, 9, 13, 16, 20].includes(i))
        main.box(0.03, 0.025, 0.11, '#26211e', { x: -0.65 + i * 0.0565, y: 0.768, z: 0.175 });
    for (const x of [-0.68, 0.68]) main.box(0.08, 0.66, 0.08, '#241a16', { x, z: 0.3 });
    main.box(0.44, 0.28, 0.012, CREAM, { y: 0.86, z: 0.115, rx: -0.12 });
  },
  'notice-board': ({ main, rng }) => {
    main
      .soft(2.2, 1.2, 0.07, WOOD_DARK, { y: 1 }, 0.02)
      .box(2.06, 1.06, 0.08, '#b18a5d', { y: 1.07 });
    for (let i = 0; i < 9; i += 1) {
      const x = -0.8 + (i % 5) * 0.4;
      const y = i < 5 ? 1.64 : 1.18;
      main.box(
        0.26 + rng() * 0.08,
        0.34 + rng() * 0.07,
        0.01,
        [CREAM, '#e4cfc4', '#c0d0d2', '#e6dcb4'][i % 4],
        { x: x + (i >= 5 ? 0.2 : 0), y, z: 0.045, rz: (rng() - 0.5) * 0.16 },
      );
    }
  },
  'clothes-rack': ({ main }) => {
    for (const x of [-0.9, 0.9])
      main.cylinder(0.02, 0.02, 1.5, METAL, { x }, 8).box(0.05, 0.03, 0.6, METAL, { x });
    main.cylinder(0.02, 0.02, 1.84, METAL, { x: 0.92, y: 1.48, rz: Math.PI / 2 }, 8);
    const tints = ['#3d5c60', '#94473a', '#c2a04e', '#34415a', '#f0e6d0'];
    for (let i = 0; i < 12; i += 1)
      main
        .soft(0.055, 0.62, 0.48, tints[i % 5], { x: -0.77 + i * 0.14, y: 0.76 }, 0.025)
        .box(0.012, 0.1, 0.02, METAL, { x: -0.77 + i * 0.14, y: 1.38 });
  },
  'book-table': (k) => {
    k.main
      .soft(1.8, 0.05, 1, WOOD_LIGHT, { y: 0.72 }, 0.015)
      .soft(1.6, 0.7, 0.8, WOOD_DARK, {}, 0.02);
    for (let i = 0; i < 6; i += 1) {
      const n = 2 + Math.floor(k.rng() * 4);
      for (let j = 0; j < n; j += 1)
        k.main.soft(
          0.3,
          0.04,
          0.22,
          BOOKS[(i * 3 + j) % BOOKS.length],
          {
            x: -0.6 + (i % 3) * 0.6,
            y: 0.77 + j * 0.04,
            z: i < 3 ? -0.22 : 0.22,
            ry: (k.rng() - 0.5) * 0.3,
          },
          0.006,
        );
    }
  },
  painting: ({ main, rng }) => {
    // Our own prints in a thin frame with a wide mount.
    const upright = rng() < 0.45;
    const [w, h] = upright ? [0.8, 1.1] : [1.4, 0.95];
    const [pw, ph] = [w - 0.24, h - 0.24];
    const low = 0.62 - h / 2;
    const foot = low + 0.12;
    main
      .box(w, h, 0.03, rng() < 0.5 ? DARK : WOOD_DARK, { y: low })
      .box(w - 0.05, h - 0.05, 0.034, '#f3f1ea', { y: low + 0.025 });
    const tints = PRINTS[Math.floor(rng() * PRINTS.length)];
    main.box(pw, ph, 0.036, tints[0], { y: foot });
    const disc = (x: number, y: number, r: number, tint: string, z: number): void => {
      main.cylinder(r, r, 0.002, tint, { x, y, z, rx: Math.PI / 2 }, 32);
    };
    const kind = Math.floor(rng() * 4);
    if (kind === 0) {
      // Ridges behind ridges, under a sun.
      disc((rng() - 0.5) * pw * 0.5, foot + ph * 0.72, ph * 0.1, tints[4], 0.019);
      for (let i = 1; i < 4; i += 1)
        for (let k = 0; k < 14; k += 1) {
          const x = ((k + 0.5) / 14 - 0.5) * pw;
          const top =
            ph * (0.62 - i * 0.14) + Math.sin(k * (0.5 + i * 0.23) + i * 2.1 + w) * ph * 0.07;
          main.box(pw / 14 + 0.001, top, 0.036 + i * 0.002, tints[i], { x, y: foot });
        }
    } else if (kind === 1) {
      // A grid of squares, some with a circle.
      const [columns, rows] = upright ? [3, 5] : [5, 3];
      const size = Math.min(pw / columns, ph / rows);
      for (let c = 0; c < columns; c += 1)
        for (let r = 0; r < rows; r += 1) {
          const x = (c - (columns - 1) / 2) * size;
          const y = foot + ph / 2 + (r - rows / 2) * size;
          main.box(size * 0.94, size * 0.94, 0.038, tints[1 + Math.floor(rng() * 3)], { x, y });
          if (rng() < 0.45)
            disc(x, y + size * 0.47, size * (0.18 + rng() * 0.2), tints[rng() < 0.4 ? 4 : 0], 0.02);
        }
    } else if (kind === 2) {
      // Stems with round leaves.
      const stems = upright ? 3 : 5;
      for (let k = 0; k < stems; k += 1) {
        const x = ((k + 0.5) / stems - 0.5) * pw * 0.86;
        const tall = ph * (0.5 + rng() * 0.38);
        const tint = tints[1 + (k % 3)];
        main.box(0.008, tall, 0.038, tint, { x, y: foot });
        for (let y = tall * 0.25; y < tall; y += 0.075)
          for (const side of [-1, 1])
            main.box(0.075, 0.03, 0.0385, tint, {
              x: x + side * 0.036,
              y: foot + y,
              rz: side * 0.7,
            });
        disc(x, foot + tall, 0.03 + rng() * 0.02, tints[4], 0.0205);
      }
    } else {
      // Large circles that overlap.
      const base = Math.min(pw, ph);
      for (let i = 0; i < 4; i += 1) {
        const r = base * (0.34 - i * 0.055);
        disc(
          (rng() - 0.5) * (pw - r * 2),
          foot + r + rng() * (ph - r * 2),
          r,
          tints[1 + (i % 4)],
          0.019 + i * 0.0015,
        );
      }
    }
  },
  tv: ({ main, bright }) => {
    main.soft(2, 1.15, 0.08, DARK, { y: 1.15 }, 0.02);
    bright
      .box(1.88, 1.03, 0.012, '#1d2a38', { y: 1.21, z: 0.04 })
      .box(0.9, 0.07, 0.012, '#dfe6ec', { x: -0.38, y: 2.02, z: 0.043 })
      .box(1.7, 0.008, 0.012, '#c2a04e', { y: 1.95, z: 0.043 });
    // A timetable: time, event, room.
    for (let i = 0; i < 5; i += 1) {
      const y = 1.82 - i * 0.12;
      bright
        .box(0.16, 0.035, 0.012, '#c2a04e', { x: -0.77, y, z: 0.043 })
        .box([0.72, 0.54, 0.8, 0.62, 0.47][i], 0.035, 0.012, '#aab8c4', {
          x: -0.6 + [0.72, 0.54, 0.8, 0.62, 0.47][i] / 2,
          y,
          z: 0.043,
        })
        .box(0.22, 0.035, 0.012, '#7f909e', { x: 0.72, y, z: 0.043 });
    }
  },
  'server-rack': ({ main, bright, rng }) => {
    main.box(0.8, 2.1, 0.9, DARK);
    for (let i = 0; i < 13; i += 1) {
      main.box(0.68, 0.11, 0.02, '#46525a', { y: 0.12 + i * 0.147, z: 0.45 });
      for (let j = 0; j < 4; j += 1)
        bright.box(0.02, 0.02, 0.012, rng() < 0.7 ? '#8ff0b2' : '#ffc65c', {
          x: 0.13 + j * 0.05,
          y: 0.165 + i * 0.147,
          z: 0.462,
        });
    }
  },
  workbench: ({ main, bright, rng }) => {
    main.soft(2.2, 0.08, 0.9, WOOD_LIGHT, { y: 0.84 }, 0.015);
    legs(main, 2.1, 0.8, 0.84, METAL, 0.08);
    main.box(2, 0.04, 0.7, METAL, { y: 0.25 });
    // A vice at the corner, a mat to cut on, and what the last group left out.
    main.at(-0.9, 0.92, 0.3, 0, () =>
      main
        .box(0.16, 0.035, 0.18, '#3d5a73', {})
        .box(0.13, 0.12, 0.05, '#3d5a73', { y: 0.035, z: -0.03 })
        .box(0.13, 0.12, 0.05, '#3d5a73', { y: 0.035, z: 0.07 })
        .cylinder(0.011, 0.011, 0.2, METAL, { y: 0.09, z: 0.1, rx: Math.PI / 2 }, 8)
        .cylinder(0.006, 0.006, 0.16, METAL, { x: 0.08, y: 0.09, z: 0.27, rz: Math.PI / 2 }, 6),
    );
    main
      .box(0.6, 0.004, 0.42, '#3f6652', { x: 0.05, y: 0.92, z: 0.12 })
      .box(0.5, 0.004, 0.035, '#c4c9cb', { x: 0.08, y: 0.924, z: 0.24, ry: 0.12 });
    const pick = rng();
    if (pick < 0.4) {
      // A small 3D printer with a piece half done.
      main.at(0.72, 0.92, -0.08, 0, () => {
        main
          .soft(0.42, 0.07, 0.42, DARK, {}, 0.012)
          .box(0.03, 0.44, 0.03, '#6f767b', { x: -0.17, y: 0.07, z: -0.1 })
          .box(0.03, 0.44, 0.03, '#6f767b', { x: 0.17, y: 0.07, z: -0.1 })
          .box(0.37, 0.03, 0.03, '#6f767b', { y: 0.49, z: -0.1 })
          .box(0.35, 0.02, 0.02, METAL, { y: 0.27, z: -0.085 })
          .soft(0.07, 0.08, 0.06, '#c9702f', { x: 0.03, y: 0.22, z: -0.05 }, 0.01)
          .box(0.26, 0.008, 0.26, '#22262a', { y: 0.095, z: 0.02 })
          .cylinder(0.045, 0.06, 0.09, '#c9702f', { x: 0.03, y: 0.103, z: 0.0 }, 18)
          .torus(0.07, 0.022, '#c9702f', { x: 0, y: 0.6, z: -0.1, ry: Math.PI / 2 });
        bright.box(0.09, 0.035, 0.002, '#7fc3d8', { x: 0.11, y: 0.02, z: 0.211, rx: 0 });
      });
    } else if (pick < 0.75) {
      // A cordless drill lying on its side.
      main.at(0.66, 0.92, 0.12, 0.6, () =>
        main
          .cylinder(0.036, 0.036, 0.16, '#d08a2c', { x: 0.08, y: 0.04, rz: Math.PI / 2 }, 14)
          .cylinder(0.028, 0.018, 0.05, DARK, { x: -0.08, y: 0.04, rz: Math.PI / 2 }, 14)
          .cylinder(0.004, 0.004, 0.08, METAL, { x: -0.13, y: 0.04, rz: Math.PI / 2 }, 6)
          .soft(0.045, 0.04, 0.13, DARK, { x: 0.04, y: 0.02, z: 0.085 }, 0.012)
          .soft(0.08, 0.055, 0.06, DARK, { x: 0.04, y: 0.012, z: 0.17 }, 0.01),
      );
    } else {
      main.at(0.66, 0.92, 0.05, -0.2, () => {
        main
          .soft(0.44, 0.14, 0.2, '#8f3a30', {}, 0.012)
          .soft(0.45, 0.05, 0.21, '#7c2f27', { y: 0.14 }, 0.012)
          .box(0.05, 0.05, 0.012, METAL, { x: -0.13, y: 0.115, z: 0.104 })
          .box(0.05, 0.05, 0.012, METAL, { x: 0.13, y: 0.115, z: 0.104 })
          .box(0.18, 0.018, 0.024, DARK, { y: 0.235 });
        for (const x of [-0.085, 0.085]) main.box(0.016, 0.05, 0.022, DARK, { x, y: 0.19 });
      });
    }
    ['#c2a04e', '#8f3a30', '#3d5a73'].forEach((tint, i) =>
      main.at(-0.45 + i * 0.06, 0.92, -0.22 + i * 0.02, 0.3 + rng() * 0.3, () =>
        main
          .cylinder(0.014, 0.014, 0.09, tint, { y: 0.014, rx: Math.PI / 2 }, 10)
          .cylinder(0.004, 0.004, 0.1, METAL, { y: 0.014, z: 0.095, rx: Math.PI / 2 }, 6),
      ),
    );
    main
      .cylinder(0.05, 0.05, 0.12, '#59646b', { x: -0.62, y: 0.92, z: -0.25 }, 16)
      .cylinder(0.004, 0.004, 0.19, '#c2a04e', { x: -0.61, y: 0.93, z: -0.26, rz: 0.12 }, 6)
      .cylinder(0.004, 0.004, 0.18, '#2f4a63', { x: -0.63, y: 0.93, z: -0.23, rz: -0.14 }, 6);
  },
  printer: ({ main, bright }) => {
    main.soft(0.66, 0.6, 0.66, WOOD_DARK, {}, 0.02);
    for (const x of [-0.31, 0.31])
      for (const z of [-0.31, 0.31]) main.box(0.045, 0.78, 0.045, '#ab7340', { x, y: 0.6, z });
    main
      .box(0.66, 0.05, 0.66, '#ab7340', { y: 1.35 })
      .box(0.5, 0.02, 0.5, DARK, { y: 0.68 })
      .box(0.6, 0.03, 0.03, METAL, { y: 1.05 });
    bright.box(0.52, 0.02, 0.02, '#fff0c4', { y: 1.33, z: 0.25 });
    main
      .sphere(0.07, '#6fa39a', { y: 0.78, sy: 1.2 }, 10)
      .sphere(0.055, '#6fa39a', { y: 0.88 }, 10);
  },
  trash: ({ main }) => {
    main
      .cylinder(0.19, 0.16, 0.62, '#5b6a62', { shade: 0.8 }, 16)
      .cylinder(0.09, 0.2, 0.08, DARK, { y: 0.62 }, 16);
  },
  washer: ({ main }) => {
    main
      .soft(0.74, 1, 0.68, '#eceeea', { shade: 0.88 }, 0.03)
      .torus(0.21, 0.035, METAL, { y: 0.46, z: 0.34 }, undefined, 22)
      .cylinder(0.19, 0.19, 0.02, '#53707c', { y: 0.46, z: 0.335, rx: Math.PI / 2 }, 20)
      .box(0.66, 0.13, 0.02, '#c9d0cf', { y: 0.83, z: 0.34 })
      .cylinder(0.035, 0.035, 0.03, METAL, { x: 0.22, y: 0.895, z: 0.35, rx: Math.PI / 2 }, 12);
  },
  'rug-round': ({ main, accent }) => {
    main
      .cylinder(1.8, 1.8, 0.012, accent, {}, 36)
      .cylinder(1.5, 1.5, 0.015, '#d8cfbd', {}, 34)
      .cylinder(1.36, 1.36, 0.018, accent, {}, 34)
      .cylinder(0.6, 0.6, 0.021, '#c2a04e', {}, 28);
  },
  'rug-long': ({ main, accent }) => {
    main.box(5, 0.012, 3, accent).box(4.7, 0.015, 2.7, '#d8cfbd').box(4.4, 0.018, 2.4, accent);
  },
  mat: ({ main, accent }) => {
    main
      .soft(3, 0.02, 2, accent, {}, 0.008)
      .box(2.7, 0.023, 1.7, new THREE.Color(accent).multiplyScalar(1.25));
  },
  'info-desk': ({ main, bright, accent }) => {
    main
      .box(3.6, 0.08, 0.78, DARK, { z: 0.02 })
      .soft(3.5, 0.94, 0.7, WOOD, { y: 0.08 }, 0.015)
      .soft(3.6, 0.05, 0.42, STONE, { y: 1.05, z: 0.2 }, 0.012)
      .soft(3.5, 0.04, 0.5, STONE, { y: 0.73, z: -0.2 }, 0.01)
      .box(3.5, 0.08, 0.02, accent, { y: 0.92, z: 0.36 })
      .soft(0.54, 0.34, 0.03, DARK, { x: -0.7, y: 0.98, z: -0.22 }, 0.01)
      .box(0.05, 0.22, 0.05, METAL, { x: -0.7, y: 0.77, z: -0.24 })
      .soft(0.24, 0.05, 0.18, DARK, { x: 0.6, y: 1.1, z: 0.2 }, 0.012);
    bright.box(0.5, 0.29, 0.006, '#a9bfd0', { x: -0.7, y: 1.005, z: -0.238 });
    main.soft(0.3, 0.02, 0.22, CREAM, { x: 1.2, y: 1.1, z: 0.2 }, 0.004);
  },
  'lab-bench': ({ main, rng }) => {
    main
      .soft(3, 0.035, 1.1, '#26292c', { y: 0.885 }, 0.008)
      .box(2.7, 0.78, 0.84, CREAM, { y: 0.1, shade: 0.9 })
      .box(2.6, 0.1, 0.74, DARK);
    for (let i = 0; i < 6; i += 1)
      for (const z of [-0.425, 0.425])
        main
          .box(0.42, 0.72, 0.012, '#dcdeda', { x: -1.125 + i * 0.45, y: 0.13, z })
          .box(0.12, 0.012, 0.02, METAL, { x: -1.125 + i * 0.45, y: 0.76, z: z * 1.02 });
    // Shared services down the middle: sink, taps, and a power rail.
    main
      .box(0.44, 0.006, 0.34, '#9aa1a4', { x: 1.1, y: 0.92 })
      .cylinder(0.012, 0.014, 0.28, METAL, { x: 1.1, y: 0.92, z: -0.22 }, 8)
      .cylinder(0.01, 0.01, 0.14, METAL, { x: 1.1, y: 1.19, z: -0.22, rx: Math.PI / 2 }, 8)
      .soft(1.7, 0.09, 0.09, '#b9bfc0', { x: -0.2, y: 0.92 }, 0.01);
    for (const x of [-0.8, -0.4, 0, 0.4])
      main.box(0.07, 0.045, 0.004, '#5d6468', { x, y: 0.94, z: 0.046 });
    const glass = '#cfdde0';
    const liquids = ['#5b8fae', '#a8587a', '#c79a3c', '#5f8d68'];
    const pour = (): string => liquids[Math.floor(rng() * liquids.length)];
    // Flasks and beakers, each with something in it.
    for (const [x, z] of [
      [-1.15 + rng() * 0.1, 0.3],
      [-0.2 + rng() * 0.2, -0.32],
    ])
      main
        .cylinder(0.044, 0.062, 0.05, pour(), { x, y: 0.922, z }, 18)
        .cylinder(0.018, 0.044, 0.055, glass, { x, y: 0.972, z }, 18)
        .cylinder(0.018, 0.018, 0.045, glass, { x, y: 1.027, z }, 14)
        .cylinder(0.022, 0.022, 0.006, glass, { x, y: 1.072, z }, 14);
    for (const [x, z, size] of [
      [-0.92, 0.34, 1],
      [-0.8, 0.24, 0.7],
      [0.05, -0.28, 1.1],
    ])
      main
        .cylinder(0.04 * size, 0.04 * size, 0.045 * size, pour(), { x, y: 0.922, z }, 18)
        .cylinder(
          0.04 * size,
          0.04 * size,
          0.055 * size,
          glass,
          { x, y: 0.922 + 0.045 * size, z },
          18,
        );
    main.at(0.62, 0.92, 0.3, 0.2, () => {
      main.box(0.26, 0.012, 0.07, WOOD, {}).box(0.26, 0.012, 0.07, WOOD, { y: 0.075 });
      for (const x of [-0.124, 0.124]) main.box(0.012, 0.09, 0.07, WOOD, { x });
      for (let i = 0; i < 6; i += 1)
        main
          .cylinder(0.009, 0.009, 0.06, pour(), { x: -0.095 + i * 0.038, y: 0.012 }, 8)
          .cylinder(0.009, 0.009, 0.07, glass, { x: -0.095 + i * 0.038, y: 0.072 }, 8);
    });
    // A burner on its gas line, or a scale.
    if (rng() < 0.5)
      main
        .cylinder(0.05, 0.055, 0.016, '#565d61', { x: -0.45, y: 0.92, z: 0.32 }, 18)
        .cylinder(0.01, 0.01, 0.13, '#b08a4e', { x: -0.45, y: 0.936, z: 0.32 }, 10)
        .cylinder(0.014, 0.014, 0.02, '#7e8589', { x: -0.45, y: 0.955, z: 0.32 }, 10)
        .cylinder(0.006, 0.006, 0.2, '#c46b3a', { x: -0.45, y: 0.93, z: 0.12, rx: Math.PI / 2 }, 6);
    else
      main
        .soft(0.2, 0.05, 0.24, '#e4e6e5', { x: -0.45, y: 0.92, z: 0.28 }, 0.012)
        .cylinder(0.065, 0.065, 0.008, METAL, { x: -0.45, y: 0.975, z: 0.25 }, 22)
        .box(0.09, 0.004, 0.03, '#26302c', { x: -0.45, y: 0.969, z: 0.36 });
  },
  'fume-hood': ({ main, bright }) => {
    main
      .box(1.8, 0.88, 0.76, CREAM, { shade: 0.9 })
      .box(1.8, 0.05, 0.8, '#26292c', { y: 0.88 })
      .box(0.12, 1.1, 0.76, '#d6d9d8', { x: -0.84, y: 0.93 })
      .box(0.12, 1.1, 0.76, '#d6d9d8', { x: 0.84, y: 0.93 })
      .box(1.56, 1.1, 0.03, '#c3c8c8', { y: 0.93, z: -0.36 })
      .box(1.8, 0.4, 0.76, '#d6d9d8', { y: 2 })
      .box(1.56, 0.05, 0.03, METAL, { y: 1.42, z: 0.34 })
      .box(1.56, 0.56, 0.008, '#b4c6cb', { y: 1.46, z: 0.33 });
    bright.box(1.3, 0.02, 0.1, '#f6fbff', { y: 1.99 });
  },
  'conference-table': ({ main }) => {
    main.soft(3.6, 0.045, 1.3, WOOD_DARK, { y: 0.705 }, 0.015);
    for (const x of [-1.1, 1.1])
      main
        .soft(0.12, 0.68, 0.62, DARK, { x, y: 0.02 }, 0.02)
        .soft(0.5, 0.03, 0.9, DARK, { x }, 0.01);
    main.soft(0.36, 0.03, 0.16, DARK, { y: 0.75 }, 0.01);
  },
  'toilet-stall': ({ main }) => {
    const panel = '#8b9196';
    for (const x of [-0.485, 0.485]) main.box(0.025, 1.65, 1.46, panel, { x, y: 0.3 });
    for (const x of [-0.42, 0.42]) main.box(0.14, 1.65, 0.03, panel, { x, y: 0.3, z: 0.72 });
    main
      .box(0.7, 1.62, 0.025, panel, { y: 0.32, z: 0.71 })
      .box(1, 0.05, 0.05, '#b9bfc2', { y: 1.95, z: 0.72 })
      .box(0.02, 0.1, 0.02, METAL, { x: 0.28, y: 1.02, z: 0.735 })
      .box(0.99, 1.65, 0.02, panel, { y: 0.3, z: -0.735 })
      .cylinder(0.11, 0.14, 0.24, '#f2f3f1', { z: -0.36, sz: 1.35 }, 18)
      .cylinder(0.185, 0.11, 0.17, '#f2f3f1', { y: 0.22, z: -0.33, sz: 1.3 }, 22)
      .cylinder(0.195, 0.195, 0.025, '#dfe1df', { y: 0.39, z: -0.33, sz: 1.28 }, 24)
      .cylinder(0.12, 0.12, 0.004, '#6f7679', { y: 0.415, z: -0.31, sz: 1.35 }, 20)
      .soft(0.38, 0.36, 0.17, '#f2f3f1', { y: 0.38, z: -0.63 }, 0.03)
      .soft(0.4, 0.03, 0.19, '#e6e8e6', { y: 0.74, z: -0.63 }, 0.012)
      .box(0.05, 0.015, 0.02, METAL, { x: -0.12, y: 0.66, z: -0.535 });
    for (const x of [-0.485, 0.485]) main.box(0.04, 0.3, 0.04, METAL, { x, z: 0.72 });
  },
  'sink-counter': ({ main }) => {
    main
      .soft(2.4, 0.05, 0.58, STONE, { y: 0.82 }, 0.01)
      .box(2.4, 0.14, 0.02, STONE, { y: 0.68, z: 0.28 })
      .box(2.4, 0.12, 0.02, STONE, { y: 0.87, z: -0.28 })
      .box(2.3, 0.86, 0.02, '#b9c6ca', { y: 1.15, z: -0.29 })
      .box(2.36, 0.92, 0.014, METAL, { y: 1.12, z: -0.295 });
    for (const x of [-0.8, 0, 0.8])
      main
        .cylinder(0.2, 0.17, 0.012, '#f4f5f3', { x, y: 0.867 }, 20)
        .cylinder(0.14, 0.1, 0.004, '#c9cdcc', { x, y: 0.879 }, 18)
        .cylinder(0.013, 0.015, 0.16, METAL, { x, y: 0.87, z: -0.2 }, 8)
        .box(0.022, 0.018, 0.13, METAL, { x, y: 1.02, z: -0.14 });
  },
  hoop: ({ main }) => {
    main
      .box(0.14, 3.5, 0.14, DARK, { z: -0.16 })
      .box(0.08, 0.08, 1.1, DARK, { y: 3.2, z: 0.36 })
      .soft(0.4, 0.12, 0.5, DARK, {}, 0.03)
      .box(1.8, 1.05, 0.03, '#e6eaeb', { y: 2.9, z: 0.92 })
      .box(0.62, 0.03, 0.006, '#b4402f', { y: 3.52, z: 0.938 })
      .box(0.62, 0.03, 0.006, '#b4402f', { y: 3.08, z: 0.938 })
      .box(0.03, 0.47, 0.006, '#b4402f', { x: -0.3, y: 3.08, z: 0.938 })
      .box(0.03, 0.47, 0.006, '#b4402f', { x: 0.3, y: 3.08, z: 0.938 })
      .torus(0.23, 0.011, '#c0502f', { y: 3.05, z: 1.2, rx: Math.PI / 2 }, undefined, 22);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      main.box(0.008, 0.4, 0.008, '#f1f1ee', {
        x: Math.sin(a) * 0.19,
        y: 2.65,
        z: 1.2 + Math.cos(a) * 0.19,
        rx: Math.cos(a) * 0.16,
        rz: -Math.sin(a) * 0.16,
      });
    }
  },
  stage: ({ main }) => {
    main
      .box(12, 0.86, 5, '#17181a')
      .box(12, 0.04, 5, WOOD, { y: 0.86 })
      .box(12, 0.02, 0.04, METAL, { y: 0.88, z: 2.49 });
    // Tall reflectors behind the players throw the sound forward.
    for (let i = 0; i < 6; i += 1)
      main.box(1.85, 3.6, 0.08, WOOD_DARK, {
        x: -4.95 + i * 1.98,
        y: 0.9,
        z: -2.3 + Math.abs(i - 2.5) * 0.12,
        ry: (2.5 - i) * 0.1,
      });
  },
  'theatre-row': ({ main, accent }) => {
    const seat = new THREE.Color(accent).lerp(new THREE.Color('#5b1f24'), 0.75);
    for (const x of [-1.2, -0.4, 0.4, 1.2])
      main
        .soft(0.56, 0.11, 0.48, seat, { x, y: 0.36, z: 0.04 }, 0.045)
        .soft(0.56, 0.62, 0.11, seat, { x, y: 0.4, z: -0.22, rx: -0.14 }, 0.045)
        .box(0.4, 0.34, 0.03, '#1f2022', { x, z: -0.1 });
    for (const x of [-1.6, -0.8, 0, 0.8, 1.6])
      main
        .box(0.05, 0.6, 0.34, '#1f2022', { x })
        .soft(0.07, 0.035, 0.4, WOOD_DARK, { x, y: 0.6, z: 0.02 }, 0.012);
  },
  bleachers: ({ main }) => {
    for (let i = 0; i < 3; i += 1) {
      const z = 0.75 - i * 0.78;
      main
        .box(6, 0.06, 0.3, WOOD, { y: 0.4 + i * 0.36, z })
        .box(6, 0.32, 0.02, '#4d5358', { y: 0.06 + i * 0.36, z: z + 0.12 })
        .box(6, 0.04, 0.5, '#6a7075', { y: i * 0.36 + 0.02, z: z + 0.4 });
      for (const x of [-2.9, -1, 1, 2.9])
        main.box(0.06, 0.4 + i * 0.36, 0.06, METAL, { x, z: z - 0.08 });
    }
  },
  easel: ({ main, rng }) => {
    for (const x of [-0.26, 0.26])
      main.box(0.04, 1.7, 0.03, WOOD, { x, z: 0.06, rx: -0.12, rz: -x * 0.32 });
    main
      .box(0.04, 1.6, 0.03, WOOD, { z: -0.12, rx: 0.2 })
      .box(0.62, 0.04, 0.09, WOOD, { y: 0.72, z: 0.02 })
      .box(0.6, 0.76, 0.03, '#f3f1ea', { y: 0.76, z: -0.01, rx: -0.12 });
    const tints = ['#7d8f96', '#b08d63', '#5d6b57', '#8c5b4e', '#c4b58e'];
    for (let i = 0; i < 7; i += 1)
      main.box(0.1 + rng() * 0.28, 0.06 + rng() * 0.2, 0.004, tints[i % 5], {
        x: rng() * 0.3 - 0.15,
        y: 0.84 + rng() * 0.42,
        z: -0.018 - i * 0.0006 + 0.03,
        rx: -0.12,
      });
  },
  plinth: ({ main, rng }) => {
    main.box(0.6, 0.95, 0.6, '#f1f0ec', { shade: 0.93 });
    const steel = '#8d9599';
    const turn = rng() * 3;
    for (let i = 0; i < 4; i += 1)
      main.torus(0.1 + i * 0.045, 0.014, i % 2 ? steel : '#8a5a3a', {
        y: 1.2,
        ry: turn + i * 0.7,
        rx: i * 0.4,
      });
    main.cylinder(0.05, 0.08, 0.06, DARK, { y: 0.95 }, 14);
  },
  'net-posts': ({ main }) => {
    for (const x of [-4.4, 4.4])
      main
        .cylinder(0.045, 0.045, 2.45, METAL, { x }, 12)
        .cylinder(0.22, 0.25, 0.05, DARK, { x }, 18);
    main
      .box(8.8, 0.06, 0.012, '#f2f2ef', { y: 2.36 })
      .box(8.8, 0.04, 0.012, '#f2f2ef', { y: 1.42 });
    for (let i = 0; i <= 44; i += 1)
      main.box(0.008, 0.94, 0.006, '#2b2d30', { x: -4.4 + i * 0.2, y: 1.43 });
    for (let i = 0; i < 6; i += 1) main.box(8.8, 0.008, 0.006, '#2b2d30', { y: 1.55 + i * 0.14 });
  },
  'pizza-oven': ({ main, bright }) => {
    // A tiled dome over an arched mouth with the fire behind it, on a steel counter.
    main
      .soft(2.6, 0.95, 1.1, '#b9bfc1', { shade: 0.85 }, 0.02)
      .soft(2.66, 0.05, 1.14, '#8d9599', { y: 0.95 }, 0.01)
      .dome(0.98, '#a5432f', { y: 1, z: -0.06, sz: 0.5, sy: 0.86 }, 24)
      .cylinder(0.15, 0.17, 0.62, '#6d7377', { y: 1.72, z: -0.1 }, 16)
      .soft(1.02, 0.5, 0.14, '#d8cfbf', { y: 1, z: 0.42 }, 0.05)
      .soft(0.78, 0.38, 0.05, '#17110d', { y: 1.02, z: 0.475 }, 0.02);
    bright
      .soft(0.62, 0.09, 0.02, '#ff8a2a', { y: 1.04, z: 0.5 }, 0.01)
      .soft(0.34, 0.16, 0.02, '#ffc25a', { x: -0.05, y: 1.06, z: 0.505 }, 0.01);
    for (const x of [-0.98, 0.98]) {
      main
        .cylinder(0.21, 0.21, 0.02, '#e3e5e4', { x, y: 1, z: 0.2 }, 24)
        .cylinder(0.185, 0.185, 0.022, '#dba04c', { x, y: 1.012, z: 0.2 }, 24)
        .cylinder(0.155, 0.155, 0.014, '#c8492c', { x, y: 1.03, z: 0.2 }, 24);
      for (let i = 0; i < 6; i += 1)
        main.cylinder(
          0.028,
          0.028,
          0.008,
          i % 2 ? '#f1dda6' : '#7e2419',
          { x: x + Math.cos(i * 1.05) * 0.095, y: 1.044, z: 0.2 + Math.sin(i * 1.05) * 0.095 },
          10,
        );
    }
  },
  grill: ({ main, bright }) => {
    main
      .soft(3.2, 0.9, 0.96, '#b9bfc1', { shade: 0.85 }, 0.02)
      .soft(3.24, 0.04, 1, '#8d9599', { y: 0.9 }, 0.01)
      .box(1.3, 0.05, 0.62, '#26292b', { x: -0.72, y: 0.93, z: -0.05 })
      .box(3.1, 0.34, 0.8, '#c6cbcc', { y: 2.05, z: -0.05 })
      .box(3.1, 0.06, 0.86, '#8d9599', { y: 2, z: -0.05 })
      .box(3.2, 1.15, 0.04, '#cfd4d5', { y: 0.92, z: -0.46 });
    bright.box(2.6, 0.02, 0.14, '#ffe7b8', { y: 1.985, z: 0.05 });
    for (let i = 0; i < 12; i += 1)
      main.box(0.018, 0.02, 0.6, '#4a4f52', { x: -1.31 + i * 0.107, y: 0.975, z: -0.05 });
    for (let i = 0; i < 6; i += 1)
      main.cylinder(
        0.075,
        0.08,
        0.03,
        i % 3 ? '#5b3424' : '#d39a4c',
        { x: -1.12 + (i % 3) * 0.4, y: 0.995, z: i < 3 ? -0.18 : 0.12 },
        16,
      );
    // Fryer baskets beside it, and plates under the glass in front.
    for (const x of [0.35, 0.8])
      main
        .box(0.34, 0.06, 0.4, '#3a3f42', { x, y: 0.93, z: -0.1 })
        .box(0.28, 0.05, 0.3, '#e0ab45', { x, y: 0.96, z: -0.1 })
        .box(0.03, 0.03, 0.26, DARK, { x, y: 1.06, z: 0.2 });
    for (let i = 0; i < 5; i += 1)
      main.cylinder(0.12, 0.09, 0.014, '#f3f3ef', { x: 1.3, y: 0.94 + i * 0.016 }, 20);
    main.box(3.1, 0.34, 0.012, '#c3d3d6', { y: 0.95, z: 0.46, rx: -0.12 });
    for (const x of [-1.5, -0.5, 0.5, 1.5])
      main.box(0.02, 0.36, 0.02, METAL, { x, y: 0.94, z: 0.47 });
  },
  'salad-bar': ({ main, bright, accent }) => {
    main
      .soft(2.9, 0.78, 1, WOOD, { shade: 0.85 }, 0.03)
      .soft(3, 0.06, 1.3, STONE, { y: 0.78 }, 0.02)
      .box(2.7, 0.04, 0.86, '#dfe5e6', { y: 0.84 })
      .box(2.9, 0.06, 0.02, accent, { y: 0.68, z: 0.505 })
      .box(2.9, 0.06, 0.02, accent, { y: 0.68, z: -0.505 });
    const bowls = ['#5f9a3d', '#c8372d', '#e9a13b', '#8c4a78', '#e8dfae', '#3f7d3a', '#d8c257'];
    for (let i = 0; i < 7; i += 1)
      for (const z of [-0.2, 0.2]) {
        const x = -1.14 + i * 0.38;
        const tint = bowls[(i + (z > 0 ? 3 : 0)) % bowls.length];
        main.box(0.34, 0.03, 0.34, '#aeb6b8', { x, y: 0.865, z });
        for (let j = 0; j < 9; j += 1)
          main.sphere(
            0.055,
            tint,
            {
              x: x + ((j % 3) - 1) * 0.09,
              y: 0.9 + ((j * 5) % 3) * 0.012,
              z: z + (Math.floor(j / 3) - 1) * 0.09,
              sy: 0.6,
              jitter: 0.2,
            },
            6,
          );
      }
    // Glass on both sides, because people serve themselves from both.
    for (const x of [-1.35, 0, 1.35]) main.box(0.035, 0.6, 0.035, METAL, { x, y: 0.84 });
    for (const side of [-1, 1])
      main.box(2.8, 0.012, 0.42, '#c5d6d9', { y: 1.38, z: side * 0.26, rx: side * 0.42 });
    main.box(2.8, 0.05, 0.16, METAL, { y: 1.44 });
    bright.box(2.7, 0.012, 0.1, '#fff1cd', { y: 1.43 });
  },
  'drink-station': ({ main, bright }) => {
    main
      .soft(2.4, 0.88, 0.72, WOOD_DARK, { shade: 0.85 }, 0.02)
      .soft(2.44, 0.04, 0.75, STONE, { y: 0.88 }, 0.01)
      .soft(1.24, 0.92, 0.5, '#2a2d31', { x: -0.5, y: 0.92, z: -0.08 }, 0.03)
      .box(1.16, 0.03, 0.2, '#8d9599', { x: -0.5, y: 0.93, z: 0.22 })
      .soft(0.62, 0.72, 0.46, '#c9ced0', { x: 0.62, y: 0.92, z: -0.1 }, 0.03)
      .box(0.24, 0.1, 0.05, DARK, { x: 0.62, y: 1.2, z: 0.14 });
    ['#c8372d', '#e9a13b', '#5f9a3d', '#3c6fb0', '#7a3f7c', '#d9dfe0'].forEach((tint, i) => {
      const x = -0.98 + i * 0.192;
      bright.box(0.165, 0.2, 0.01, tint, { x, y: 1.5, z: 0.178 });
      main
        .box(0.05, 0.1, 0.06, METAL, { x, y: 1.32, z: 0.19 })
        .box(0.1, 0.05, 0.02, DARK, { x, y: 1.28, z: 0.215 });
    });
    for (let c = 0; c < 2; c += 1)
      for (let i = 0; i < 7; i += 1)
        main.cylinder(
          0.045,
          0.035,
          0.05,
          c ? '#e9e8e3' : '#b8402f',
          { x: 0.98 + c * 0.13, y: 0.92 + i * 0.022, z: 0.08 },
          12,
        );
  },
  'tray-return': ({ main }) => {
    main.box(2.2, 2.1, 0.7, '#c7cccd', { z: -0.05, shade: 0.9 });
    for (const y of [0.55, 1.15]) {
      main
        .box(1.9, 0.44, 0.06, '#1d2023', { y, z: 0.28 })
        .box(1.96, 0.04, 0.34, METAL, { y: y - 0.03, z: 0.24 });
      for (const x of [-0.6, 0.1])
        main
          .soft(0.46, 0.02, 0.32, '#7a4334', { x, y: y + 0.012, z: 0.24 }, 0.008)
          .cylinder(0.11, 0.08, 0.02, '#f3f3ef', { x: x - 0.05, y: y + 0.032, z: 0.24 }, 18)
          .cylinder(0.035, 0.03, 0.1, '#cfdadd', { x: x + 0.15, y: y + 0.032, z: 0.2 }, 10);
    }
  },
  till: ({ main, bright, accent }) => {
    main
      .soft(1.46, 0.95, 0.72, WOOD_DARK, { shade: 0.85 }, 0.02)
      .soft(1.5, 0.05, 0.8, STONE, { y: 0.95 }, 0.012)
      .box(1.4, 0.1, 0.015, accent, { y: 0.8, z: 0.365 })
      .cylinder(0.03, 0.05, 0.16, DARK, { x: -0.3, y: 1 }, 12)
      .soft(0.4, 0.28, 0.03, DARK, { x: -0.3, y: 1.08, z: 0, rx: -0.3 }, 0.01)
      .soft(0.09, 0.03, 0.16, DARK, { x: 0.12, y: 1, z: 0.2, rx: 0.3 }, 0.008)
      .cylinder(0.05, 0.05, 0.13, '#cfdadd', { x: 0.5, y: 1, z: 0.1 }, 14);
    bright.box(0.35, 0.23, 0.005, '#bfe0d2', { x: -0.3, y: 1.105, z: -0.03, rx: -0.3 });
  },
  'espresso-bar': ({ main, bright, accent }) => {
    main
      .soft(3.4, 1, 0.74, WOOD_DARK, { shade: 0.82 }, 0.02)
      .soft(3.46, 0.06, 0.88, STONE, { y: 1 }, 0.014)
      .soft(0.95, 0.42, 0.46, '#c9ced0', { x: -0.8, y: 1.06, z: -0.12 }, 0.03)
      .soft(0.97, 0.05, 0.48, accent, { x: -0.8, y: 1.44, z: -0.12 }, 0.015)
      .box(0.86, 0.02, 0.2, DARK, { x: -0.8, y: 1.08, z: 0.16 });
    for (let i = 0; i < 34; i += 1)
      main.box(0.05, 0.86, 0.022, WOOD, { x: -1.62 + i * 0.098, y: 0.08, z: 0.375 });
    for (const x of [-1.02, -0.58])
      main
        .cylinder(0.035, 0.035, 0.05, METAL, { x, y: 1.24, z: 0.16 }, 14)
        .cylinder(0.012, 0.012, 0.16, DARK, { x, y: 1.26, z: 0.2, rx: Math.PI / 2 }, 8)
        .cylinder(0.035, 0.026, 0.055, '#f6f4ee', { x, y: 1.1, z: 0.16 }, 14);
    // Two grinders with beans, a row of cups on the machine, and jars.
    for (const x of [-0.12, 0.1])
      main
        .soft(0.15, 0.26, 0.2, DARK, { x, y: 1.06, z: -0.14 }, 0.02)
        .cylinder(0.075, 0.05, 0.16, '#5b3a26', { x, y: 1.32, z: -0.14 }, 14);
    for (let i = 0; i < 7; i += 1)
      main.cylinder(0.036, 0.027, 0.055, '#f6f4ee', { x: -1.16 + i * 0.12, y: 1.49, z: -0.12 }, 12);
    for (let i = 0; i < 4; i += 1)
      main
        .cylinder(
          0.055,
          0.055,
          0.15,
          ['#c79b62', '#7b4a2e', '#d9c08c', '#93603b'][i],
          {
            x: 0.5 + i * 0.15,
            y: 1.06,
            z: -0.2,
          },
          14,
        )
        .cylinder(0.05, 0.05, 0.02, METAL, { x: 0.5 + i * 0.15, y: 1.21, z: -0.2 }, 14);
    main.soft(0.36, 0.26, 0.03, DARK, { x: 1.32, y: 1.1, rx: -0.25 }, 0.01);
    bright.box(0.31, 0.21, 0.005, '#f3dfb6', { x: 1.32, y: 1.125, z: -0.026, rx: -0.25 });
  },
  'pastry-case': ({ main, bright }) => {
    main
      .soft(1.6, 0.5, 0.78, WOOD_DARK, { shade: 0.85 }, 0.02)
      .box(1.56, 0.8, 0.03, '#d7dcdc', { y: 0.5, z: -0.36 })
      .box(1.6, 0.04, 0.62, METAL, { y: 1.3, z: -0.06 });
    for (const x of [-0.78, 0.78]) main.box(0.03, 0.82, 0.72, METAL, { x, y: 0.5, z: -0.02 });
    for (const [y, z, d] of [
      [0.52, 0, 0.7],
      [0.78, -0.06, 0.56],
      [1.03, -0.1, 0.46],
    ]) {
      main.box(1.5, 0.014, d, '#e8ecec', { y, z });
      for (let i = 0; i < 8; i += 1) {
        const x = -0.63 + i * 0.18;
        if ((i + Math.round(y * 10)) % 3 === 0)
          main.torus(
            0.045,
            0.024,
            '#b86f36',
            { x, y: y + 0.04, z, rx: Math.PI / 2 },
            undefined,
            14,
          );
        else if ((i + Math.round(y * 10)) % 3 === 1)
          main.capsule(0.035, 0.1, '#d59a4c', { x, y: y + 0.045, z, rx: Math.PI / 2 });
        else
          main
            .cylinder(0.05, 0.036, 0.055, '#f1e7d6', { x, y: y + 0.014, z }, 12)
            .sphere(0.055, '#7a4527', { x, y: y + 0.075, z, sy: 0.7 }, 10);
      }
    }
    bright.box(1.48, 0.012, 0.04, '#fff0c9', { y: 1.288, z: 0.2 });
  },
  'menu-board': ({ main, bright, accent, rng }) => {
    main.soft(3, 0.72, 0.06, '#1c1f22', { y: 2.15 }, 0.012);
    for (const x of [-1.3, 1.3]) main.box(0.02, 1, 0.02, DARK, { x, y: 2.86 });
    for (let c = 0; c < 3; c += 1) {
      const x = -0.98 + c * 0.98;
      bright.box(0.5, 0.05, 0.006, '#f6c76a', { x: x - 0.16, y: 2.76, z: 0.034 });
      for (let i = 0; i < 6; i += 1) {
        const w = 0.3 + rng() * 0.24;
        bright
          .box(w, 0.022, 0.006, '#f1efe8', { x: x - 0.41 + w / 2, y: 2.66 - i * 0.076, z: 0.034 })
          .box(0.09, 0.022, 0.006, '#b9d6c4', { x: x + 0.34, y: 2.66 - i * 0.076, z: 0.034 });
      }
    }
    main.box(3, 0.05, 0.065, accent, { y: 2.12 });
  },
  'projector-screen': ({ main, bright, rng }) => {
    main
      .soft(3.4, 0.1, 0.12, '#e6e8e8', { y: 2.78 }, 0.03)
      .box(3.2, 0.03, 0.03, '#3a3e42', { y: 0.97 });
    bright
      .box(3.2, 1.8, 0.008, '#1f2d3f', { y: 0.99 })
      .box(1.5, 0.11, 0.01, '#f4f1e8', { x: -0.62, y: 2.45, z: 0.002 })
      .box(0.9, 0.02, 0.01, '#e9b44c', { x: -0.92, y: 2.38, z: 0.002 });
    for (let i = 0; i < 5; i += 1) {
      const w = 0.9 + rng() * 0.45;
      bright
        .box(0.03, 0.03, 0.01, '#e9b44c', { x: -1.36, y: 2.13 - i * 0.22, z: 0.002 })
        .box(w, 0.045, 0.01, '#c9d3dc', { x: -1.26 + w / 2, y: 2.12 - i * 0.22, z: 0.002 });
    }
    if (rng() < 0.5)
      for (let i = 0; i < 6; i += 1) {
        const h = 0.2 + rng() * 0.75;
        bright.box(0.12, h, 0.01, i === 4 ? '#e9b44c' : '#6fa7c9', {
          x: 0.45 + i * 0.18,
          y: 1.25,
          z: 0.002,
        });
      }
    else
      for (let i = 0; i < 3; i += 1)
        bright.torus(
          0.16 + i * 0.13,
          0.016,
          ['#e9b44c', '#6fa7c9', '#c9d3dc'][i],
          { x: 0.9, y: 1.78, z: 0.004 },
          undefined,
          36,
        );
  },
  'water-fountain': ({ main, bright }) => {
    // One basin at standing height, one lower for wheelchair users, and a bottle filler above.
    for (const [x, y] of [
      [-0.25, 0.86],
      [0.25, 0.7],
    ])
      main
        .soft(0.46, 0.16, 0.4, '#b7bec1', { x, y }, 0.04)
        .cylinder(0.15, 0.12, 0.01, '#8b9498', { x, y: y + 0.157, z: 0.03 }, 20)
        .cylinder(0.012, 0.014, 0.05, '#dfe4e5', { x: x - 0.12, y: y + 0.16, z: -0.06 }, 8)
        .box(0.12, 0.05, 0.015, '#6f777b', { x, y: y + 0.06, z: 0.2 });
    main
      .soft(0.44, 0.52, 0.14, '#c6cccf', { x: -0.25, y: 1.06, z: -0.12 }, 0.02)
      .box(0.24, 0.3, 0.02, '#4a5154', { x: -0.25, y: 1.1, z: -0.052 })
      .cylinder(0.014, 0.014, 0.04, METAL, { x: -0.25, y: 1.36, z: -0.03 }, 8);
    bright.box(0.09, 0.03, 0.006, '#8ff0b2', { x: -0.25, y: 1.48, z: -0.046 });
  },
  recycling: ({ main }) => {
    main
      .soft(1.5, 1, 0.48, '#4a4f53', { shade: 0.85 }, 0.02)
      .soft(1.54, 0.05, 0.52, WOOD_DARK, { y: 1 }, 0.012);
    ['#2f6cb5', '#3f7d3a', '#33373a'].forEach((tint, i) => {
      const x = -0.49 + i * 0.49;
      main
        .box(0.44, 0.86, 0.02, tint, { x, y: 0.06, z: 0.24 })
        .box(0.26, i === 1 ? 0.13 : 0.08, 0.03, '#101214', { x, y: 0.74, z: 0.24 })
        .box(0.18, 0.12, 0.024, '#eef0ec', { x, y: 0.48, z: 0.242 });
    });
  },
  'squat-rack': ({ main, accent }) => {
    for (const x of [-0.6, 0.6]) {
      for (const z of [-0.6, 0.35]) main.box(0.08, 2.35, 0.08, accent, { x, z });
      main
        .box(0.08, 0.08, 1.03, accent, { x, y: 2.27, z: -0.125 })
        .box(0.08, 0.06, 1.4, accent, { x, z: 0 })
        .box(0.05, 0.05, 0.6, DARK, { x, y: 0.8, z: 0.6 })
        .box(0.07, 0.11, 0.1, DARK, { x, y: 1.36, z: 0.42 });
      for (let i = 0; i < 12; i += 1)
        main.box(0.084, 0.022, 0.022, '#15181a', { x, y: 0.5 + i * 0.13, z: 0.35 });
    }
    main
      .cylinder(0.02, 0.02, 1.2, METAL, { x: 0.6, y: 2.3, z: 0.35, rz: Math.PI / 2 }, 10)
      .box(1.2, 0.08, 0.08, accent, { y: 2.27, z: -0.6 })
      .cylinder(0.014, 0.014, 2.1, '#c6cdce', { x: 1.05, y: 1.45, z: 0.43, rz: Math.PI / 2 }, 10);
    for (const side of [-1, 1])
      for (const [offset, r, tint] of [
        [0.8, 0.225, '#24272a'],
        [0.86, 0.225, '#8d2f26'],
        [0.915, 0.16, '#24272a'],
      ] as const)
        main.cylinder(
          r,
          r,
          0.045,
          tint,
          { x: side * offset + 0.0225, y: 1.45, z: 0.43, rz: Math.PI / 2 },
          26,
        );
    for (const y of [0.45, 0.95])
      for (const x of [-0.7, 0.7])
        main.cylinder(0.2, 0.2, 0.06, '#24272a', { x: x + 0.03, y, z: -0.6, rz: Math.PI / 2 }, 22);
  },
  'cable-machine': ({ main, accent }) => {
    for (const x of [-1.35, 1.35]) {
      main
        .box(0.12, 2.2, 0.12, DARK, { x, z: 0.1 })
        .box(0.42, 2.0, 0.34, '#3a3f43', { x: x * 1.02, z: -0.24, shade: 0.8 })
        .box(0.5, 0.07, 0.95, DARK, { x })
        .box(0.12, 0.14, 0.12, accent, { x, y: 1.3, z: 0.18 })
        .cylinder(0.05, 0.05, 0.03, METAL, { x: x + 0.015, y: 1.37, z: 0.27, rz: Math.PI / 2 }, 16)
        .cylinder(0.005, 0.005, 0.3, '#15181a', { x, y: 1.06, z: 0.3 }, 6)
        .cylinder(0.016, 0.016, 0.14, DARK, { x: x + 0.07, y: 1.05, z: 0.3, rz: Math.PI / 2 }, 8);
      for (let i = 0; i < 14; i += 1)
        main.box(0.28, 0.045, 0.02, i % 2 ? '#5a6166' : '#6b7378', {
          x: x * 1.02,
          y: 0.2 + i * 0.055,
          z: -0.066,
        });
    }
    main
      .box(2.82, 0.12, 0.12, DARK, { y: 2.14, z: 0.1 })
      .cylinder(0.02, 0.02, 1, METAL, { x: 0.5, y: 2.05, z: 0.16, rz: Math.PI / 2 }, 10);
  },
  rower: ({ main, bright }) => {
    main
      .box(0.09, 0.09, 1.7, '#b6bcbf', { y: 0.32, z: 0.3 })
      .box(0.5, 0.05, 0.08, DARK, { y: 0.02, z: 1.08 })
      .box(0.07, 0.34, 0.07, DARK, { z: 1.08 })
      .cylinder(0.27, 0.27, 0.14, DARK, { x: 0.07, y: 0.34, z: -0.78, rz: Math.PI / 2 }, 28)
      .box(0.5, 0.05, 0.3, DARK, { z: -0.78 })
      .soft(0.34, 0.07, 0.26, '#24272a', { y: 0.44, z: 0.55 }, 0.03)
      .box(0.05, 0.6, 0.05, METAL, { y: 0.42, z: -0.62, rx: 0.1 })
      .cylinder(0.016, 0.016, 0.46, DARK, { x: 0.23, y: 0.52, z: -0.42, rz: Math.PI / 2 }, 8)
      .soft(0.22, 0.17, 0.04, DARK, { y: 0.95, z: -0.55, rx: -0.2 }, 0.012);
    for (const x of [-0.14, 0.14])
      main.box(0.11, 0.3, 0.02, '#4a5154', { x, y: 0.24, z: -0.4, rx: -0.7 });
    bright.box(0.17, 0.11, 0.006, '#b7dccb', { y: 0.985, z: -0.532, rx: -0.2 });
  },
  'gym-mirror': ({ main }) => {
    main
      .box(3.6, 2.04, 0.03, '#8d9599', { y: 0.26 })
      .box(1.78, 2, 0.036, '#c3d0d5', { x: -0.9, y: 0.28 })
      .box(1.78, 2, 0.036, '#bccad0', { x: 0.9, y: 0.28 });
  },
  'ball-rack': ({ main }) => {
    for (const x of [-0.7, 0.7]) main.box(0.05, 1.15, 0.44, DARK, { x });
    const balls = ['#c4622d', '#c4622d', '#e7e4da', '#c4622d', '#3c6fb0', '#e7e4da'];
    for (const y of [0.18, 0.55, 0.92]) {
      for (const z of [-0.12, 0.12]) main.box(1.4, 0.03, 0.03, METAL, { y, z });
      for (let i = 0; i < 5; i += 1)
        main.sphere(
          0.118,
          balls[(i + Math.round(y * 10)) % 6],
          { x: -0.52 + i * 0.26, y: y + 0.13 },
          16,
        );
    }
  },
  'microscope-bench': (k) => {
    DRAW['lab-bench']?.(k);
    for (const x of [-1.15, -0.25, 0.55])
      k.main
        .soft(0.17, 0.03, 0.22, '#2a2d31', { x, y: 0.92, z: 0.3 }, 0.01)
        .soft(0.05, 0.26, 0.06, '#e9ebea', { x, y: 0.94, z: 0.21 }, 0.015)
        .box(0.13, 0.012, 0.13, DARK, { x, y: 1.03, z: 0.31 })
        .cylinder(0.026, 0.02, 0.1, '#e9ebea', { x, y: 1.09, z: 0.3 }, 12)
        .cylinder(0.02, 0.02, 0.12, DARK, { x, y: 1.18, z: 0.32, rx: 0.7 }, 12)
        .cylinder(
          0.028,
          0.028,
          0.11,
          METAL,
          { x: x + 0.055, y: 1.0, z: 0.21, rz: Math.PI / 2 },
          12,
        );
  },
  skeleton: ({ main }) => {
    const bone = '#ece4d0';
    main
      .cylinder(0.26, 0.28, 0.04, DARK, {}, 18)
      .cylinder(0.014, 0.014, 1.75, METAL, { z: -0.12 }, 8)
      .sphere(0.085, bone, { y: 1.66, sy: 1.2, sz: 1.15 }, 16)
      .soft(0.09, 0.05, 0.08, bone, { y: 1.54, z: 0.03 }, 0.02)
      .soft(0.26, 0.09, 0.1, bone, { y: 0.93 }, 0.04)
      .box(0.34, 0.02, 0.03, bone, { y: 1.41, z: 0.02 })
      .box(0.03, 0.18, 0.015, bone, { y: 1.18, z: 0.1 });
    for (const x of [-0.034, 0.034]) main.sphere(0.021, '#2a2622', { x, y: 1.655, z: 0.082 }, 8);
    for (let i = 0; i < 12; i += 1)
      main.cylinder(0.02, 0.02, 0.032, bone, { y: 0.98 + i * 0.042 }, 8);
    for (let i = 0; i < 7; i += 1)
      main.torus(
        0.125 - Math.abs(i - 3.4) * 0.007,
        0.008,
        bone,
        { y: 1.13 + i * 0.038, rx: Math.PI / 2, sy: 0.75 },
        undefined,
        20,
      );
    for (const side of [-1, 1]) {
      const x = side * 0.19;
      main
        .cylinder(0.012, 0.014, 0.28, bone, { x, y: 1.12 }, 8)
        .cylinder(0.01, 0.011, 0.25, bone, { x: x - 0.008, y: 0.86 }, 8)
        .cylinder(0.008, 0.008, 0.25, bone, { x: x + 0.014, y: 0.86 }, 8)
        .soft(0.05, 0.14, 0.015, bone, { x, y: 0.71 }, 0.006)
        .cylinder(0.017, 0.019, 0.4, bone, { x: side * 0.09, y: 0.53 }, 8)
        .cylinder(0.014, 0.017, 0.38, bone, { x: side * 0.09, y: 0.14 }, 8)
        .soft(0.06, 0.03, 0.18, bone, { x: side * 0.09, y: 0.1, z: 0.05 }, 0.01);
    }
  },
  'exam-bed': ({ main, bright }) => {
    main
      .soft(0.9, 0.12, 1.5, '#5b87a3', { y: 0.62, z: 0.28 }, 0.05)
      .soft(0.9, 0.12, 0.68, '#5b87a3', { y: 0.74, z: -0.7, rx: 0.42 }, 0.05)
      .soft(0.56, 0.1, 0.3, '#f4f5f2', { y: 0.92, z: -0.78, rx: 0.42 }, 0.045)
      .soft(0.94, 0.05, 1.1, '#eef0ec', { y: 0.72, z: 0.48 }, 0.02)
      .box(0.7, 0.08, 1.8, '#cfd4d5', { y: 0.5 })
      .box(0.5, 0.36, 0.9, '#b9bfc1', { y: 0.12, shade: 0.8 })
      .cylinder(0.014, 0.014, 1.75, METAL, { x: 0.44, z: -0.95 }, 8)
      .box(0.22, 0.012, 0.012, METAL, { x: 0.44, y: 1.74, z: -0.95 })
      .soft(0.1, 0.17, 0.03, '#d9e6ea', { x: 0.36, y: 1.55, z: -0.95 }, 0.012)
      .soft(0.34, 0.27, 0.06, '#e3e6e5', { x: -0.42, y: 1.2, z: -0.95 }, 0.015)
      .cylinder(0.014, 0.014, 1.2, METAL, { x: -0.42, z: -0.97 }, 8);
    for (const x of [-0.46, 0.46]) main.box(0.02, 0.2, 0.8, '#d9dddd', { x, y: 0.7, z: 0.1 });
    for (const x of [-0.36, 0.36])
      for (const z of [-0.8, 0.85])
        main.cylinder(0.055, 0.055, 0.03, DARK, { x: x + 0.015, y: 0.055, z, rz: Math.PI / 2 }, 12);
    bright.box(0.29, 0.21, 0.006, '#10202a', { x: -0.42, y: 1.225, z: -0.918 });
    for (const [y, tint] of [
      [1.37, '#8ff0b2'],
      [1.31, '#7fc7ee'],
      [1.25, '#f6c76a'],
    ] as const)
      for (let i = 0; i < 9; i += 1)
        bright.box(0.022, 0.006, 0.004, tint, {
          x: -0.53 + i * 0.022,
          y: y + (i % 4 === 2 ? 0.03 : 0),
          z: -0.914,
        });
  },
  'robot-cell': ({ main, bright, accent }) => {
    // An arm behind a low fence, with a lamp that shows it is safe.
    main
      .soft(2.4, 0.05, 2.2, '#3a3f43', {}, 0.01)
      .box(1, 0.7, 0.7, '#a7aeb1', { x: 0.55, z: -0.45, shade: 0.85 })
      .soft(1.06, 0.05, 0.76, WOOD_LIGHT, { x: 0.55, y: 0.7, z: -0.45 }, 0.01)
      .cylinder(0.24, 0.3, 0.42, DARK, { x: -0.55, y: 0.05, z: -0.3 }, 22)
      .cylinder(0.2, 0.2, 0.2, '#e08a2c', { x: -0.55, y: 0.47, z: -0.3 }, 22)
      .capsule(0.115, 0.62, '#e08a2c', { x: -0.42, y: 1.05, z: -0.3, rz: -0.36 })
      .sphere(0.15, DARK, { x: -0.28, y: 1.42, z: -0.3 }, 18)
      .capsule(0.085, 0.56, '#e08a2c', { x: 0.03, y: 1.38, z: -0.33, rz: 1.75 })
      .cylinder(0.05, 0.05, 0.22, METAL, { x: 0.37, y: 1.1, z: -0.36 }, 14);
    for (const z of [-0.04, 0.04])
      main.box(0.02, 0.12, 0.02, DARK, { x: 0.37, y: 0.99, z: -0.36 + z });
    main.soft(0.1, 0.1, 0.1, accent, { x: 0.37, y: 0.9, z: -0.36 }, 0.01);
    for (let i = 0; i < 3; i += 1)
      main.soft(
        0.1,
        0.1,
        0.1,
        ['#b8392c', '#e0ab27', '#2f6cb5'][i],
        { x: 0.65 + i * 0.14, y: 0.75, z: -0.3 },
        0.01,
      );
    for (const x of [-1.16, 1.16])
      for (const z of [-1.04, 1.04]) main.box(0.05, 1.1, 0.05, '#e0ab27', { x, z });
    for (const y of [0.55, 1.05]) {
      for (const z of [-1.04, 1.04]) main.box(2.36, 0.04, 0.03, '#e0ab27', { y, z });
      for (const x of [-1.16, 1.16]) main.box(0.03, 0.04, 2.1, '#e0ab27', { x, y });
    }
    main.cylinder(0.03, 0.03, 0.9, METAL, { x: 1.16, y: 1.1, z: -1.04 }, 10);
    ['#5fe08a', '#f2c14b', '#8c2f25'].forEach((tint, i) =>
      (i === 0 ? bright : main).cylinder(
        0.045,
        0.045,
        0.08,
        tint,
        { x: 1.16, y: 1.78 - i * 0.09, z: -1.04 },
        14,
      ),
    );
  },
  'drafting-table': ({ main, rng }) => {
    for (const x of [-0.58, 0.58])
      main
        .box(0.05, 0.9, 0.05, DARK, { x, z: 0.02 })
        .box(0.05, 0.04, 0.7, DARK, { x })
        .box(0.04, 0.04, 0.5, DARK, { x, y: 0.82, z: 0 });
    // Tilts towards the seat, which is on the +Z side.
    main
      .soft(1.4, 0.035, 0.86, WOOD_LIGHT, { y: 0.88, rx: 0.24 }, 0.01)
      .box(1.05, 0.004, 0.66, '#f5f3ec', { y: 0.918, rx: 0.24 })
      .box(1.3, 0.012, 0.045, '#c5a25c', { y: 0.88, z: 0.18, rx: 0.24 });
    for (let i = 0; i < 9; i += 1) {
      const wide = i % 2 === 0;
      const z = -0.24 + rng() * 0.36;
      main.box(
        wide ? 0.2 + rng() * 0.35 : 0.008,
        0.004,
        wide ? 0.008 : 0.1 + rng() * 0.16,
        '#3c5a86',
        {
          x: -0.3 + rng() * 0.6,
          y: 0.922 - z * 0.245,
          z,
          rx: 0.24,
        },
      );
    }
    main
      .cylinder(0.012, 0.012, 0.42, DARK, { x: 0.62, y: 0.95, z: -0.34, rz: 0.3 }, 8)
      .cylinder(0.012, 0.012, 0.36, DARK, { x: 0.5, y: 1.33, z: -0.34, rz: 1.1 }, 8)
      .cylinder(0.03, 0.08, 0.1, DARK, { x: 0.32, y: 1.38, z: -0.3 }, 14);
  },
  'model-table': ({ main, rng }) => {
    main
      .soft(2.2, 0.06, 1.2, WOOD_LIGHT, { y: 0.8 }, 0.012)
      .box(2, 0.03, 1.04, '#e4ddcb', { y: 0.86 });
    legs(main, 2.1, 1.1, 0.8, METAL, 0.06);
    // A white-card campus with a few trees.
    for (let i = 0; i < 14; i += 1) {
      const x = -0.84 + (i % 5) * 0.42;
      const z = -0.34 + Math.floor(i / 5) * 0.34;
      const h = 0.05 + rng() * 0.24;
      if (i % 4 === 3) {
        for (let j = 0; j < 3; j += 1)
          main
            .cylinder(0.004, 0.004, 0.05, WOOD_DARK, { x: x - 0.09 + j * 0.09, y: 0.89, z }, 5)
            .sphere(0.034, '#8fa777', { x: x - 0.09 + j * 0.09, y: 0.955, z }, 8);
        continue;
      }
      const w = 0.16 + rng() * 0.16;
      main.box(w, h, 0.16 + rng() * 0.1, '#f7f6f1', { x, y: 0.89, z });
      for (let y = 0.03; y < h - 0.02; y += 0.045)
        main.box(w * 1.004, 0.012, 0.16, '#cfd6d8', { x, y: 0.89 + y, z });
    }
  },
};

export type PieceChannel = 'main' | 'bright' | 'oak' | 'walnut';

/** Pieces that come from the photographed models in furniture.glb, with their variants. */
export const MODELLED: Partial<Record<FurnitureKind, readonly string[]>> = {
  chair: ['chair'],
  sofa: ['sofa'],
  armchair: ['armchair'],
  stool: ['stool'],
  'coffee-table': ['coffee-table'],
  'round-table': ['round-table'],
  'low-shelf': ['low-shelf'],
  plant: ['plant'],
};

/** Shapes for a kind drawn here, or null for one that comes from the model library. */
export function drawPiece(
  kind: FurnitureKind,
  accent: string,
  variant: number,
): Map<PieceChannel, THREE.BufferGeometry> | null {
  const draw = DRAW[kind];
  if (!draw) return null;
  const oak = new GeoBuilder();
  const walnut = new GeoBuilder();
  const bright = new GeoBuilder();
  const main = new WoodRouter(oak, walnut);
  draw({ main, bright, accent, rng: createRng(hashString(`${kind}:${variant}`)) });
  const result = new Map<PieceChannel, THREE.BufferGeometry>();
  for (const [channel, part] of [
    ['main', main],
    ['bright', bright],
    ['oak', oak],
    ['walnut', walnut],
  ] as const) {
    if (part.empty) continue;
    const geometry = part.build();
    if (channel === 'oak' || channel === 'walnut') grain(geometry);
    result.set(channel, geometry);
  }
  return result;
}

/** Texture coordinates in metres, taken from whichever side each face points to. */
function grain(geometry: THREE.BufferGeometry): void {
  const { position, normal } = geometry.attributes;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    const [nx, ny] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i))];
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (ny > 0.6) uv.set([z, x], i * 2);
    else if (nx > 0.6) uv.set([z, y], i * 2);
    else uv.set([x, y], i * 2);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
