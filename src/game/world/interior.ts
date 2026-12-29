import * as THREE from 'three';
import { FURNITURE, type FurnitureKind } from '../../../shared/world/furniture';
import {
  DOOR_WIDTH,
  INTERIORS,
  WALL_THICKNESS,
  type Furniture,
  type InteriorId,
} from '../../../shared/world/interiors';
import { createRng, hashString } from '../../../shared/core/math';
import { GeoBuilder } from '../render/geo';
import { floorTexture, textTexture, type WorldMaterials } from '../render/materials';

interface Kit {
  main: GeoBuilder;
  /** Screens, lamps, and signs that stay bright. */
  bright: GeoBuilder;
  accent: string;
  rng: () => number;
}

const WOOD = '#b07a47';
const WOOD_LIGHT = '#cf9f68';
const WOOD_DARK = '#7a5031';
const METAL = '#59656c';
const DARK = '#2b3138';
const CREAM = '#f6ecd8';
const BOOKS = [
  '#c8553d',
  '#2f6f73',
  '#e7b93f',
  '#34466f',
  '#6f9a53',
  '#8a4f6d',
  '#e9dcc3',
  '#e08a3c',
];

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

/** Every piece is drawn facing +Z at the origin, matching its size in the shared catalog. */
const DRAW: Record<FurnitureKind, (k: Kit) => void> = {
  desk: ({ main }) => {
    main
      .soft(1.4, 0.05, 0.7, WOOD, { y: 0.71 }, 0.015)
      .soft(0.4, 0.6, 0.6, WOOD_DARK, { x: 0.45, y: 0.1 }, 0.02);
    for (const y of [0.18, 0.4])
      main.box(0.12, 0.02, 0.02, '#d8a93c', { x: 0.45, y: y + 0.12, z: 0.31 });
    main
      .box(0.05, 0.71, 0.6, WOOD_DARK, { x: -0.65 })
      .soft(0.22, 0.02, 0.3, CREAM, { x: -0.2, y: 0.76 });
    main.cylinder(0.04, 0.035, 0.1, '#c8553d', { x: 0.3, y: 0.76, z: 0.1 }, 10);
  },
  'student-desk': ({ main }) => {
    main.soft(0.7, 0.04, 0.55, WOOD_LIGHT, { y: 0.72 }, 0.015);
    legs(main, 0.66, 0.5, 0.72, METAL, 0.035);
    main.box(0.56, 0.1, 0.4, METAL, { y: 0.58 });
  },
  chair: ({ main, accent }) => {
    main
      .soft(0.46, 0.06, 0.46, accent, { y: 0.41 }, 0.025)
      .soft(0.44, 0.34, 0.05, accent, { y: 0.58, z: -0.21, rx: -0.1 }, 0.025);
    legs(main, 0.42, 0.42, 0.42, METAL, 0.032);
    for (const x of [-0.17, 0.17]) main.box(0.03, 0.22, 0.03, METAL, { x, y: 0.44, z: -0.21 });
  },
  sofa: ({ main, accent }) => {
    main
      .soft(2.3, 0.3, 0.9, accent, { y: 0.1, shade: 0.75 }, 0.07)
      .soft(2.26, 0.56, 0.26, accent, { y: 0.34, z: -0.32, rx: -0.08 }, 0.1);
    for (const x of [-0.55, 0.55])
      main.soft(
        1,
        0.15,
        0.64,
        new THREE.Color(accent).multiplyScalar(1.18),
        { x, y: 0.34, z: 0.1 },
        0.06,
      );
    for (const x of [-1.06, 1.06]) main.soft(0.2, 0.52, 0.88, accent, { x, y: 0.1 }, 0.08);
    main
      .soft(0.36, 0.34, 0.13, '#e7b93f', { x: -0.72, y: 0.47, z: -0.1, rx: -0.3, rz: 0.12 }, 0.05)
      .soft(0.34, 0.32, 0.12, CREAM, { x: 0.76, y: 0.47, z: -0.1, rx: -0.3, rz: -0.1 }, 0.05);
  },
  armchair: ({ main, accent }) => {
    const soft = new THREE.Color(accent).multiplyScalar(1.12);
    main
      .soft(0.94, 0.3, 0.88, accent, { y: 0.1, shade: 0.75 }, 0.07)
      .soft(0.9, 0.62, 0.24, accent, { y: 0.32, z: -0.31, rx: -0.1 }, 0.1);
    main.soft(0.58, 0.15, 0.62, soft, { y: 0.34, z: 0.1 }, 0.06);
    for (const x of [-0.39, 0.39]) main.soft(0.17, 0.5, 0.85, accent, { x, y: 0.1 }, 0.07);
  },
  beanbag: ({ main, rng }) => {
    const tint = ['#c8553d', '#e7b93f', '#2f6f73', '#8a4f6d'][Math.floor(rng() * 4)];
    main
      .sphere(0.46, tint, { y: 0.24, sy: 0.6, shade: 0.7 }, 16)
      .sphere(0.32, tint, { y: 0.44, z: -0.2, sy: 0.8 }, 14);
  },
  stool: ({ main, accent }) => {
    main
      .cylinder(0.2, 0.18, 0.07, accent, { y: 0.55 }, 16)
      .cylinder(0.03, 0.03, 0.55, METAL, {}, 8)
      .cylinder(0.18, 0.2, 0.03, METAL, {}, 14)
      .torus(0.13, 0.012, METAL, { y: 0.2, rx: Math.PI / 2 }, undefined, 14);
  },
  'coffee-table': ({ main }) => {
    main
      .soft(1.2, 0.05, 0.7, WOOD_LIGHT, { y: 0.35 }, 0.02)
      .soft(1.06, 0.03, 0.56, WOOD, { y: 0.13 }, 0.01);
    legs(main, 1.14, 0.64, 0.36, WOOD_DARK);
    main
      .soft(0.24, 0.03, 0.32, '#4f7db0', { x: -0.3, y: 0.4, ry: 0.3 }, 0.006)
      .soft(0.22, 0.03, 0.3, '#e08a3c', { x: -0.29, y: 0.43, ry: 0.1 }, 0.006)
      .cylinder(0.04, 0.03, 0.09, CREAM, { x: 0.32, y: 0.4, z: 0.1 }, 10);
  },
  'round-table': ({ main }) => {
    main
      .cylinder(0.6, 0.6, 0.045, WOOD_LIGHT, { y: 0.715 }, 24)
      .cylinder(0.05, 0.05, 0.7, METAL, {}, 10)
      .cylinder(0.12, 0.34, 0.04, METAL, {}, 18);
  },
  'long-table': ({ main, bright }) => {
    main.soft(3.2, 0.06, 0.9, WOOD, { y: 0.7 }, 0.02);
    for (const x of [-1.35, 1.35]) main.soft(0.1, 0.7, 0.7, WOOD_DARK, { x }, 0.02);
    main.box(2.6, 0.08, 0.06, WOOD_DARK, { y: 0.3 });
    main.cylinder(0.02, 0.05, 0.3, '#d8a93c', { y: 0.76 }, 8);
    bright.box(0.5, 0.07, 0.14, '#ffe3a8', { y: 1.05 });
    main.box(0.52, 0.03, 0.16, '#3f6a5c', { y: 1.12 });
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
  'low-shelf': (k) => {
    const { main } = k;
    main.box(2, 1.1, 0.04, WOOD_DARK, { z: -0.2 });
    for (const x of [-0.98, 0.98]) main.box(0.04, 1.1, 0.45, WOOD, { x });
    for (let i = 0; i < 3; i += 1) main.box(1.96, 0.04, 0.45, WOOD, { y: i * 0.53 });
    for (let i = 0; i < 2; i += 1) books(k, 1.86, 0.04 + i * 0.53, 0.04, 0.38);
    main
      .cylinder(0.09, 0.07, 0.14, '#c8553d', { x: 0.6, y: 1.1 }, 12)
      .sphere(0.14, '#5d8f45', { x: 0.6, y: 1.34 }, 9);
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
    main.sphere(0.055, '#d8a93c', { x: -0.6, y: 1.07, z: 0.18, sy: 0.7 }, 12);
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
      [-1.2, 2.1, 1.1, '#34466f'],
      [-1.1, 1.9, 1.3, '#59656c'],
      [-1.25, 1.74, 1, '#59656c'],
      [-1.15, 1.58, 1.2, '#59656c'],
      [1.1, 1.3, 1, '#c8553d'],
    ] as const)
      main.box(w, 0.025, 0.012, c, { x, y, z: 0.036 });
    main
      .torus(0.3, 0.012, '#c8553d', { x: 0.9, y: 1.78, z: 0.04 }, undefined, 22)
      .box(0.62, 0.02, 0.012, '#2f6f73', { x: 0.9, y: 1.77, z: 0.04, rz: 0.6 });
    for (const [x, c] of [
      [-0.4, '#c8553d'],
      [-0.2, '#34466f'],
      [0, '#5d8f45'],
    ] as const)
      main.box(0.13, 0.025, 0.025, c, { x, y: 0.98, z: 0.09 });
  },
  lectern: ({ main, bright }) => {
    main
      .soft(0.55, 1, 0.42, WOOD, { shade: 0.8 }, 0.03)
      .soft(0.7, 0.05, 0.5, WOOD_DARK, { y: 1.03, rx: 0.3 }, 0.02);
    bright.box(0.4, 0.012, 0.28, '#f6e7bd', { y: 1.085, rx: 0.3 });
    main.cylinder(0.13, 0.13, 0.03, '#d8a93c', { y: 0.62, z: 0.205, rx: Math.PI / 2 }, 18);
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
      .box(0.08, 0.7, 0.08, '#c8553d', { y: 0.12, z: -0.22, rx: -0.1 })
      .soft(0.26, 0.08, 0.3, DARK, { y: 0.84, z: -0.28 }, 0.035);
    main
      .box(0.08, 0.8, 0.08, '#c8553d', { y: 0.2, z: 0.36, rx: 0.12 })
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
    main.box(7, 5.5, 0.5, '#d9b98c', { shade: 0.85 });
    for (const [x, w, y, h, tilt] of [
      [-2, 2.4, 0.4, 2.6, 0.08],
      [1.7, 2.6, 1.8, 3, -0.05],
      [-1.1, 2, 3.2, 1.9, 0.05],
    ] as const)
      main.box(w, h, 0.4, '#c9a673', { x, y, z: 0.14, rx: tilt });
    const holds = ['#c8553d', '#e7b93f', '#2f6f73', '#8a4f6d', '#4f7db0'];
    for (let i = 0; i < 64; i += 1)
      main.sphere(
        0.07 + rng() * 0.05,
        holds[i % 5],
        {
          x: rng() * 6.6 - 3.3,
          y: 0.3 + rng() * 5,
          z: 0.34 + rng() * 0.05,
          sy: 0.7,
          rz: rng() * 3,
        },
        7,
      );
    main.cylinder(0.012, 0.012, 5.2, '#e08a3c', { x: 0.4, y: 0.2, z: 0.46 }, 5);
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
    const quilt = [accent, '#c8553d', '#6f9a53', '#8a4f6d'][Math.floor(rng() * 4)];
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
        .sphere(0.025, '#d8a93c', { x: x * 0.3, y: 1.05, z: 0.32 }, 8);
  },
  dresser: ({ main }) => {
    main.box(1, 0.92, 0.48, WOOD, { shade: 0.85 });
    for (let i = 0; i < 3; i += 1)
      main
        .box(0.9, 0.25, 0.03, WOOD_LIGHT, { y: 0.07 + i * 0.285, z: 0.24 })
        .sphere(0.022, '#d8a93c', { y: 0.2 + i * 0.285, z: 0.27 }, 8);
    main
      .box(0.26, 0.34, 0.03, '#e7b93f', { x: -0.2, y: 0.94, z: -0.08, rx: -0.15 })
      .box(0.2, 0.27, 0.035, '#8fb9c4', { x: -0.2, y: 0.975, z: -0.078, rx: -0.15 })
      .cylinder(0.05, 0.04, 0.12, '#c8553d', { x: 0.25, y: 0.94 }, 10)
      .sphere(0.1, '#5d8f45', { x: 0.25, y: 1.12 }, 8);
  },
  'floor-lamp': ({ main, bright }) => {
    main.cylinder(0.14, 0.15, 0.03, DARK, {}, 16).cylinder(0.015, 0.015, 1.45, '#c79a3d', {}, 8);
    bright.cylinder(0.13, 0.2, 0.28, '#ffe6b0', { y: 1.42 }, 18);
  },
  plant: ({ main, rng }) => {
    main
      .cylinder(0.2, 0.15, 0.36, '#c8714f', { shade: 0.8 }, 14)
      .cylinder(0.18, 0.18, 0.02, '#4e3828', { y: 0.345 }, 12)
      .cylinder(0.02, 0.03, 0.55, '#6d4b30', { y: 0.35 }, 6);
    for (let i = 0; i < 15; i += 1) {
      const a = i * 2.4;
      const r = 0.1 + rng() * 0.16;
      main.sphere(
        0.13,
        i % 3 ? '#4f8042' : '#74a352',
        {
          x: Math.sin(a) * r,
          y: 0.72 + (i / 15) * 0.72,
          z: Math.cos(a) * r,
          sy: 0.34,
          sx: 1.25,
          rz: Math.sin(a) * -0.7,
          rx: Math.cos(a) * 0.7,
          ry: a,
        },
        8,
      );
    }
  },
  vending: ({ main, bright }) => {
    main
      .soft(1, 2, 0.85, '#c8553d', { shade: 0.85 }, 0.04)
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
    main.box(0.1, 0.13, 0.012, '#e7b93f', { x: 0.1, y: 0.87, z: 0.295, rz: 0.1 });
  },
  'pool-table': ({ main }) => {
    main
      .soft(2.6, 0.22, 1.4, WOOD_DARK, { y: 0.62 }, 0.05)
      .box(2.34, 0.03, 1.14, '#2f7f5e', { y: 0.82 });
    legs(main, 2.4, 1.2, 0.64, WOOD_DARK, 0.14);
    for (const x of [-1.2, 0, 1.2])
      for (const z of [-0.6, 0.6]) main.cylinder(0.07, 0.07, 0.02, DARK, { x, y: 0.835, z }, 12);
    ['#e7b93f', '#34466f', '#c8553d', '#8a4f6d', '#e08a3c', '#2f6f73'].forEach((tint, i) =>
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
      .soft(0.8, 0.95, 0.8, '#34466f', { shade: 0.85 }, 0.03)
      .soft(0.8, 0.95, 0.42, '#34466f', { y: 0.92, z: -0.18 }, 0.03)
      .box(0.74, 0.06, 0.4, DARK, { y: 0.95, z: 0.16, rx: 0.2 });
    bright
      .box(0.6, 0.46, 0.012, '#5fc2b0', { y: 1.1, z: 0.045, rx: -0.12 })
      .box(0.7, 0.2, 0.012, '#ffd35c', { y: 1.63, z: 0.042 });
    for (const [x, y] of [
      [-0.12, 1.32],
      [0.05, 1.42],
      [0.16, 1.3],
      [-0.02, 1.2],
    ])
      bright.box(0.07, 0.05, 0.012, '#fff7da', { x, y, z: 0.055 });
    main
      .cylinder(0.012, 0.012, 0.09, METAL, { x: -0.2, y: 1, z: 0.18 }, 6)
      .sphere(0.03, '#c8553d', { x: -0.2, y: 1.1, z: 0.18 }, 8);
    for (const x of [0.05, 0.14, 0.23])
      main.sphere(0.025, '#e7b93f', { x, y: 1.0, z: 0.2, sy: 0.6 }, 8);
  },
  piano: ({ main }) => {
    main
      .soft(1.6, 1.2, 0.42, '#5a3524', { z: -0.12 }, 0.03)
      .soft(1.5, 0.09, 0.42, '#5a3524', { y: 0.66, z: 0.16 }, 0.02)
      .box(1.36, 0.025, 0.2, '#fffbf0', { y: 0.745, z: 0.22 });
    for (let i = 0; i < 24; i += 1)
      if (![2, 6, 9, 13, 16, 20].includes(i))
        main.box(0.03, 0.025, 0.11, '#26211e', { x: -0.65 + i * 0.0565, y: 0.768, z: 0.175 });
    for (const x of [-0.68, 0.68]) main.box(0.08, 0.66, 0.08, '#5a3524', { x, z: 0.3 });
    main.box(0.44, 0.28, 0.012, CREAM, { y: 0.86, z: 0.115, rx: -0.12 });
  },
  'notice-board': ({ main, rng }) => {
    main
      .soft(2.2, 1.2, 0.07, WOOD_DARK, { y: 1 }, 0.02)
      .box(2.06, 1.06, 0.08, '#c99e6a', { y: 1.07 });
    for (let i = 0; i < 9; i += 1) {
      const x = -0.8 + (i % 5) * 0.4;
      const y = i < 5 ? 1.64 : 1.18;
      main.box(
        0.26 + rng() * 0.08,
        0.34 + rng() * 0.07,
        0.01,
        [CREAM, '#f2c5b2', '#a9c9c5', '#f1d98f'][i % 4],
        { x: x + (i >= 5 ? 0.2 : 0), y, z: 0.045, rz: (rng() - 0.5) * 0.16 },
      );
    }
  },
  'clothes-rack': ({ main }) => {
    for (const x of [-0.9, 0.9])
      main.cylinder(0.02, 0.02, 1.5, METAL, { x }, 8).box(0.05, 0.03, 0.6, METAL, { x });
    main.cylinder(0.02, 0.02, 1.84, METAL, { x: 0.92, y: 1.48, rz: Math.PI / 2 }, 8);
    const tints = ['#2f6f73', '#c8553d', '#e7b93f', '#34466f', '#f0e6d0'];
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
  tv: ({ main, bright }) => {
    main.soft(2, 1.15, 0.08, DARK, { y: 1.15 }, 0.02);
    bright
      .box(1.88, 1.03, 0.012, '#3f7d90', { y: 1.21, z: 0.04 })
      .box(1.88, 0.3, 0.012, '#5f9a56', { y: 1.21, z: 0.043 })
      .sphere(0.13, '#ffd772', { x: 0.5, y: 1.9, z: 0.04, sz: 0.1 }, 14);
  },
  painting: ({ main, rng }) => {
    const set = [
      ['#e08a3c', '#f3d08b', '#2f6f73'],
      ['#8fb9c4', '#f6ecd8', '#34466f'],
      ['#6f9a53', '#e7d9a4', '#c8553d'],
    ][Math.floor(rng() * 3)];
    main
      .box(1.6, 1.1, 0.06, WOOD_DARK, { y: 1.2 })
      .box(1.46, 0.96, 0.07, set[1], { y: 1.27 })
      .box(1.46, 0.34, 0.074, set[2], { y: 1.27 })
      .sphere(0.17, set[0], { x: 0.3, y: 1.82, z: 0.03, sz: 0.08 }, 16)
      .sphere(0.36, set[2], { x: -0.32, y: 1.58, z: 0.015, sz: 0.08, sy: 0.55 }, 14);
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
      .soft(0.4, 0.2, 0.3, '#c8553d', { x: -0.7, y: 0.92 }, 0.03)
      .box(0.36, 0.03, 0.26, '#5d8f45', { x: 0.1, y: 0.92 })
      .cylinder(0.03, 0.03, 0.2, '#e7b93f', { x: 0.7, y: 0.92, z: 0.2 }, 8)
      .soft(0.3, 0.16, 0.22, DARK, { x: 0.68, y: 0.92, z: -0.15 }, 0.02);
  },
  printer: ({ main, bright }) => {
    main.soft(0.66, 0.6, 0.66, WOOD_DARK, {}, 0.02);
    for (const x of [-0.31, 0.31])
      for (const z of [-0.31, 0.31]) main.box(0.045, 0.78, 0.045, '#e08a3c', { x, y: 0.6, z });
    main
      .box(0.66, 0.05, 0.66, '#e08a3c', { y: 1.35 })
      .box(0.5, 0.02, 0.5, DARK, { y: 0.68 })
      .box(0.6, 0.03, 0.03, METAL, { y: 1.05 });
    bright.box(0.52, 0.02, 0.02, '#fff0c4', { y: 1.33, z: 0.25 });
    main
      .sphere(0.07, '#5fc2b0', { y: 0.78, sy: 1.2 }, 10)
      .sphere(0.055, '#5fc2b0', { y: 0.88 }, 10);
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
      .cylinder(1.5, 1.5, 0.015, '#f0dfbd', {}, 34)
      .cylinder(1.36, 1.36, 0.018, accent, {}, 34)
      .cylinder(0.6, 0.6, 0.021, '#e7b93f', {}, 28);
  },
  'rug-long': ({ main, accent }) => {
    main.box(5, 0.012, 3, accent).box(4.7, 0.015, 2.7, '#f0dfbd').box(4.4, 0.018, 2.4, accent);
  },
  mat: ({ main, accent }) => {
    main
      .soft(3, 0.02, 2, accent, {}, 0.008)
      .box(2.7, 0.023, 1.7, new THREE.Color(accent).multiplyScalar(1.25));
  },
};

export interface InteriorScene {
  group: THREE.Group;
  doors: Map<string, THREE.Group>;
  dispose: () => void;
}

export function buildInterior(
  id: InteriorId,
  materials: WorldMaterials,
  detailedFloor: boolean,
): InteriorScene {
  const interior = INTERIORS[id];
  const { width, depth, height, accent } = interior;
  const kit: Kit = {
    main: new GeoBuilder(),
    bright: new GeoBuilder(),
    accent,
    rng: createRng(hashString(id)),
  };
  const { main, bright } = kit;
  const trash: { dispose: () => void }[] = [];
  const group = new THREE.Group();
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    shadows = true,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    trash.push(geometry);
    group.add(mesh);
    return mesh;
  };

  // Floor
  const floorMap = detailedFloor ? floorTexture(interior.floor) : null;
  const floorMaterial = new THREE.MeshPhongMaterial({
    color: interior.floorColor,
    ...(floorMap ? { map: floorMap } : {}),
    shininess: 40,
    specular: interior.floor === 'carpet' ? '#000000' : '#2b2b2b',
  });
  trash.push(floorMaterial);
  if (floorMap) trash.push(floorMap);
  const floorGeometry = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  const uv = floorGeometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * depth);
  add(floorGeometry, floorMaterial, false);

  // Shell: outer walls with a wainscot, tall windows, and trim. Single-sided so an outside camera sees in.
  const wall = interior.wall;
  const dado = new THREE.Color(accent).lerp(new THREE.Color(wall), 0.22);
  const wallSpan = (
    length: number,
    outerX: number,
    outerZ: number,
    ry: number,
    door: boolean,
  ): void => {
    const draw = (g: GeoBuilder, run: () => void): void => {
      g.oneSided(outerX, 0, outerZ, ry, run);
    };
    draw(main, () => {
      const segments: [number, number][] = door
        ? [
            [-length / 2, -1.2],
            [1.2, length / 2],
          ]
        : [[-length / 2, length / 2]];
      for (const [from, to] of segments) {
        const w = to - from;
        const x = (from + to) / 2;
        main.box(w, height, 0.2, wall, { x, z: -0.1 });
        main
          .box(w, 0.95, 0.04, dado, { x, z: 0.02 })
          .box(w, 0.07, 0.07, CREAM, { x, y: 0.95, z: 0.03 })
          .box(w, 0.12, 0.06, CREAM, { x, z: 0.03 });
      }
      main.box(length, 0.16, 0.12, CREAM, { y: height - 0.16, z: 0.05 });
      if (door) {
        main.box(2.4, height - 2.8, 0.2, wall, { y: 2.8, z: -0.1 });
        for (const x of [-1.26, 1.26]) main.box(0.14, 2.86, 0.3, CREAM, { x });
        main.box(2.66, 0.16, 0.3, CREAM, { y: 2.8 });
        for (const x of [-0.59, 0.59]) main.box(0.06, 2.8, 0.06, accent, { x: x * 2, z: -0.06 });
        for (const x of [-0.12, 0.12]) main.box(0.04, 0.7, 0.05, '#d8a93c', { x, y: 0.8, z: 0 });
        main.box(0.06, 2.8, 0.06, accent, { z: -0.06 });
      }
      const count = Math.floor(length / 5.2);
      if (height > 6) {
        for (let i = 0; i < count; i += 1)
          main.box(3, 1.3, 0.05, CREAM, {
            x: (i - (count - 1) / 2) * 5.2,
            y: height - 2,
            z: 0.005,
          });
        for (let i = 0; i <= count; i += 1) {
          const x = (i - count / 2) * 5.2;
          // A strip rather than a post: a post's sides would stand between an outside camera and the player.
          main.box(0.34, height, 0.0004, CREAM, { x, z: 0.1198, shade: 0.9 });
          if (i > 0 && i < count && !(door && Math.abs(x) < 3))
            main
              .box(0.9, 2.1, 0.03, accent, { x, y: height - 4.4, z: 0.14 })
              .box(0.9, 0.16, 0.035, '#e7b93f', { x, y: height - 4.3, z: 0.14 })
              .cylinder(
                0.24,
                0.24,
                0.02,
                CREAM,
                { x, y: height - 3.1, z: 0.15, rx: Math.PI / 2 },
                18,
              );
        }
      }
      for (let i = 0; i < count; i += 1) {
        const x = (i - (count - 1) / 2) * 5.2;
        if (door && Math.abs(x) < 2.6) continue;
        const h = Math.min(2.1, height - 2);
        main
          .box(1.9, h + 0.24, 0.07, CREAM, { x, y: 1.2, z: 0.01 })
          .box(2.1, 0.07, 0.2, CREAM, { x, y: 1.14, z: 0.05 })
          .box(0.06, h, 0.09, CREAM, { x, y: 1.32, z: 0.03 });
      }
    });
    draw(bright, () => {
      const count = Math.floor(length / 5.2);
      for (let i = 0; i < count; i += 1) {
        const x = (i - (count - 1) / 2) * 5.2;
        if (door && Math.abs(x) < 2.6) continue;
        const h = Math.min(2.1, height - 2);
        for (const side of [-1, 1])
          bright.box(0.86, h, 0.02, '#c9e3e4', { x: x + side * 0.47, y: 1.32, z: 0.042 });
      }
      // Tall halls get a clerestory so the upper walls are not blank.
      if (height > 6)
        for (let i = 0; i < count; i += 1)
          for (const side of [-0.95, 0, 0.95])
            bright.box(0.86, 1.1, 0.02, '#d8ecec', {
              x: (i - (count - 1) / 2) * 5.2 + side,
              y: height - 1.9,
              z: 0.03,
            });
      if (door)
        for (const side of [-1, 1])
          bright.box(1.1, 2.75, 0.03, '#d3e8e2', { x: side * 0.6, z: -0.08 });
    });
  };
  wallSpan(width, 0, -depth / 2 + 0.1, 0, false);
  wallSpan(width, 0, depth / 2 - 0.1, Math.PI, true);
  wallSpan(depth, -width / 2 + 0.1, 0, Math.PI / 2, false);
  wallSpan(depth, width / 2 - 0.1, 0, -Math.PI / 2, false);

  // Partitions with door frames
  const ph = interior.partitionHeight;
  for (const { x1, z1, x2, z2 } of interior.walls) {
    const along = z1 === z2;
    const length = along ? x2 - x1 : z2 - z1;
    const at = { x: (x1 + x2) / 2, z: (z1 + z2) / 2 };
    const size = (extra: number, h: number): [number, number, number] =>
      along ? [length, h, WALL_THICKNESS + extra] : [WALL_THICKNESS + extra, h, length];
    main
      .box(...size(0, ph), wall, at)
      .box(...size(0.05, 0.95), dado, at)
      .box(...size(0.09, 0.07), CREAM, { ...at, y: 0.95 })
      .box(...size(0.07, 0.12), CREAM, at)
      .box(...size(0.06, 0.1), CREAM, { ...at, y: ph - 0.1 });
  }
  const doors = new Map<string, THREE.Group>();
  const signs: { text: string; x: number; y: number; z: number; ry: number; w: number }[] = [];
  const leaf = new GeoBuilder()
    .box(DOOR_WIDTH - 0.06, 2.34, 0.06, WOOD, { x: (DOOR_WIDTH - 0.06) / 2 })
    .box(0.62, 0.8, 0.075, '#a9c6cc', { x: DOOR_WIDTH / 2, y: 1.2 })
    .box(1.05, 0.7, 0.07, WOOD_LIGHT, { x: DOOR_WIDTH / 2, y: 0.24 })
    .sphere(0.045, '#d8a93c', { x: DOOR_WIDTH - 0.2, y: 1, z: 0.07 }, 10)
    .sphere(0.045, '#d8a93c', { x: DOOR_WIDTH - 0.2, y: 1, z: -0.07 }, 10)
    .build();
  trash.push(leaf);
  for (const door of interior.doors) {
    const along = door.axis === 'x';
    main.at(door.x, 0, door.z, along ? 0 : Math.PI / 2, () => {
      for (const x of [-1, 1])
        main.box(0.09, 2.5, 0.32, CREAM, { x: (x * (DOOR_WIDTH + 0.06)) / 2 });
      main.box(DOOR_WIDTH + 0.24, 0.12, 0.32, CREAM, { y: 2.42 });
      if (ph > 2.54) main.box(DOOR_WIDTH, ph - 2.54, WALL_THICKNESS, wall, { y: 2.54 });
    });
    const hinge = new THREE.Group();
    hinge.position.set(
      along ? door.x - DOOR_WIDTH / 2 + 0.03 : door.x,
      0,
      along ? door.z : door.z + DOOR_WIDTH / 2 - 0.03,
    );
    hinge.rotation.y = along ? 0 : Math.PI / 2;
    hinge.userData.closed = hinge.rotation.y;
    const panel = new THREE.Mesh(leaf, materials.main);
    panel.castShadow = true;
    hinge.add(panel);
    group.add(hinge);
    doors.set(door.id, hinge);
    for (const side of [-1, 1])
      signs.push({
        text: door.label,
        x: door.x + (along ? 0 : side * 0.18),
        y: Math.min(2.78, ph - 0.22),
        z: door.z + (along ? side * 0.18 : 0),
        ry: along ? (side > 0 ? 0 : Math.PI) : (side * Math.PI) / 2,
        w: 1.5,
      });
  }

  // Upper level
  for (const slab of interior.slabs) {
    const at = { x: (slab.minX + slab.maxX) / 2, z: (slab.minZ + slab.maxZ) / 2 };
    const w = slab.maxX - slab.minX;
    const d = slab.maxZ - slab.minZ;
    main
      .box(w, 0.22, d, CREAM, { ...at, y: slab.y - 0.3 })
      .box(w, 0.08, d, interior.floorColor, { ...at, y: slab.y - 0.08 })
      .box(w, 0.36, 0.1, accent, { x: at.x, y: slab.y - 0.36, z: slab.maxZ });
    for (let x = slab.minX + 4; x < slab.maxX - 2; x += 6)
      bright.box(2, 0.03, 0.3, '#fff0cc', { x, y: slab.y - 0.33, z: at.z });
  }
  for (const rail of interior.rails) {
    const length = rail.x2 - rail.x1;
    const x = (rail.x1 + rail.x2) / 2;
    main.box(length, 0.07, 0.09, WOOD_DARK, { x, y: interior.railY + 1, z: rail.z1 });
    for (let i = 0; i <= length / 0.35; i += 1)
      main.box(0.025, 1, 0.025, DARK, { x: rail.x1 + i * 0.35, y: interior.railY, z: rail.z1 });
  }
  for (const stairs of interior.stairs) {
    const steps = 20;
    const run = (stairs.maxZ - stairs.minZ) / steps;
    const w = stairs.maxX - stairs.minX;
    const x = (stairs.minX + stairs.maxX) / 2;
    for (let i = 0; i < steps; i += 1) {
      const t = (i + 0.5) / steps;
      const y = stairs.y0 + (stairs.y1 - stairs.y0) * t;
      const z = stairs.minZ + (i + 0.5) * run;
      main
        .box(w, Math.max(0.05, y - 0.06), run, CREAM, { x, z, shade: 0.85 })
        .box(w + 0.06, 0.06, run + 0.05, WOOD, { x, y: Math.max(0, y - 0.06), z });
      if (i % 2 === 0)
        for (const side of [-1, 1])
          main.box(0.035, 0.95, 0.035, DARK, { x: x + (side * w) / 2, y, z });
    }
    const rise = stairs.y0 - stairs.y1;
    const length = Math.hypot(stairs.maxZ - stairs.minZ, rise);
    for (const side of [-1, 1])
      main.box(0.08, 0.07, length, WOOD_DARK, {
        x: x + (side * w) / 2,
        y: (stairs.y0 + stairs.y1) / 2 + 0.94,
        z: (stairs.minZ + stairs.maxZ) / 2,
        rx: Math.atan2(rise, stairs.maxZ - stairs.minZ),
      });
  }

  // Ceiling beams and pendant lights leave the room open to the camera.
  const rows = Math.max(2, Math.round(depth / 8));
  const columns = Math.max(2, Math.round(width / 8));
  for (let r = 0; r < rows; r += 1) {
    const z = ((r + 0.5) / rows - 0.5) * depth;
    main.box(width - 0.2, 0.22, 0.26, WOOD, { y: height - 0.22, z });
    for (let c = 0; c < columns; c += 1) {
      const x = ((c + 0.5) / columns - 0.5) * width;
      const drop = Math.min(1.3, height * 0.18);
      main
        .cylinder(0.012, 0.012, drop, DARK, { x, y: height - 0.2 - drop, z }, 5)
        .cylinder(0.08, 0.32, 0.2, accent, { x, y: height - 0.34 - drop, z }, 18);
      bright.sphere(0.13, '#fff3d6', { x, y: height - 0.36 - drop, z }, 12);
    }
  }
  main.box(2.4, 0.015, 1.5, '#5a4a3c', { z: depth / 2 - 1 });

  for (const piece of interior.furniture) drawPiece(kit, piece);

  add(main.build(), materials.main);
  const brightMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
  trash.push(brightMaterial);
  add(bright.build(), brightMaterial, false).receiveShadow = false;
  const ceilingGeometry = new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2);
  const ceilingMaterial = new THREE.MeshLambertMaterial({ color: '#f3e8d3', emissive: '#9c9180' });
  trash.push(ceilingMaterial);
  add(ceilingGeometry, ceilingMaterial, false).position.y = height;

  for (const sign of signs) {
    const texture = textTexture([{ text: sign.text, size: 56, color: '#fbf3df' }], {
      width: 512,
      height: 96,
      background: '#2c3350',
      radius: 18,
    });
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
    trash.push(texture, material);
    const mesh = add(new THREE.PlaneGeometry(sign.w, sign.w * (96 / 512)), material, false);
    mesh.position.set(sign.x, sign.y, sign.z);
    mesh.rotation.y = sign.ry;
  }
  return { group, doors, dispose: () => trash.forEach((item) => item.dispose()) };
}

function drawPiece(kit: Kit, piece: Furniture): void {
  const angle = (piece.turn * Math.PI) / 2;
  kit.main.at(piece.x, piece.y, piece.z, angle, () =>
    kit.bright.at(piece.x, piece.y, piece.z, angle, () => DRAW[piece.kind](kit)),
  );
}

/** Exposed for tests: every catalog entry must have a model. */
export const FURNITURE_MODELS = DRAW satisfies Record<keyof typeof FURNITURE, unknown>;
