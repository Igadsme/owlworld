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
  whiteboard: ({ main }) => {
    main
      .box(4, 1.5, 0.06, '#b9c1c2', { y: 0.95 })
      .box(3.86, 1.36, 0.07, '#fbfcf9', { y: 1.02 })
      .box(3.4, 0.04, 0.14, '#b9c1c2', { y: 0.94, z: 0.06 });
    for (const [x, y, w, c] of [
      [-1.2, 2.1, 1.1, '#34415a'],
      [-1.1, 1.9, 1.3, '#59656c'],
      [-1.25, 1.74, 1, '#59656c'],
      [-1.15, 1.58, 1.2, '#59656c'],
      [1.1, 1.3, 1, '#94473a'],
    ] as const)
      main.box(w, 0.025, 0.012, c, { x, y, z: 0.036 });
    main
      .torus(0.3, 0.012, '#94473a', { x: 0.9, y: 1.78, z: 0.04 }, undefined, 22)
      .box(0.62, 0.02, 0.012, '#3d5c60', { x: 0.9, y: 1.77, z: 0.04, rz: 0.6 });
    for (const [x, c] of [
      [-0.4, '#94473a'],
      [-0.2, '#34415a'],
      [0, '#56713f'],
    ] as const)
      main.box(0.13, 0.025, 0.025, c, { x, y: 0.98, z: 0.09 });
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
      .cylinder(0.008, 0.014, 1.3, WOOD_LIGHT, { x: -0.72, y: 0.89, z: 0.12, rz: 1.45 }, 6);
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
    // Our own prints: blocks of colour and a few circles, in a thin frame with a wide mount.
    const upright = rng() < 0.4;
    const [w, h] = upright ? [0.8, 1.1] : [1.4, 0.95];
    const [pw, ph] = [w - 0.24, h - 0.24];
    const low = 0.62 - h / 2;
    main
      .box(w, h, 0.03, rng() < 0.5 ? DARK : WOOD_DARK, { y: low })
      .box(w - 0.05, h - 0.05, 0.034, '#f3f1ea', { y: low + 0.025 });
    const tints = PRINTS[Math.floor(rng() * PRINTS.length)];
    main.box(pw, ph, 0.036, tints[0], { y: low + 0.12 });
    let y = 0;
    for (let i = 1; i < 4; i += 1) {
      const band = ph * (0.12 + rng() * 0.2);
      if (y + band > ph) break;
      main.box(pw, band, 0.036 + i * 0.001, tints[i], { y: low + 0.12 + y });
      y += band;
    }
    const r = ph * (0.12 + rng() * 0.08);
    main.cylinder(
      r,
      r,
      0.002,
      tints[4],
      {
        x: (rng() - 0.5) * (pw - r * 2.4),
        y: low + 0.12 + ph - r * 1.5,
        z: 0.0195,
        rx: Math.PI / 2,
      },
      28,
    );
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
  workbench: ({ main }) => {
    main.soft(2.2, 0.08, 0.9, WOOD_LIGHT, { y: 0.84 }, 0.015);
    legs(main, 2.1, 0.8, 0.84, METAL, 0.08);
    main
      .box(2, 0.04, 0.7, METAL, { y: 0.25 })
      .soft(0.4, 0.2, 0.3, '#94473a', { x: -0.7, y: 0.92 }, 0.03)
      .box(0.36, 0.03, 0.26, '#56713f', { x: 0.1, y: 0.92 })
      .cylinder(0.03, 0.03, 0.2, '#c2a04e', { x: 0.7, y: 0.92, z: 0.2 }, 8)
      .soft(0.3, 0.16, 0.22, DARK, { x: 0.68, y: 0.92, z: -0.15 }, 0.02);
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
  'lab-bench': ({ main }) => {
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
      .soft(1.7, 0.09, 0.09, '#b9bfc0', { x: -0.2, y: 0.92 }, 0.01)
      .cylinder(0.05, 0.07, 0.1, '#c9d6da', { x: -0.9, y: 0.92, z: 0.25 }, 12)
      .cylinder(0.018, 0.018, 0.07, '#c9d6da', { x: -0.9, y: 1.02, z: 0.25 }, 8)
      .cylinder(0.045, 0.045, 0.13, '#cfdadd', { x: -0.68, y: 0.92, z: 0.3 }, 12)
      .soft(0.2, 0.3, 0.24, '#d4d7d6', { x: 0.45, y: 0.92, z: -0.28 }, 0.02);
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
