import * as THREE from 'three';
import { EVENTS } from '../../../shared/env/events';
import { PITCH } from '../../../shared/world/anchors';
import { getCampus } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';
import { GeoBuilder } from '../render/geo';
import type { WorldMaterials } from '../render/materials';

/** Runs drawing calls on the ground at an offset from the middle of the venue. */
type Put = (dx: number, dz: number, turn: number, draw: () => void) => void;

/** Overhead and flat dressing only: nothing here stands where someone could walk into it. */
const DECOR: Record<string, (main: GeoBuilder, glow: GeoBuilder, put: Put) => void> = {
  'midday-market': (main, glow, put) => {
    const covers = ['#7a2f2a', '#2c4a5a', '#8d7a3a', '#33503c'];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      put(Math.sin(angle) * 9, Math.cos(angle) * 9, angle, () => {
        for (const x of [-1.5, 1.5])
          for (const z of [-1.5, 1.5]) main.cylinder(0.025, 0.025, 2.5, '#d5d6d3', { x, z }, 6);
        main.hip(3.3, 0.85, 3.3, covers[i], { y: 2.5 });
        for (const side of [-1.65, 1.65]) {
          main.box(3.3, 0.24, 0.015, covers[i], { y: 2.27, z: side });
          main.box(0.015, 0.24, 3.3, covers[i], { x: side, y: 2.27 });
        }
        main.box(2.7, 0.02, 2.4, '#77706a', { y: 0.02 });
      });
    }
    lights(main, glow, put, 6.2);
  },
  'sunrise-stretch': (main, _glow, put) => {
    const tints = ['#5d4a6b', '#4e6650', '#3f5a78', '#8a6240', '#6b3f4c'];
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2 + 0.3;
      const distance = 3.6 * (0.75 + 0.25 * ((i * 7) % 3));
      put(Math.sin(angle) * distance, Math.cos(angle) * distance, angle, () =>
        main.soft(0.66, 0.012, 1.78, tints[i % tints.length], { y: 0.03 }, 0.005),
      );
    }
  },
  commencement: ceremony('commencement'),
  'commencement-marietta': ceremony('commencement-marietta'),
  'lantern-evening': (main, glow, put) => {
    lights(main, glow, put, 9);
    // Paper lanterns at different heights, between the strings of lights.
    const paper = ['#ffb765', '#ffd08a', '#ff9d5c', '#ffe0ad'];
    for (let i = 0; i < 18; i += 1) {
      const angle = i * 2.4;
      const away = 1.6 + Math.sqrt(i / 18) * 6.2;
      put(Math.sin(angle) * away, Math.cos(angle) * away, angle, () => {
        const y = 2.9 + ((i * 7) % 5) * 0.22;
        glow.sphere(0.17, paper[i % paper.length], { y }, 12);
        main.cylinder(0.07, 0.07, 0.03, '#3a2c20', { y: y + 0.15 }, 10);
        main.cylinder(0.004, 0.004, 4.1 - y, '#23262a', { y: y + 0.18 }, 4);
      });
    }
    // The wires they hang from.
    for (let i = 0; i < 4; i += 1)
      put(0, 0, (i / 4) * Math.PI, () =>
        main.box(0.01, 0.01, 17.6, '#23262a', { y: 4.1 }).cylinder(0.01, 0.01, 0.01, '#23262a', {}),
      );
  },
  'pickup-game': (main, _glow, put) => {
    const { marker } = event('pickup-game');
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        put(
          PITCH.x + (sx * PITCH.length) / 2 - marker[0],
          PITCH.z + (sz * PITCH.width) / 2 - marker[1],
          0,
          () =>
            main
              .cylinder(0.015, 0.015, 1.5, '#e9e7e0', {}, 6)
              .box(0.36, 0.26, 0.012, '#c08a26', { x: 0.19, y: 1.22 }),
        );
  },
  'sunset-sessions': (main, glow, put) => lights(main, glow, put, 11),
  stargazing: (main, _glow, put) => {
    const rugs = ['#34406a', '#6b4a35', '#54395e', '#2f5558'];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + 0.7;
      put(Math.sin(angle) * 6.4, Math.cos(angle) * 6.4, angle, () =>
        main.soft(1.9, 0.012, 1.5, rugs[i], { y: 0.03 }, 0.005),
      );
    }
    put(0, 0, 0.6, () => {
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        main.cylinder(
          0.02,
          0.02,
          1.25,
          '#5c4230',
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
        .cylinder(0.09, 0.11, 1.15, '#d8d9d8', { y: 0.98, z: -0.42, rx: 0.9 }, 18)
        .cylinder(0.12, 0.12, 0.12, '#1c1f21', { y: 1.66, z: 0.42, rx: 0.9 }, 18)
        .cylinder(0.035, 0.035, 0.16, '#1c1f21', { y: 0.92, z: -0.5, rx: 0.9 }, 10);
    });
  },
};

/** Bunting in the evening colours of the game, and a carpet up to where the names are read. */
function ceremony(id: string): (typeof DECOR)[string] {
  return (main, _glow, put) => {
    const tints = ['#c9a45a', '#f1ece0', '#3b3f45'];
    const radius = event(id).campus === 'kennesaw' ? 13 : 10;
    for (let i = 0; i < 10; i += 1) {
      const [a, b] = [i / 10, (i + 1) / 10].map((t) => t * Math.PI * 2);
      put(Math.sin(a) * radius, Math.cos(a) * radius, 0, () =>
        main.cylinder(0.03, 0.04, 3.7, '#2a2d30', {}, 8),
      );
      for (let k = 1; k < 12; k += 1) {
        const t = k / 12;
        const x = (Math.sin(a) * (1 - t) + Math.sin(b) * t) * radius;
        const z = (Math.cos(a) * (1 - t) + Math.cos(b) * t) * radius;
        put(x, z, Math.atan2(Math.cos(b) - Math.cos(a), Math.sin(b) - Math.sin(a)) * -1, () =>
          main.box(0.26, 0.3, 0.008, tints[(i + k) % 3], {
            y: 3.2 - Math.sin(t * Math.PI) * 0.45,
          }),
        );
      }
    }
    put(0, 0, 0.6, () => main.box(1.6, 0.015, 7, '#7c6030', { y: 0.02 }));
  };
}

function event(id: string): (typeof EVENTS)[number] {
  const found = EVENTS.find((entry) => entry.id === id);
  if (!found) throw new Error(`No event ${id}`);
  return found;
}

/** Strings of small lights hung well above head height. */
function lights(main: GeoBuilder, glow: GeoBuilder, put: Put, radius: number): void {
  const posts = 8;
  const at = (i: number): [number, number] => [
    Math.sin((i / posts) * Math.PI * 2) * radius,
    Math.cos((i / posts) * Math.PI * 2) * radius,
  ];
  const hang = (t: number): number => 3.5 - Math.sin(t * Math.PI) * 0.5;
  for (let i = 0; i < posts; i += 1) {
    const [ax, az] = at(i);
    const [bx, bz] = at(i + 1);
    put(ax, az, 0, () => main.cylinder(0.03, 0.04, 3.6, '#2a2d30', {}, 8));
    for (let k = 1; k < 8; k += 1) {
      const t = k / 8;
      put(ax + (bx - ax) * t, az + (bz - az) * t, 0, () =>
        glow.sphere(0.04, '#ffd9a0', { y: hang(t) }, 6),
      );
    }
    // The wire the bulbs hang from, in straight pieces between them.
    const run = Math.hypot(bx - ax, bz - az);
    const ry = Math.atan2(bx - ax, bz - az);
    for (let k = 0; k < 8; k += 1) {
      const [low, high] = [hang(k / 8), hang((k + 1) / 8)];
      const t = (k + 0.5) / 8;
      put(ax + (bx - ax) * t, az + (bz - az) * t, 0, () =>
        main.box(0.012, 0.012, Math.hypot(run / 8, high - low), '#23262a', {
          y: (low + high) / 2 + 0.035,
          rx: -Math.atan2(high - low, run / 8),
          ry,
        }),
      );
    }
  }
}

/** Dresses each venue while its event is running. */
export class EventDecor {
  readonly group = new THREE.Group();
  private readonly sets = new Map<string, THREE.Group>();

  constructor(
    private readonly materials: WorldMaterials,
    private readonly campus: CampusId,
  ) {}

  update(active: string[]): void {
    for (const [id, set] of this.sets) set.visible = active.includes(id);
    for (const id of active)
      if (!this.sets.has(id) && DECOR[id] && event(id).campus === this.campus)
        this.sets.set(id, this.build(id));
  }

  private build(id: string): THREE.Group {
    const main = new GeoBuilder();
    const glow = new GeoBuilder();
    const { marker } = event(id);
    const { height } = getCampus(this.campus);
    DECOR[id](main, glow, (dx, dz, turn, draw) => {
      const [x, z] = [marker[0] + dx, marker[1] + dz];
      main.at(x, height(x, z), z, turn, () => glow.at(x, height(x, z), z, turn, draw));
    });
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
