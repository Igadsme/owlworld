import { GeoBuilder } from '../src/game/render/geo';

/**
 * Source models for outdoor props. `npm run assets` turns each entry into quantised, compressed
 * meshes with a simplified distance version. Every shape here is original work for this project.
 *
 * Primitives are split by material:
 * - `main`   vertex colours as authored
 * - `tint`   multiplied by a per-instance colour (foliage, car paint)
 * - `glow`   lights up after dark
 */
export type PropMaterial = 'main' | 'tint' | 'glow';
export type PropModel = Partial<Record<PropMaterial, GeoBuilder>>;

const model = (draw: (m: Record<PropMaterial, GeoBuilder>) => void): PropModel => {
  const parts = { main: new GeoBuilder(), tint: new GeoBuilder(), glow: new GeoBuilder() };
  draw(parts);
  return Object.fromEntries(Object.entries(parts).filter(([, part]) => !part.empty));
};

const WOOD = '#a9713f';
const WOOD_DARK = '#7b4f2c';
const IRON = '#2f3a40';
const STONE = '#c9bda6';
const BARK = '#6f4e37';

/** Clump of overlapping blobs; deterministic so rebuilding never churns the file. */
function foliage(
  g: GeoBuilder,
  blobs: [number, number, number, number][],
  shades: string[],
  segments = 9,
): void {
  blobs.forEach(([x, y, z, r], i) => {
    g.sphere(
      r,
      shades[i % shades.length],
      {
        x,
        y,
        z,
        sy: 0.84,
        ry: i * 1.3,
        rz: i * 0.4,
        shade: 0.62,
      },
      segments,
    );
  });
}

export const PROP_MODELS: Record<string, PropModel> = {
  'tree-oak': model(({ main, tint }) => {
    main.cylinder(0.2, 0.36, 2.3, BARK, { shade: 0.7 }, 8);
    main.cylinder(0.08, 0.15, 1.4, BARK, { y: 1.8, rz: 0.7 }, 6);
    main.cylinder(0.08, 0.14, 1.3, BARK, { y: 1.9, rz: -0.6, ry: 1 }, 6);
    foliage(
      tint,
      [
        [0, 3.7, 0, 1.7],
        [1.15, 3.2, 0.35, 1.15],
        [-1.05, 3.25, 0.5, 1.2],
        [0.2, 3.1, -1.15, 1.2],
        [0.1, 3.15, 1.2, 1.05],
        [0.35, 4.75, 0.15, 1.15],
      ],
      ['#ffffff', '#eef4e2', '#f4f6dc', '#e2edd6'],
    );
  }),
  'tree-maple': model(({ main, tint }) => {
    main.cylinder(0.15, 0.27, 2.5, '#7a5a45', { shade: 0.7 }, 8);
    foliage(
      tint,
      [
        [0, 3.1, 0, 1.3],
        [0, 4.35, 0, 1.25],
        [0, 5.4, 0, 0.85],
        [0.75, 3.55, 0.3, 0.85],
        [-0.65, 3.7, -0.4, 0.9],
      ],
      ['#ffffff', '#f7ecd8', '#fff6e4'],
    );
  }),
  'tree-pine': model(({ main, tint }) => {
    main.cylinder(0.14, 0.26, 1.5, '#5e4433', { shade: 0.7 }, 7);
    for (let i = 0; i < 5; i += 1)
      tint.cylinder(
        0.02,
        1.65 - i * 0.29,
        1.75 - i * 0.12,
        i % 2 ? '#eef5ea' : '#ffffff',
        {
          y: 1.1 + i * 1.02,
          ry: i * 0.6,
          shade: 0.55,
        },
        9,
      );
  }),
  bush: model(({ tint }) =>
    foliage(
      tint,
      [
        [0, 0.42, 0, 0.62],
        [0.48, 0.32, 0.12, 0.44],
        [-0.45, 0.34, -0.1, 0.46],
        [0.05, 0.32, 0.45, 0.42],
      ],
      ['#ffffff', '#edf3df', '#f6f7e4'],
      8,
    ),
  ),
  bench: model(({ main }) => {
    for (const x of [-0.8, 0.8]) {
      main.soft(0.07, 0.44, 0.46, IRON, { x, z: 0.02 });
      main.soft(0.07, 0.55, 0.07, IRON, { x, y: 0.42, z: -0.22, rx: -0.18 });
      main.soft(0.06, 0.05, 0.42, IRON, { x, y: 0.66, z: 0 });
    }
    for (const z of [-0.14, 0.02, 0.18])
      main.soft(1.86, 0.045, 0.14, WOOD, { y: 0.43, z, jitter: 0.2 }, 0.015);
    for (const [y, z] of [
      [0.6, -0.255],
      [0.78, -0.29],
    ])
      main.soft(1.86, 0.13, 0.04, WOOD, { y, z, rx: -0.18, jitter: 0.2 }, 0.015);
  }),
  lamp: model(({ main, glow }) => {
    main.cylinder(0.13, 0.19, 0.34, IRON, {}, 10);
    main.cylinder(0.045, 0.065, 3.5, IRON, { y: 0.3 }, 8);
    main.cylinder(0.2, 0.09, 0.1, IRON, { y: 3.78 }, 10);
    glow.cylinder(0.19, 0.14, 0.4, '#ffe2a6', { y: 3.88 }, 10);
    main.cylinder(0.05, 0.27, 0.17, IRON, { y: 4.28 }, 10);
    main.sphere(0.055, '#d8a93c', { y: 4.49 }, 8);
  }),
  trash: model(({ main }) => {
    main.cylinder(0.27, 0.24, 0.78, '#3f6a5c', { shade: 0.75 }, 12);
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
  planter: model(({ main, tint }) => {
    main.cylinder(0.74, 0.56, 0.52, STONE, { shade: 0.78 }, 14);
    main.torus(0.73, 0.05, '#ddd2bd', { y: 0.52, rx: Math.PI / 2 }, undefined, 14);
    main.cylinder(0.66, 0.66, 0.04, '#5c4433', { y: 0.47 }, 14);
    foliage(
      tint,
      [
        [0, 0.74, 0, 0.42],
        [0.3, 0.66, 0.2, 0.3],
        [-0.28, 0.66, -0.16, 0.32],
      ],
      ['#ffffff', '#eaf1dc'],
      8,
    );
    for (const [x, z, c] of [
      [0.2, 0.42, '#e7b93f'],
      [-0.3, 0.32, '#e0715a'],
      [0.44, -0.12, '#f4eee1'],
      [-0.42, -0.26, '#e7b93f'],
      [0.06, -0.46, '#d67a9b'],
      [0.04, 0.12, '#e0715a'],
    ] as const)
      main.sphere(0.085, c, { x, y: x === 0.04 ? 1.12 : 0.84, z }, 6);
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
  sign: model(({ main }) => {
    for (const x of [-0.62, 0.62]) main.soft(0.1, 1.72, 0.1, WOOD_DARK, { x, shade: 0.75 });
    main.soft(1.5, 0.84, 0.08, '#2f6f73', { y: 0.78 });
    main.soft(1.38, 0.72, 0.1, '#fbf3df', { y: 0.84 });
    main.gable(1.7, 0.2, 0.36, '#c8553d', { y: 1.7 });
    for (const [y, w, c] of [
      [1.38, 1, '#2c3350'],
      [1.2, 1.12, '#8f8c86'],
      [1.08, 0.9, '#8f8c86'],
      [0.96, 1.04, '#8f8c86'],
    ] as const)
      main.box(w, y === 1.38 ? 0.09 : 0.045, 0.012, c, { x: (w - 1.18) / 2, y, z: 0.05 });
  }),
  'bus-shelter': model(({ main, glow }) => {
    for (const x of [-2.1, 2.1])
      for (const z of [-0.85, 0.75]) main.soft(0.1, 2.55, 0.1, IRON, { x, z });
    main.soft(4.7, 0.14, 2.1, '#2f6f73', { y: 2.55 });
    main.box(4.1, 0.05, 0.05, '#9fb7bd', { y: 0.35, z: -0.9 });
    main.box(4.1, 1.75, 0.03, '#a9c6cc', { y: 0.45, z: -0.9 });
    main.soft(3, 0.07, 0.5, WOOD, { y: 0.42, z: -0.45 });
    for (const x of [-1.2, 1.2]) main.soft(0.08, 0.42, 0.4, IRON, { x, z: -0.45 });
    glow.box(1, 1.5, 0.05, '#fff3d4', { x: 2.12, y: 0.75, z: 0, ry: Math.PI / 2 });
    main.cylinder(0.04, 0.04, 2.9, IRON, { x: 2.8, z: 0.7 }, 8);
    main.cylinder(0.3, 0.3, 0.04, '#e7b93f', { x: 2.8, y: 2.6, z: 0.72, rx: Math.PI / 2 }, 16);
  }),
  car: model(({ main, tint, glow }) => {
    tint.soft(1.78, 0.52, 4.1, '#ffffff', { y: 0.34, shade: 0.8 }, 0.16);
    tint.soft(1.56, 0.5, 2.1, '#ffffff', { y: 0.82, z: -0.2 }, 0.2);
    main.soft(1.6, 0.34, 1.78, '#33424c', { y: 0.9, z: -0.2 }, 0.1);
    main.soft(1.34, 0.32, 2.16, '#3b4c57', { y: 0.9, z: -0.2 }, 0.1);
    for (const x of [-0.8, 0.8])
      for (const z of [-1.25, 1.3])
        main
          .cylinder(0.33, 0.33, 0.22, '#23262a', { x: x - 0.11, y: 0.33, z, rz: -Math.PI / 2 }, 14)
          .cylinder(0.18, 0.18, 0.24, '#aab2b5', { x: x - 0.12, y: 0.33, z, rz: -Math.PI / 2 }, 10);
    main
      .soft(1.7, 0.16, 0.12, '#2a3034', { y: 0.32, z: 2.02 })
      .soft(1.7, 0.16, 0.12, '#2a3034', { y: 0.32, z: -2.02 });
    for (const x of [-0.62, 0.62]) {
      main.soft(0.3, 0.14, 0.06, '#fff7e0', { x, y: 0.58, z: 2.04 });
      glow.soft(0.3, 0.1, 0.05, '#c23b30', { x, y: 0.6, z: -2.05 });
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
    main.soft(2.4, 0.92, 1.2, '#e08a3c', { y: 0.34, shade: 0.85 });
    main.soft(2.6, 0.08, 1.4, '#fbf3df', { y: 1.24 });
    for (const x of [-0.8, 0.8])
      main
        .cylinder(0.32, 0.32, 0.08, '#2a2f33', { x, y: 0.32, z: 0.6, rx: Math.PI / 2 }, 14)
        .cylinder(0.12, 0.12, 0.1, '#d8a93c', { x, y: 0.32, z: 0.6, rx: Math.PI / 2 }, 10);
    for (const x of [-1.15, 1.15]) main.cylinder(0.035, 0.035, 1.2, '#fbf3df', { x, y: 1.28 }, 8);
    for (let i = 0; i < 7; i += 1)
      main.box(2.8 / 7, 0.09, 1.7, i % 2 ? '#fbf3df' : '#c8553d', { x: -1.2 + i * 0.4, y: 2.42 });
    for (let i = 0; i < 7; i += 1)
      main.box(2.8 / 7, 0.2, 0.04, i % 2 ? '#fbf3df' : '#c8553d', {
        x: -1.2 + i * 0.4,
        y: 2.24,
        z: 0.84,
      });
    main.cylinder(0.12, 0.12, 0.36, '#b8c0c2', { x: -0.7, y: 1.3 }, 10);
    main.cylinder(0.12, 0.12, 0.3, '#7b4f2c', { x: -0.35, y: 1.3 }, 10);
    main.soft(0.7, 0.3, 0.5, '#f3e4c8', { x: 0.6, y: 1.3 });
    glow
      .sphere(0.08, '#ffe2a6', { x: -0.6, y: 2.28, z: 0.4 }, 8)
      .sphere(0.08, '#ffe2a6', { x: 0.6, y: 2.28, z: 0.4 }, 8);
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
