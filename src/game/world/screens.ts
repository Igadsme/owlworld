import * as THREE from 'three';
import { createRng, hashString } from '../../../shared/core/math';
import type { FurnitureKind } from '../../../shared/world/furniture';

/** One picture that a screen can show. All of them are drawn here, on one canvas. */
const TILES = [
  'code',
  'essay',
  'sheet',
  'plot',
  'calendar',
  'lock',
  'slide-list',
  'slide-chart',
  'slide-map',
  'today',
  'notice',
  'tip',
  'menu-food',
  'menu-drinks',
  'menu-sweets',
  'game',
  'vending',
  'off',
] as const;
export type Tile = (typeof TILES)[number];

const COLUMNS = 4;
const ROWS = Math.ceil(TILES.length / COLUMNS);
const W = 512;
const H = 288;

export interface Screen {
  /** Middle of the lower edge, seen from the piece it belongs to. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Faces -Z instead of +Z. */
  back?: boolean;
  /** Leans back by this many radians. */
  lean?: number;
  tiles: readonly Tile[];
}

const WORK: readonly Tile[] = ['code', 'essay', 'sheet', 'plot', 'calendar', 'lock', 'off'];

/** Where each piece of furniture has a screen. */
export const SCREENS: Partial<Record<FurnitureKind, readonly Screen[]>> = {
  'computer-desk': [{ x: 0, y: 0.915, z: 0.139, w: 0.595, h: 0.365, back: true, tiles: WORK }],
  'info-desk': [
    { x: -0.7, y: 0.995, z: -0.236, w: 0.51, h: 0.31, back: true, tiles: ['calendar', 'sheet'] },
  ],
  tv: [{ x: 0, y: 1.18, z: 0.045, w: 1.93, h: 1.09, tiles: ['today', 'notice', 'tip'] }],
  'projector-screen': [
    { x: 0, y: 0.99, z: 0.006, w: 3.2, h: 1.8, tiles: ['slide-list', 'slide-chart', 'slide-map'] },
  ],
  'menu-board': [
    { x: -0.98, y: 2.18, z: 0.034, w: 0.94, h: 0.66, tiles: ['menu-food'] },
    { x: 0, y: 2.18, z: 0.034, w: 0.94, h: 0.66, tiles: ['menu-drinks'] },
    { x: 0.98, y: 2.18, z: 0.034, w: 0.94, h: 0.66, tiles: ['menu-sweets'] },
  ],
  arcade: [{ x: 0, y: 1.1, z: 0.052, w: 0.6, h: 0.46, lean: 0.12, tiles: ['game'] }],
  vending: [{ x: -0.11, y: 0.55, z: 0.434, w: 0.64, h: 1.3, tiles: ['vending'] }],
};
export const LAPTOP: Screen = {
  x: 0,
  y: 0.022,
  z: -0.108,
  w: 0.298,
  h: 0.186,
  lean: 0.3,
  tiles: ['code', 'essay', 'sheet', 'plot', 'calendar'],
};

/** All lit screens of one floor, in one piece. */
export class ScreenWall {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  get empty(): boolean {
    return this.index.length === 0;
  }

  /** `seed` picks what is on. */
  add(screen: Screen, base: THREE.Matrix4, seed: string): void {
    const { tiles, w, h, lean = 0, back } = screen;
    const at = TILES.indexOf(tiles[hashString(seed) % tiles.length]);
    const [column, row] = [at % COLUMNS, Math.floor(at / COLUMNS)];
    const first = this.position.length / 3;
    const side = back ? -1 : 1;
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      corner
        .set(
          screen.x + side * (s - 0.5) * w,
          screen.y + t * h * Math.cos(lean),
          screen.z - side * t * h * Math.sin(lean),
        )
        .applyMatrix4(base);
      this.position.push(corner.x, corner.y, corner.z);
      this.uv.push((column + 0.003 + s * 0.994) / COLUMNS, 1 - (row + 0.997 - t * 0.994) / ROWS);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}
const corner = new THREE.Vector3();

let shared: THREE.MeshBasicMaterial | null = null;
/** Drawn once, and kept for every building. */
export function screenMaterial(): THREE.MeshBasicMaterial {
  if (shared) return shared;
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * W;
  canvas.height = ROWS * H;
  const ctx = canvas.getContext('2d');
  if (ctx)
    TILES.forEach((tile, i) => {
      ctx.save();
      ctx.translate((i % COLUMNS) * W, Math.floor(i / COLUMNS) * H);
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      PAINT[tile](new Pen(ctx, createRng(hashString(tile))));
      ctx.restore();
    });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  shared = new THREE.MeshBasicMaterial({ map });
  return shared;
}

class Pen {
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly rng: () => number,
  ) {}

  fill(tint: string, x = 0, y = 0, w = W, h = H): this {
    this.ctx.fillStyle = tint;
    this.ctx.fillRect(x, y, w, h);
    return this;
  }

  text(words: string, x: number, y: number, size: number, tint: string, weight = 400): this {
    this.ctx.fillStyle = tint;
    this.ctx.font = `${weight} ${size}px "Bricolage Grotesque Variable", Arial, sans-serif`;
    this.ctx.fillText(words, x, y);
    return this;
  }

  right(words: string, x: number, y: number, size: number, tint: string, weight = 400): this {
    this.ctx.textAlign = 'right';
    this.text(words, x, y, size, tint, weight);
    this.ctx.textAlign = 'left';
    return this;
  }

  /** Grey words, for text that is too small to read anyway. */
  words(x: number, y: number, width: number, tint: string, high = 5): this {
    let at = x;
    while (at < x + width) {
      const w = Math.min(10 + this.rng() * 32, x + width - at);
      this.fill(tint, at, y, w, high);
      at += w + 6;
    }
    return this;
  }

  line(points: readonly (readonly [number, number])[], tint: string, width: number): this {
    this.ctx.strokeStyle = tint;
    this.ctx.lineWidth = width;
    this.ctx.lineJoin = 'round';
    this.ctx.beginPath();
    points.forEach(([x, y], i) => (i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y)));
    this.ctx.stroke();
    return this;
  }

  disc(x: number, y: number, radius: number, tint: string): this {
    this.ctx.fillStyle = tint;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, Math.PI * 2);
    this.ctx.fill();
    return this;
  }

  window(title: string): this {
    return this.fill('#e3e6e8', 0, 0, W, 20)
      .text(title, 12, 14, 11, '#4a5258', 600)
      .fill('#22272b', 0, H - 14, W, 14);
  }
}

const board = (pen: Pen, title: string): Pen =>
  pen.fill('#14202c').fill('#d9a441', 0, 0, 10, H).text(title, 30, 44, 28, '#f5f2ea', 650);

const menu = (pen: Pen, title: string, items: readonly (readonly [string, string])[]): void => {
  pen.fill('#191c1f').text(title, 24, 46, 32, '#f0c063', 650).fill('#53585d', 24, 58, 464, 2);
  items.forEach(([item, price], i) =>
    pen
      .text(item, 24, 94 + i * 38, 24, '#f1eee6')
      .right(price, 488, 94 + i * 38, 24, '#b9d6c4', 600),
  );
};

const slide = (pen: Pen, title: string): Pen =>
  pen
    .fill('#f4f3ee')
    .fill('#24384d', 0, 0, W, 62)
    .text(title, 26, 41, 26, '#ffffff', 620)
    .fill('#d9a441', 0, 62, W, 4);

const PAINT: Record<Tile, (pen: Pen) => void> = {
  code: (pen) => {
    pen.fill('#1b1f24').fill('#15181c', 0, 0, 92, H);
    for (let i = 0; i < 14; i += 1) pen.fill('#59636c', 12, 18 + i * 17, 24 + pen.rng() * 44, 4);
    const tints = ['#7fb2d9', '#c9a26d', '#9cc48c', '#c58bb5', '#c4cbd0'];
    let depth = 0;
    for (let i = 0; i < 17; i += 1) {
      depth = Math.max(0, Math.min(4, depth + Math.round(pen.rng() * 2.4 - 1.1)));
      let x = 124 + depth * 18;
      pen.fill('#454d55', 104, 14 + i * 16, 8, 4);
      for (let k = 0; k < 1 + pen.rng() * 5; k += 1) {
        const w = 12 + pen.rng() * 46;
        pen.fill(tints[Math.floor(pen.rng() * tints.length)], x, 13 + i * 16, w, 6);
        x += w + 7;
      }
    }
  },
  essay: (pen) => {
    pen.fill('#cdd2d5').window('Essay draft 3').fill('#fdfdfb', 106, 32, 300, H);
    pen.text('Rivers and the cities they made', 132, 66, 15, '#22272b', 650);
    for (let i = 0; i < 16; i += 1)
      if (i % 6 !== 5) pen.words(132, 82 + i * 12, i % 6 === 4 ? 140 : 246, '#7a8288', 4);
  },
  sheet: (pen) => {
    pen.fill('#ffffff').window('Lab results');
    for (let r = 0; r < 14; r += 1)
      for (let c = 0; c < 8; c += 1) {
        const [x, y] = [c * 64, 24 + r * 18];
        pen.fill(r === 0 ? '#dfeadf' : '#ffffff', x, y, 63, 17).fill('#d9dddf', x, y + 17, 64, 1);
        pen.fill(r === 0 ? '#3d6b4a' : '#6d757b', x + 30 - pen.rng() * 14, y + 7, 26, 4);
      }
  },
  plot: (pen) => {
    pen.fill('#f7f8f8').window('Measurements').fill('#ffffff', 40, 36, 440, 210);
    for (let i = 0; i < 6; i += 1) pen.fill('#e2e6e8', 40, 60 + i * 34, 440, 1);
    for (const [tint, phase] of [
      ['#2f6f9f', 0],
      ['#c4603a', 1.4],
    ] as const)
      pen.line(
        Array.from({ length: 45 }, (_, i) => [
          40 + i * 10,
          142 - Math.sin(i / 6 + phase) * (30 + i) + pen.rng() * 8,
        ]),
        tint,
        2.5,
      );
  },
  calendar: (pen) => {
    pen.fill('#ffffff').window('This week');
    const tints = ['#cfe0ee', '#f3dfb8', '#d5e6d0', '#ead3d3'];
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].forEach((day, c) => {
      const x = 32 + c * 96;
      pen.text(day, x + 6, 38, 12, '#4a5258', 600).fill('#dfe3e5', x - 1, 24, 1, 250);
      for (let k = 0; k < 3; k += 1) {
        const y = 46 + k * 76 + pen.rng() * 20;
        pen.fill(tints[Math.floor(pen.rng() * 4)], x + 3, y, 88, 30 + pen.rng() * 26);
        pen.words(x + 9, y + 9, 60, '#59636b', 4);
      }
    });
  },
  lock: (pen) => {
    const sky = pen.ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2c4a66');
    sky.addColorStop(1, '#8aa9b5');
    pen.ctx.fillStyle = sky;
    pen.ctx.fillRect(0, 0, W, H);
    pen
      .disc(256, 112, 30, '#e8edf0')
      .disc(256, 104, 11, '#7c8f9c')
      .fill('#ffffff', 186, 168, 140, 24)
      .text('Student login', 200, 185, 14, '#6b7780');
  },
  'slide-list': (pen) => {
    slide(pen, 'What makes a good question?');
    [
      'It can be answered with evidence',
      'It is small enough for one term',
      'Somebody besides you wants to know',
      'You do not know the answer yet',
    ].forEach((words, i) =>
      pen.disc(38, 108 + i * 42, 5, '#d9a441').text(words, 56, 115 + i * 42, 21, '#2b3238'),
    );
  },
  'slide-chart': (pen) => {
    slide(pen, 'Rainfall by month, millimetres');
    [92, 104, 118, 88, 96, 101, 128, 99, 84, 71, 90, 97].forEach((value, i) => {
      const h = value * 1.25;
      pen
        .fill(i === 6 ? '#d9a441' : '#4f7fa3', 40 + i * 37, 256 - h, 25, h)
        .text('JFMAMJJASOND'[i], 47 + i * 37, 275, 14, '#4a5258');
    });
  },
  'slide-map': (pen) => {
    slide(pen, 'How the parts fit together');
    for (const [x, y, words] of [
      [40, 100, 'Sensor'],
      [196, 100, 'Filter'],
      [352, 100, 'Record'],
      [196, 200, 'Compare'],
    ] as const)
      pen.fill('#dbe6ee', x, y, 116, 52).text(words, x + 22, y + 33, 19, '#24384d', 600);
    pen
      .line(
        [
          [156, 126],
          [196, 126],
        ],
        '#24384d',
        3,
      )
      .line(
        [
          [312, 126],
          [352, 126],
        ],
        '#24384d',
        3,
      )
      .line(
        [
          [410, 152],
          [410, 226],
          [312, 226],
        ],
        '#24384d',
        3,
      );
  },
  today: (pen) => {
    board(pen, 'Today in this building');
    [
      ['9:00', 'Writing workshop', 'Floor 1'],
      ['10:30', 'Study group: calculus', 'Floor 2'],
      ['12:00', 'Lunch talk: city trees', 'Lobby'],
      ['2:15', 'Open lab hours', 'Floor 1'],
      ['4:00', 'Film club', 'Floor 1'],
    ].forEach(([time, what, where], i) => {
      const y = 92 + i * 40;
      pen
        .fill(i % 2 ? '#14202c' : '#1b2a38', 20, y - 27, 480, 38)
        .text(time, 32, y, 21, '#f0c063', 600)
        .text(what, 112, y, 21, '#eef1f3')
        .right(where, 488, y, 18, '#9fb2c1');
    });
  },
  notice: (pen) => {
    board(pen, 'Lost something?');
    pen
      .text('Keys, bottles, and one left shoe are', 30, 92, 22, '#dfe6ec')
      .text('waiting at the front desk.', 30, 122, 22, '#dfe6ec')
      .text('Ask before Friday.', 30, 168, 22, '#f0c063', 600)
      .disc(420, 206, 44, '#24384d')
      .line(
        [
          [402, 206],
          [438, 206],
          [438, 218],
        ],
        '#f0c063',
        7,
      )
      .disc(400, 206, 13, '#f0c063')
      .disc(400, 206, 5, '#24384d');
  },
  tip: (pen) => {
    board(pen, 'Quiet hours');
    pen
      .text('Floors 2 and up are for silent work', 30, 92, 22, '#dfe6ec')
      .text('until 6 pm. Calls are welcome in the', 30, 122, 22, '#dfe6ec')
      .text('lobby.', 30, 152, 22, '#dfe6ec');
    for (let i = 0; i < 26; i += 1) {
      const h = 6 + Math.abs(Math.sin(i * 0.9)) * (i < 9 ? 46 : 12);
      pen.fill(i < 9 ? '#c4603a' : '#5f9fb0', 30 + i * 17, 236 - h / 2, 9, h);
    }
  },
  'menu-food': (pen) =>
    menu(pen, 'Kitchen', [
      ['Slice of pizza', '4.50'],
      ['Burger and fries', '8.25'],
      ['Pasta of the day', '7.50'],
      ['Garden salad', '6.00'],
      ['Tomato soup', '4.75'],
    ]),
  'menu-drinks': (pen) =>
    menu(pen, 'Drinks', [
      ['Filter coffee', '2.25'],
      ['Flat white', '3.75'],
      ['Black or green tea', '2.00'],
      ['Berry smoothie', '5.00'],
      ['Sparkling water', '1.75'],
    ]),
  'menu-sweets': (pen) =>
    menu(pen, 'Sweets', [
      ['Croissant', '3.00'],
      ['Carrot cake', '4.25'],
      ['Blueberry muffin', '3.25'],
      ['Apple pie', '4.50'],
      ['Fruit cup', '3.50'],
    ]),
  game: (pen) => {
    pen.fill('#0d1330');
    for (let i = 0; i < 60; i += 1) pen.fill('#c9d4ff', pen.rng() * W, pen.rng() * H, 3, 3);
    pen.text('GALACTIC HOOT', 116, 50, 34, '#ffd35c', 700);
    for (let i = 0; i < 15; i += 1)
      pen.fill(
        ['#6fd3a5', '#ff8a6b', '#8fb4ff'][Math.floor(i / 5)],
        120 + (i % 5) * 56,
        86 + Math.floor(i / 5) * 34,
        34,
        20,
      );
    pen.fill('#f4f6ff', 240, 246, 40, 16).fill('#f4f6ff', 256, 232, 8, 14);
  },
  // This one is stretched to twice its height, so everything is drawn half as tall as it looks.
  vending: (pen) => {
    pen.fill('#eef2f4');
    const packs = ['#b8402f', '#d9a441', '#2f6f9f', '#4f8a52', '#7b4f8c', '#e0762f', '#2b2f33'];
    for (let r = 0; r < 5; r += 1) {
      pen.fill('#8f989d', 0, 50 + r * 56, W, 5).fill('#ffffff', 0, 0 + r * 56, W, 4);
      for (let c = 0; c < 6; c += 1) {
        const tint = packs[Math.floor(pen.rng() * packs.length)];
        const [x, y] = [14 + c * 83, 12 + r * 56];
        if (r > 2)
          pen
            .fill(tint, x + 16, y + 5, 38, 33)
            .fill('#dfe4e6', x + 24, y, 22, 5)
            .fill('#ffffff', x + 16, y + 16, 38, 8);
        else
          pen
            .fill(tint, x + 4, y + 2, 62, 36)
            .fill('#ffffff', x + 12, y + 12, 46, 9)
            .fill('#00000030', x + 4, y + 34, 62, 4);
        pen.fill('#ffffff', x + 14, y + 40, 40, 5);
      }
    }
  },
  off: (pen) => {
    const dark = pen.ctx.createLinearGradient(0, 0, W, H);
    dark.addColorStop(0, '#191c20');
    dark.addColorStop(1, '#0b0d0f');
    pen.ctx.fillStyle = dark;
    pen.ctx.fillRect(0, 0, W, H);
  },
};
