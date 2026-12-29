import * as THREE from 'three';
import { AMPHITHEATER, FOUNTAIN, SOCCER } from '../../../shared/world/campus';
import { GeoBuilder } from '../render/geo';
import type { WorldMaterials } from '../render/materials';

/** Overhead and flat dressing only: nothing here stands where someone could walk into it. */
const DECOR: Record<string, (main: GeoBuilder, glow: GeoBuilder) => void> = {
  'midday-market': (main, glow) => {
    const stripes = ['#c8553d', '#2f6f73', '#e7b93f', '#4f7db0'];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      main.at(
        FOUNTAIN.x + Math.sin(angle) * 14.5,
        0,
        FOUNTAIN.z + Math.cos(angle) * 14.5,
        angle,
        () => {
          for (const x of [-1.5, 1.5])
            for (const z of [-1.5, 1.5]) main.cylinder(0.03, 0.03, 2.5, '#e8e2d2', { x, z }, 6);
          for (let k = 0; k < 8; k += 1)
            main.box(0.42, 0.05, 3.5, k % 2 ? '#f4eee1' : stripes[i], {
              x: -1.47 + k * 0.42,
              y: 2.5 + (k < 4 ? k : 7 - k) * 0.17,
              rz: k < 4 ? 0.38 : -0.38,
            });
          for (const z of [-1.72, 1.72])
            for (let k = 0; k < 7; k += 1)
              main.box(0.36, 0.26, 0.03, k % 2 ? stripes[i] : '#f4eee1', {
                x: -1.29 + k * 0.43,
                y: 2.24,
                z,
              });
          main
            .box(2.7, 0.025, 2.4, '#8a5f41', { y: 0.02 })
            .box(2.4, 0.03, 2.1, stripes[(i + 1) % 4], { y: 0.022 });
        },
      );
    }
    bunting(main, glow, [FOUNTAIN.x, FOUNTAIN.z], 10.4);
  },
  'sunrise-stretch': (main) => {
    const tints = ['#d67a9b', '#6f9a53', '#4f7db0', '#e08a3c', '#7a4a83'];
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2 + 0.3;
      const distance = 3.6 * (0.75 + 0.25 * ((i * 7) % 3));
      main.soft(
        0.75,
        0.03,
        1.8,
        tints[i % tints.length],
        {
          x: 16 + Math.sin(angle) * distance,
          y: 0.012,
          z: 33 + Math.cos(angle) * distance,
          ry: angle,
        },
        0.012,
      );
    }
  },
  'pickup-game': (main) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = SOCCER.x + (sx * SOCCER.length) / 2;
        const z = SOCCER.z + (sz * SOCCER.width) / 2;
        main
          .cylinder(0.018, 0.018, 1.5, '#f4eee1', { x, z }, 6)
          .box(0.36, 0.24, 0.015, '#e7b93f', { x: x + 0.19, y: 1.24, z });
      }
  },
  'sunset-sessions': (main, glow) => {
    const { x, depth, height } = AMPHITHEATER.stage;
    const z = AMPHITHEATER.z;
    const back = x - 2.35;
    for (const side of [-1, 1])
      main.box(0.16, 4.4, 0.16, '#2a2d38', { x: back, y: height, z: z + side * (depth / 2 - 0.3) });
    main.box(0.18, 0.18, depth - 0.4, '#2a2d38', { x: back, y: height + 4.3, z });
    for (let i = 0; i < 6; i += 1) {
      const lampZ = z - depth / 2 + 1.2 + i * ((depth - 2.4) / 5);
      main.cylinder(
        0.16,
        0.11,
        0.32,
        '#3a3f4e',
        { x: back + 0.18, y: height + 3.94, z: lampZ, rz: 0.7 },
        10,
      );
      glow.cylinder(
        0.13,
        0.13,
        0.03,
        ['#ffb35c', '#ff7a8a', '#7fc4ff'][i % 3],
        { x: back + 0.27, y: height + 3.92, z: lampZ, rz: 0.7 },
        10,
      );
    }
    for (const side of [-1, 1])
      main.soft(0.5, 1.05, 0.6, '#20232c', {
        x: back,
        y: height + 3.1,
        z: z + side * (depth / 2 - 0.9),
      });
    bunting(main, glow, [x + 6, z], 7, true);
  },
  stargazing: (main) => {
    const rugs = ['#34466f', '#8a5f41', '#7a4a83', '#2f6f73'];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + 0.7;
      main.soft(
        1.9,
        0.03,
        1.5,
        rugs[i],
        { x: -16 + Math.sin(angle) * 6.4, y: 0.012, z: 28 + Math.cos(angle) * 6.4, ry: angle },
        0.012,
      );
    }
    main.at(-16, 0, 28, 0.6, () => {
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        main.cylinder(
          0.025,
          0.025,
          1.25,
          '#8a5f41',
          {
            x: Math.sin(a) * 0.3,
            z: Math.cos(a) * 0.3,
            rx: -Math.cos(a) * 0.25,
            rz: Math.sin(a) * 0.25,
          },
          6,
        );
      }
      main
        .cylinder(0.1, 0.13, 1.25, '#34466f', { y: 0.98, z: -0.42, rx: 0.9 }, 14)
        .cylinder(0.145, 0.145, 0.12, '#d8a93c', { y: 1.72, z: 0.5, rx: 0.9 }, 14)
        .cylinder(0.05, 0.05, 0.16, '#d8a93c', { y: 0.92, z: -0.5, rx: 0.9 }, 10);
    });
  },
};

/** Strings of small lights hung well above head height. */
function bunting(
  main: GeoBuilder,
  glow: GeoBuilder,
  [cx, cz]: [number, number],
  radius: number,
  half = false,
): void {
  const posts = half ? 5 : 8;
  const at = (i: number): [number, number] => {
    const angle = half
      ? -Math.PI / 2 + (i / (posts - 1)) * Math.PI + Math.PI / 2
      : (i / posts) * Math.PI * 2;
    return [cx + Math.sin(angle) * radius, cz + Math.cos(angle) * radius];
  };
  const spans = half ? posts - 1 : posts;
  for (let i = 0; i < posts; i += 1) {
    const [x, z] = at(i);
    main.cylinder(0.035, 0.045, 3.6, '#3a3f4e', { x, z }, 6);
  }
  for (let i = 0; i < spans; i += 1) {
    const [ax, az] = at(i);
    const [bx, bz] = at((i + 1) % posts);
    for (let k = 1; k < 8; k += 1) {
      const t = k / 8;
      const y = 3.5 - Math.sin(t * Math.PI) * 0.55;
      glow.sphere(
        0.055,
        k % 2 ? '#ffd27a' : '#ffb35c',
        { x: ax + (bx - ax) * t, y, z: az + (bz - az) * t },
        6,
      );
    }
  }
}

/** Dresses each venue while its event is running. */
export class EventDecor {
  readonly group = new THREE.Group();
  private readonly sets = new Map<string, THREE.Group>();

  constructor(private readonly materials: WorldMaterials) {}

  update(active: string[]): void {
    for (const [id, set] of this.sets) set.visible = active.includes(id);
    for (const id of active) if (!this.sets.has(id) && DECOR[id]) this.sets.set(id, this.build(id));
  }

  private build(id: string): THREE.Group {
    const main = new GeoBuilder();
    const glow = new GeoBuilder();
    DECOR[id](main, glow);
    const set = new THREE.Group();
    for (const [builder, material] of [
      [main, this.materials.main],
      [glow, this.materials.glow],
    ] as const) {
      if (builder.empty) continue;
      const mesh = new THREE.Mesh(builder.build(), material);
      mesh.castShadow = material === this.materials.main;
      mesh.receiveShadow = true;
      set.add(mesh);
    }
    this.group.add(set);
    return set;
  }

  dispose(): void {
    for (const set of this.sets.values())
      for (const mesh of set.children) (mesh as THREE.Mesh).geometry.dispose();
    this.sets.clear();
    this.group.removeFromParent();
  }
}
