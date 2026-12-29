import * as THREE from 'three';
import {
  CLOTH_COLORS,
  EYE_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  type Appearance,
} from '../../../shared/core/appearance';
import { clamp } from '../../../shared/core/math';
import { GeoBuilder } from '../render/geo';
import { BONE, JOINT } from './rig';

interface Shape {
  shoulder: number;
  chest: number;
  waist: number;
  hip: number;
  limb: number;
}

const SHAPES: Record<Appearance['body'], Shape> = {
  slim: { shoulder: 0.93, chest: 0.9, waist: 0.86, hip: 0.92, limb: 0.88 },
  average: { shoulder: 1, chest: 1, waist: 1, hip: 1, limb: 1 },
  athletic: { shoulder: 1.09, chest: 1.09, waist: 0.95, hip: 1, limb: 1.1 },
  curvy: { shoulder: 0.98, chest: 1.08, waist: 1, hip: 1.2, limb: 1.07 },
  broad: { shoulder: 1.12, chest: 1.19, waist: 1.24, hip: 1.16, limb: 1.16 },
};

const HEAD_Y = 1.552;
const HEAD = { x: 0.146, y: 0.164, z: 0.148 };

/** One smooth head: an ellipsoid that narrows toward the chin. */
function headShape(segments: number): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, segments, Math.round(segments * 0.8));
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    const [kx, kz] = taper(y);
    position.setXYZ(i, position.getX(i) * HEAD.x * kx, y * HEAD.y, position.getZ(i) * HEAD.z * kz);
  }
  geometry.computeVertexNormals();
  return geometry;
}
const taper = (y: number): [number, number] =>
  y < 0 ? [1 - 0.24 * y * y, 1 - 0.13 * y * y] : [1, 1];

/** Depth of the face surface, so eyes and mouths sit on the skin instead of inside it. */
function faceZ(x: number, dy: number): number {
  const y = clamp(dy / HEAD.y, -0.98, 0.98);
  const [kx, kz] = taper(y);
  const u = x / (HEAD.x * kx);
  return HEAD.z * kz * Math.sqrt(Math.max(0.02, 1 - y * y - u * u));
}

const shade = (hex: string, k: number): string => {
  const color = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  return `#${color.setHSL(hsl.h, hsl.s, clamp(hsl.l * k, 0, 1)).getHexString()}`;
};

/** Blends between two bones around a joint height, so elbows and knees bend instead of break. */
const joint =
  (upper: number, lower: number, y: number, spread: number) =>
  (_x: number, py: number): [number, number, number] => [
    upper,
    lower,
    clamp((y + spread - py) / (spread * 2), 0, 1),
  ];

const torso = (_x: number, y: number): [number, number, number] => {
  if (y < 1) return [BONE.hips, BONE.spine, clamp((y - 0.88) / 0.12, 0, 1)];
  return [BONE.spine, BONE.chest, clamp((y - 1) / 0.12, 0, 1)];
};

/**
 * Builds a full character as one skinned, vertex-coloured mesh. `detail` 1 is for close-ups,
 * 0 for anyone far enough away that eyelids do not matter.
 */
export function buildCharacter(look: Appearance, detail: 0 | 1 = 1): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const shape = SHAPES[look.body];
  const skin = SKIN_TONES[look.skin];
  const top = CLOTH_COLORS[look.topColor];
  const accent = CLOTH_COLORS[look.accentColor];
  const bottom = CLOTH_COLORS[look.bottomColor];
  const shoe = CLOTH_COLORS[look.shoeColor];
  const seg = detail ? 14 : 8;
  const limbSeg = detail ? 10 : 6;

  legs(g, look, shape, { skin, bottom, shoe }, limbSeg, detail);
  body(g, look, shape, { skin, top, accent, bottom }, seg, detail);
  arms(g, look, shape, { skin, top, accent }, limbSeg, detail);
  g.bind(BONE.head);
  head(g, look, skin, detail);
  hair(g, look, detail);
  wear(g, look, detail);
  back(g, look, accent, detail);
  return g.build();
}

function body(
  g: GeoBuilder,
  look: Appearance,
  s: Shape,
  c: { skin: string; top: string; accent: string; bottom: string },
  seg: number,
  detail: 0 | 1,
): void {
  const loose = ['hoodie', 'sweater', 'jacket', 'varsity'].includes(look.top) ? 1.07 : 1;
  const hem = look.bottom.includes('skirt')
    ? 0.892
    : look.top === 'tank' || look.top === 'tee'
      ? 0.84
      : 0.82;
  g.bind(torso);
  const rings = [
    [hem, 0.153 * s.hip * loose, 0.112 * s.hip * loose, 0],
    [0.9, 0.152 * s.hip * loose, 0.112 * s.hip * loose, 0],
    [0.98, 0.138 * s.waist * loose, 0.104 * s.waist * loose, 0.004],
    [1.08, 0.152 * s.chest * loose, 0.112 * s.chest * loose, 0.006],
    [1.18, 0.168 * s.chest * loose, 0.117 * s.chest * loose, 0.006],
    [1.25, 0.165 * s.shoulder * loose, 0.104 * s.chest * loose, 0],
    [1.295, 0.132 * s.shoulder * loose, 0.086 * loose, -0.006],
    [1.325, 0.09, 0.074, -0.006],
    [1.342, 0.062, 0.062, -0.004],
  ];
  g.loft(rings, c.top, { shade: 0.84 }, seg);
  const front = (y: number): number => {
    for (let i = 0; i < rings.length - 1; i += 1)
      if (y >= rings[i][0] && y <= rings[i + 1][0]) {
        const t = (y - rings[i][0]) / (rings[i + 1][0] - rings[i][0]);
        return (
          rings[i][2] +
          rings[i][3] +
          (rings[i + 1][2] + rings[i + 1][3] - rings[i][2] - rings[i][3]) * t
        );
      }
    return 0.1;
  };
  /** Ring of the torso surface at a height, optionally grown outward. */
  const ringAt = (y: number, grow: number): number[] => {
    const i = Math.max(0, rings.findIndex((ring) => ring[0] >= y) - 1);
    const [a, b] = [rings[i], rings[Math.min(i + 1, rings.length - 1)]];
    const t = clamp((y - a[0]) / Math.max(1e-6, b[0] - a[0]), 0, 1);
    return [
      y,
      (a[1] + (b[1] - a[1]) * t) * grow,
      (a[2] + (b[2] - a[2]) * t) * grow,
      a[3] + (b[3] - a[3]) * t,
    ];
  };
  const band = (from: number, to: number, grow: number, tint: string): void => {
    g.loft(
      [0, 1, 2, 3, 4].map((i) => ringAt(from + ((to - from) * i) / 4, grow)),
      tint,
      {},
      seg,
      false,
    );
  };
  /** Vertical strip down the front that follows the chest. */
  const strip = (half: number, tint: string): void => {
    g.bind(torso).loft(
      [0, 1, 2, 3, 4, 5, 6].map((i) => {
        const y = hem + 0.004 + i * ((1.31 - hem) / 6);
        return [y, half, front(y) + 0.004];
      }),
      tint,
      {},
      10,
      false,
    );
  };
  if (detail) {
    const dark = shade(c.top, 0.78);
    if (look.top === 'hoodie') {
      g.bind(BONE.chest)
        .torus(
          0.092,
          0.036,
          dark,
          { y: 1.318, z: -0.022, rx: Math.PI / 2 + 0.28, sy: 1.12 },
          undefined,
          16,
        )
        .sphere(0.098, c.top, { y: 1.29, z: -0.1, sy: 0.82, sz: 0.55 }, 12);
      for (const x of [-0.032, 0.032])
        g.cylinder(
          0.005,
          0.005,
          0.11,
          '#f4eee1',
          { x, y: 1.17, z: front(1.18) + 0.012, rx: -0.1 },
          5,
        );
      g.bind(BONE.spine).soft(0.19, 0.09, 0.03, dark, { y: 0.92, z: front(0.96) - 0.004 }, 0.012);
    } else if (look.top === 'button-up') {
      strip(0.015, shade(c.top, 0.88));
      for (let i = 0; i < 5; i += 1)
        g.sphere(0.0085, '#fbf3df', { y: 0.92 + i * 0.075, z: front(0.92 + i * 0.075) + 0.008 }, 6);
      for (const x of [-1, 1])
        g.bind(BONE.chest).soft(
          0.07,
          0.034,
          0.02,
          shade(c.top, 1.08),
          { x: x * 0.038, y: 1.3, z: 0.064, rz: x * 0.55, rx: -0.5 },
          0.006,
        );
    } else if (look.top === 'sweater') {
      g.bind(torso);
      band(1.1, 1.17, 1.025, c.accent);
      band(hem, hem + 0.032, 1.03, dark);
      g.bind(BONE.chest).torus(0.071, 0.017, dark, { y: 1.328, rx: Math.PI / 2 }, undefined, 14);
    } else if (look.top === 'jacket' || look.top === 'varsity') {
      const inner = look.top === 'varsity' ? '#f4eee1' : c.accent;
      strip(0.05, inner);
      band(hem, hem + 0.036, 1.03, look.top === 'varsity' ? c.accent : dark);
      g.bind(BONE.chest).torus(
        0.076,
        0.02,
        look.top === 'varsity' ? c.accent : dark,
        { y: 1.322, rx: Math.PI / 2 },
        undefined,
        14,
      );
      if (look.top === 'varsity') {
        g.box(0.018, 0.07, 0.01, c.accent, { x: 0.075, y: 1.155, z: 0.119 });
        g.torus(0.024, 0.008, c.accent, { x: 0.095, y: 1.19, z: 0.112 }, undefined, 10);
      }
    } else if (look.top === 'tee' || look.top === 'long-sleeve') {
      g.bind(BONE.chest)
        .torus(0.07, 0.01, dark, { y: 1.33, rx: Math.PI / 2 }, undefined, 14)
        .sphere(0.036, c.accent, { y: 1.165, z: front(1.165) + 0.001, sz: 0.2 }, 12);
    }
  }
  g.bind(torso).loft(
    [
      [0.8, 0.12 * s.hip, 0.092 * s.hip],
      [0.85, 0.138 * s.hip, 0.101 * s.hip],
      [0.9, 0.12 * s.hip, 0.09 * s.hip],
    ],
    c.bottom,
    {},
    seg,
  );
  g.bind((_x, y) => [BONE.neck, BONE.head, clamp((y - 1.36) / 0.06, 0, 1)]).loft(
    [
      [1.3, 0.056, 0.056],
      [1.36, 0.047, 0.049],
      [1.44, 0.049, 0.053, 0.006],
    ],
    c.skin,
    { shade: 0.86 },
    detail ? 12 : 7,
  );
}

function arms(
  g: GeoBuilder,
  look: Appearance,
  s: Shape,
  c: { skin: string; top: string; accent: string },
  seg: number,
  detail: 0 | 1,
): void {
  const long = !['tee', 'tank'].includes(look.top);
  const sleeve = look.top === 'varsity' ? c.accent : c.top;
  const thick = ['hoodie', 'sweater', 'jacket', 'varsity'].includes(look.top) ? 1.2 : 1.06;
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const arm = BONE[`arm${side}`];
    const fore = BONE[`fore${side}`];
    const x = sign * (0.165 * s.shoulder);
    const bend = joint(arm, fore, JOINT.foreL[1], 0.045);
    const l = s.limb;
    g.bind(bend).loft(
      [
        [0.785, 0.028 * l, 0.026 * l, 0, sign * 0.022],
        [0.9, 0.034 * l, 0.034 * l, 0, sign * 0.017],
        [1.02, 0.037 * l, 0.038 * l, 0, sign * 0.012],
        [1.12, 0.042 * l, 0.044 * l, 0, sign * 0.005],
        ...(look.top === 'tank' ? [[1.262, 0.046 * l, 0.05 * l]] : []),
      ],
      c.skin,
      { x, shade: 0.9 },
      seg,
    );
    if (look.top !== 'tank') {
      const end = long ? 0.81 : 1.1;
      const rings = [
        [1.302, 0.02 * l, 0.03 * l, 0, -sign * 0.034],
        [1.284, 0.041 * l * thick, 0.047 * l * thick, 0, -sign * 0.02],
        [1.245, 0.054 * l * thick, 0.054 * l * thick, 0, -sign * 0.004],
        [1.15, 0.05 * l * thick, 0.052 * l * thick, 0, sign * 0.004],
      ];
      if (long)
        rings.push(
          [1.02, 0.044 * l * thick, 0.046 * l * thick, 0, sign * 0.012],
          [0.9, 0.04 * l * thick, 0.04 * l * thick, 0, sign * 0.017],
        );
      rings.push([
        end,
        (long ? 0.034 : 0.055) * l * thick,
        (long ? 0.034 : 0.056) * l * thick,
        0,
        sign * (long ? 0.021 : 0.007),
      ]);
      g.loft(rings, sleeve, { x, shade: 0.88 }, seg);
      if (detail && long)
        g.loft(
          [
            [0.803, 0.0355 * l * thick, 0.0355 * l * thick, 0, sign * 0.0215],
            [0.835, 0.0375 * l * thick, 0.0375 * l * thick, 0, sign * 0.02],
          ],
          shade(look.top === 'varsity' ? c.top : sleeve, 0.78),
          { x },
          seg,
          false,
        );
    } else g.bind(arm).sphere(0.05 * l, c.skin, { x, y: 1.268 }, seg);
    const hand = BONE[`hand${side}`];
    const hx = x + sign * 0.024;
    g.bind(hand).sphere(
      0.037,
      c.skin,
      { x: hx, y: 0.752, sx: 0.66, sy: 1.2, sz: 0.95 },
      detail ? 10 : 6,
    );
    if (detail) {
      g.capsule(0.0115, 0.034, c.skin, { x: hx - sign * 0.004, y: 0.758, z: 0.034, rx: -0.55 }, 6);
      for (let f = 0; f < 4; f += 1)
        g.capsule(
          0.0102,
          0.036,
          c.skin,
          { x: hx, y: 0.702, z: 0.024 - f * 0.0165, rx: 0.1 - f * 0.05 },
          6,
        );
    }
  }
}

function legs(
  g: GeoBuilder,
  look: Appearance,
  s: Shape,
  c: { skin: string; bottom: string; shoe: string },
  seg: number,
  detail: 0 | 1,
): void {
  const { bottom } = look;
  const full = ['jeans', 'joggers', 'chinos'].includes(bottom);
  const l = s.limb;
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const x = sign * 0.076 * (0.6 + s.hip * 0.4);
    const bend = joint(BONE[`thigh${side}`], BONE[`shin${side}`], JOINT.shinL[1], 0.055);
    g.bind(bend);
    if (full) {
      const cuff = bottom === 'joggers' ? 0.8 : 1.06;
      const loose = bottom === 'joggers' ? 1.1 : 1;
      g.loft(
        [
          [0.105, 0.05 * l * cuff, 0.053 * l * cuff],
          [0.17, 0.052 * l * (bottom === 'joggers' ? 1.02 : 1.05), 0.055 * l],
          [0.32, 0.054 * l * loose, 0.06 * l * loose, -0.006],
          [0.47, 0.057 * l * loose, 0.061 * l * loose, 0.002],
          [0.64, 0.068 * l * loose, 0.075 * l * loose],
          [0.78, 0.07 * l, 0.086 * l],
          [0.86, 0.055 * l, 0.082 * l],
        ],
        c.bottom,
        { x, shade: 0.84 },
        seg,
      );
      if (detail && bottom === 'jeans')
        g.loft(
          [
            [0.1, 0.0545 * l, 0.0575 * l],
            [0.135, 0.056 * l, 0.059 * l],
          ],
          shade(c.bottom, 1.35),
          { x },
          seg,
          false,
        );
    } else {
      g.loft(
        [
          [0.09, 0.032 * l, 0.035 * l],
          [0.2, 0.039 * l, 0.044 * l, -0.006],
          [0.33, 0.046 * l, 0.053 * l, -0.012],
          [0.46, 0.045 * l, 0.049 * l, 0.004],
          [0.64, 0.06 * l, 0.066 * l],
          [bottom === 'shorts' ? 0.84 : 0.76, 0.068 * l, 0.076 * l],
        ],
        c.skin,
        { x, shade: 0.9 },
        seg,
      );
      if (bottom === 'shorts')
        g.loft(
          [
            [0.5, 0.083 * l, 0.09 * l],
            [0.68, 0.08 * l, 0.09 * l],
            [0.8, 0.07 * l, 0.088 * l],
            [0.86, 0.055 * l, 0.082 * l],
          ],
          c.bottom,
          { x, shade: 0.82 },
          seg,
        );
    }
    foot(g, look, c, side, x, detail);
  }
  if (bottom === 'skirt' || bottom === 'long-skirt') {
    const low = bottom === 'skirt' ? 0.52 : 0.2;
    const flare = bottom === 'skirt' ? 0.25 : 0.235;
    const waist = 0.139 * s.hip;
    // The hem follows the average of both legs, so strides swing the cloth instead of tearing it.
    g.bind((x, y) => {
      if (y > 0.85) return [BONE.hips, BONE.hips, 0];
      const right = clamp(0.5 - x / 0.26, 0, 1);
      return y > 0.44 ? [BONE.thighL, BONE.thighR, right] : [BONE.shinL, BONE.shinR, right];
    }).loft(
      [
        [low, flare * s.hip, flare * 0.84 * s.hip],
        [low + 0.02, flare * s.hip, flare * 0.84 * s.hip],
        ...(bottom === 'long-skirt'
          ? [
              [0.4, 0.222 * s.hip, 0.186 * s.hip],
              [0.52, 0.212 * s.hip, 0.176 * s.hip],
            ]
          : []),
        [0.68, 0.196 * s.hip, 0.158 * s.hip],
        [0.82, waist * 1.16, waist * 0.92],
        [0.87, waist * 1.04, waist * 0.8],
        [0.91, waist * 0.9, waist * 0.68],
      ],
      c.bottom,
      { shade: 0.74 },
      detail ? 18 : 10,
      false,
    );
  }
}

function foot(
  g: GeoBuilder,
  look: Appearance,
  c: { skin: string; shoe: string },
  side: 'L' | 'R',
  x: number,
  detail: 0 | 1,
): void {
  g.bind(BONE[`foot${side}`]);
  const sole = look.shoes === 'boots' ? '#3b2a20' : '#f4f0e4';
  if (look.shoes === 'sandals') {
    g.soft(0.09, 0.022, 0.235, '#8a5f41', { x, z: 0.045 }, 0.01);
    g.soft(0.078, 0.045, 0.2, c.skin, { x, y: 0.02, z: 0.045 }, 0.02);
    g.sphere(0.042, c.skin, { x, y: 0.065, z: -0.02 }, 8);
    for (const z of [0.03, 0.095]) g.soft(0.092, 0.05, 0.028, c.shoe, { x, y: 0.022, z }, 0.01);
    return;
  }
  g.soft(0.102, 0.03, 0.262, sole, { x, z: 0.042 }, 0.014);
  g.soft(0.096, 0.062, 0.24, c.shoe, { x, y: 0.024, z: 0.042 }, 0.03);
  g.sphere(0.047, c.shoe, { x, y: 0.072, z: 0.0, sz: 1.4, sy: 0.9 }, detail ? 10 : 6);
  if (look.shoes !== 'sneakers')
    g.loft(
      [
        [0.07, 0.049, 0.056],
        [0.19, 0.055, 0.061],
      ],
      c.shoe,
      { x, z: -0.006 },
      detail ? 12 : 7,
    );
  if (detail && look.shoes !== 'boots')
    for (let i = 0; i < 3; i += 1)
      g.soft(
        0.05,
        0.008,
        0.012,
        '#f4f0e4',
        { x, y: 0.092 - i * 0.004, z: 0.032 + i * 0.024, rx: 0.4 },
        0.003,
      );
  if (detail && look.shoes === 'boots')
    g.torus(0.053, 0.009, '#f0e6d0', { x, y: 0.19, z: -0.006, rx: Math.PI / 2 }, undefined, 12);
}

function head(g: GeoBuilder, look: Appearance, skin: string, detail: 0 | 1): void {
  const seg = detail ? 20 : 9;
  g.add(headShape(seg), skin, { y: HEAD_Y, shade: 0.93 });
  if (!detail) {
    for (const x of [-0.05, 0.05])
      g.sphere(0.017, '#2a2222', { x, y: HEAD_Y, z: 0.137, sz: 0.5 }, 5);
    return;
  }
  const inner = shade(skin, 0.86);
  for (const side of [-1, 1]) {
    g.sphere(0.032, skin, { x: side * 0.146, y: HEAD_Y - 0.012, z: -0.008, sx: 0.46, sy: 1.2 }, 10);
    g.sphere(0.017, inner, { x: side * 0.156, y: HEAD_Y - 0.012, z: 0.002, sx: 0.46, sy: 1.1 }, 8);
  }
  const eye = { round: [1, 1.2], almond: [1.14, 0.88], wide: [1.14, 1.24], sleepy: [1.08, 0.86] }[
    look.eyes
  ];
  const hairTone = HAIR_COLORS[look.hairColor];
  for (const side of [-1, 1]) {
    const x = side * 0.056;
    const z = faceZ(x, 0);
    const tilt = look.eyes === 'almond' ? side * 0.16 : 0;
    const turn = side * 0.3;
    g.sphere(
      0.0255,
      '#fdfaf3',
      { x, y: HEAD_Y, z: z - 0.005, sx: eye[0], sy: eye[1], sz: 0.5, rz: tilt, ry: turn },
      14,
    );
    g.sphere(
      0.0192,
      EYE_COLORS[look.eyeColor],
      {
        x: x - side * 0.001,
        y: HEAD_Y,
        z: z + 0.0035,
        sy: Math.min(1.16, eye[1]),
        sz: 0.36,
        ry: turn,
      },
      14,
    );
    g.sphere(
      0.0118,
      '#17120f',
      {
        x: x - side * 0.001,
        y: HEAD_Y,
        z: z + 0.0078,
        sy: Math.min(1.16, eye[1]),
        sz: 0.3,
        ry: turn,
      },
      12,
    );
    g.sphere(0.0054, '#ffffff', { x: x + 0.0065, y: HEAD_Y + 0.0085, z: z + 0.0112, sz: 0.4 }, 7);
    const lid = look.eyes === 'sleepy' ? 0.62 : 0.3;
    g.sphere(
      0.0282,
      shade(skin, 0.95),
      {
        x,
        y: HEAD_Y + 0.0255 - lid * 0.014,
        z: z - 0.006,
        sx: eye[0] * 1.03,
        sy: lid,
        sz: 0.62,
        ry: turn,
        rz: tilt,
      },
      12,
    );
    const [size, bend, lift] = {
      soft: [0.0062, 0.08, 0],
      straight: [0.0068, 0, 0],
      bold: [0.0098, -0.06, 0],
      arched: [0.0062, 0.26, 0.005],
    }[look.brows];
    const by = 0.05 + lift;
    g.capsule(
      size,
      0.034,
      shade(hairTone, 0.8),
      {
        x,
        y: HEAD_Y + by,
        z: faceZ(x, by) + 0.002,
        rz: Math.PI / 2 - side * bend,
        ry: side * 0.34,
      },
      8,
    );
  }
  const [nr, ny, nz] = {
    button: [0.0165, 1, 1],
    straight: [0.0142, 1.5, 1.15],
    broad: [0.0205, 0.95, 1.05],
  }[look.nose];
  g.sphere(
    nr,
    shade(skin, 0.97),
    { y: HEAD_Y - 0.034, z: faceZ(0, -0.034) + 0.003, sy: ny, sz: nz },
    12,
  );
  const lip = shade(skin, 0.6);
  const my = -0.078;
  const mz = faceZ(0, my);
  if (look.mouth === 'grin') {
    g.sphere(0.034, '#6b2823', { y: HEAD_Y + my, z: mz - 0.008, sy: 0.48, sz: 0.36 }, 14);
    g.soft(0.05, 0.01, 0.006, '#fdfaf3', { y: HEAD_Y + my + 0.002, z: mz + 0.0015 }, 0.003);
  } else {
    // A few beads along the curve follow the face better than one rigid arc.
    const curve = { smile: 7.5, neutral: 0, smirk: 5 }[look.mouth];
    let previous: [number, number, number] | null = null;
    for (let i = 0; i <= 6; i += 1) {
      const x = (i / 6 - 0.5) * 0.062 + (look.mouth === 'smirk' ? 0.006 : 0);
      const y = my - 0.006 + curve * x * x * (look.mouth === 'smirk' && x < 0 ? 0.2 : 1);
      const point: [number, number, number] = [x, y, faceZ(x, y) + 0.0012];
      if (previous)
        g.capsule(
          0.0042,
          0.0095,
          lip,
          {
            x: (previous[0] + point[0]) / 2,
            y: HEAD_Y + (previous[1] + point[1]) / 2,
            z: (previous[2] + point[2]) / 2,
            rz: Math.PI / 2 + Math.atan2(point[1] - previous[1], point[0] - previous[0]),
          },
          6,
        );
      previous = point;
    }
  }
  const beard = shade(hairTone, 0.92);
  if (look.detail === 'freckles')
    for (const side of [-1, 1])
      for (const [x, y] of [
        [0.05, -0.038],
        [0.068, -0.03],
        [0.06, -0.05],
        [0.08, -0.043],
        [0.041, -0.05],
      ])
        g.sphere(0.0036, shade(skin, 0.68), { x: side * x, y: HEAD_Y + y, z: faceZ(x, y) }, 5);
  if (look.detail === 'blush')
    for (const side of [-1, 1])
      g.sphere(
        0.023,
        new THREE.Color(skin).lerp(new THREE.Color('#e2705f'), 0.5),
        {
          x: side * 0.08,
          y: HEAD_Y - 0.042,
          z: faceZ(0.08, -0.042) - 0.003,
          sy: 0.68,
          sz: 0.26,
          ry: side * 0.62,
        },
        12,
      );
  if (look.detail === 'beard' || look.detail === 'stubble') {
    const full = look.detail === 'beard';
    const tint = full
      ? new THREE.Color(beard)
      : new THREE.Color(skin).lerp(new THREE.Color(beard), 0.26);
    const thick = full ? 0.012 : 0.0025;
    // Jaw line: overlapping beads from ear to ear under the mouth.
    for (let i = 0; i < 15; i += 1) {
      const a = (i / 14 - 0.5) * 2.7;
      const reach = Math.abs(a) / 1.35;
      const y = -0.122 + reach * reach * 0.088;
      const [kx, kz] = taper(y / HEAD.y);
      const ring = Math.sqrt(1 - (y / HEAD.y) ** 2);
      g.sphere(
        0.031,
        tint,
        {
          x: Math.sin(a) * HEAD.x * kx * ring * 0.93,
          y: HEAD_Y + y,
          z: Math.cos(a) * HEAD.z * kz * ring * 0.9 + thick - 0.004,
          sy: 1.12,
        },
        9,
      );
    }
    g.sphere(0.05, tint, { y: HEAD_Y - 0.131, z: 0.055 + thick, sx: 1.3, sy: 0.72, sz: 1.05 }, 12);
  }
  if (look.detail === 'moustache' || look.detail === 'beard')
    for (const side of [-1, 1])
      g.capsule(
        0.0092,
        0.026,
        beard,
        {
          x: side * 0.018,
          y: HEAD_Y - 0.057,
          z: faceZ(0.018, -0.057) + 0.004,
          rz: Math.PI / 2 + side * 0.28,
        },
        7,
      );
}

function hair(g: GeoBuilder, look: Appearance, detail: 0 | 1): void {
  if (look.hair === 'none' || look.head === 'hijab') return;
  const tone = HAIR_COLORS[look.hairColor];
  const light = shade(tone, 1.18);
  const seg = detail ? 16 : 8;
  const covered = ['cap', 'beanie', 'bucket-hat', 'grad-cap'].includes(look.head);
  const cap = (grow: number, z = -0.014, y = 0.022): void => {
    // Slightly flattened under hats so hair never pokes through the brim.
    const k = covered ? Math.min(grow, 1.035) : grow;
    g.dome(
      0.155 * k,
      tone,
      { y: HEAD_Y + y, z, sy: covered ? 0.98 : 1.04 * k, rx: -0.3, shade: 0.88 },
      seg,
    );
    g.sphere(
      0.151 * k,
      tone,
      { y: HEAD_Y + 0.004, z: z - 0.026, sy: 0.92, sz: 0.88, shade: 0.8 },
      seg,
    );
  };
  const fringe = (): void => {
    if (covered || !detail) return;
    for (let i = 0; i < 6; i += 1) {
      const t = i / 5 - 0.5;
      g.sphere(
        0.036,
        i % 2 ? light : tone,
        {
          x: t * 0.19,
          y: HEAD_Y + 0.108 - Math.abs(t) * 0.05,
          z: 0.106 - Math.abs(t) * 0.05,
          sx: 0.9,
          sy: 0.9,
          sz: 0.62,
          rz: t * 0.9,
        },
        9,
      );
    }
  };
  const blobs = (count: number, radius: number, size: number, low: number): void => {
    const n = detail ? count : Math.ceil(count / 2.5);
    for (let i = 0; i < n; i += 1) {
      const k = (i + 0.5) / n;
      const y = 1 - k * (1 - low);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * 2.39996;
      const z = Math.cos(a) * r;
      if (z > 0.55 && y < 0.55) continue;
      if (covered && y > 0.25) continue;
      g.sphere(
        size * (detail ? 1 : 1.5),
        i % 3 ? tone : light,
        {
          x: Math.sin(a) * r * radius,
          y: HEAD_Y + 0.02 + y * radius,
          z: z * radius - 0.012,
        },
        detail ? 8 : 6,
      );
    }
  };
  switch (look.hair) {
    case 'buzz':
      cap(1.012, -0.01, 0.016);
      break;
    case 'short':
      cap(1.06);
      fringe();
      break;
    case 'swept':
      cap(1.07);
      if (!covered)
        for (let i = 0; i < (detail ? 6 : 3); i += 1)
          g.sphere(
            0.05,
            i % 2 ? light : tone,
            {
              x: -0.07 + i * 0.031,
              y: HEAD_Y + 0.15 - i * 0.007,
              z: 0.078 - i * 0.008,
              sx: 1.35,
              sy: 0.62,
              sz: 1.05,
              rz: -0.3,
            },
            10,
          );
      break;
    case 'curly':
      cap(1.03);
      blobs(48, 0.154, 0.038, -0.32);
      break;
    case 'afro':
      if (covered) blobs(40, 0.165, 0.055, -0.4);
      else
        g.sphere(
          0.212,
          tone,
          { y: HEAD_Y + 0.088, z: -0.078, sy: 0.92, sz: 0.93, shade: 0.8 },
          detail ? 22 : 10,
        );
      if (detail && !covered)
        for (let i = 0; i < 70; i += 1) {
          const y = 1 - ((i + 0.5) / 70) * 1.5;
          const r = Math.sqrt(1 - y * y);
          const a = i * 2.39996;
          if (Math.cos(a) * r > 0.62 && y < 0.6) continue;
          g.sphere(
            0.042,
            i % 3 ? tone : light,
            {
              x: Math.sin(a) * r * 0.194,
              y: HEAD_Y + 0.088 + y * 0.178,
              z: -0.078 + Math.cos(a) * r * 0.18,
            },
            7,
          );
        }
      break;
    case 'bob':
      cap(1.08);
      fringe();
      g.loft(
        [
          [HEAD_Y - 0.13, 0.149, 0.112, -0.034],
          [HEAD_Y - 0.05, 0.16, 0.128, -0.034],
          [HEAD_Y + 0.05, 0.151, 0.125, -0.03],
        ],
        tone,
        { shade: 0.8 },
        seg,
      );
      break;
    case 'long':
      cap(1.08);
      fringe();
      g.loft(
        [
          [HEAD_Y + 0.05, 0.151, 0.12, -0.032],
          [HEAD_Y - 0.06, 0.16, 0.112, -0.046],
          [HEAD_Y - 0.12, 0.155, 0.09, -0.062],
        ],
        tone,
        {},
        seg,
      );
      g.bind((_x, y) => [BONE.head, BONE.chest, clamp((1.42 - y) / 0.12, 0, 1)]).loft(
        [
          [HEAD_Y - 0.11, 0.153, 0.082, -0.062],
          [HEAD_Y - 0.25, 0.15, 0.056, -0.096],
          [HEAD_Y - 0.37, 0.115, 0.038, -0.112],
        ],
        tone,
        { shade: 0.78 },
        seg,
      );
      g.bind(BONE.head);
      break;
    case 'ponytail':
      cap(1.055);
      g.sphere(0.03, '#e7b93f', { y: HEAD_Y + 0.075, z: -0.158 }, 8);
      g.loft(
        [
          [HEAD_Y + 0.1, 0.026, 0.026, -0.17],
          [HEAD_Y + 0.04, 0.05, 0.047, -0.205],
          [HEAD_Y - 0.07, 0.049, 0.043, -0.205],
          [HEAD_Y - 0.19, 0.016, 0.016, -0.18],
        ],
        tone,
        { shade: 0.85 },
        detail ? 10 : 6,
      );
      break;
    case 'bun':
      cap(1.055);
      if (!covered)
        g.sphere(0.068, tone, { y: HEAD_Y + 0.175, z: -0.055, sy: 0.88 }, 12).torus(
          0.044,
          0.012,
          light,
          { y: HEAD_Y + 0.137, z: -0.045, rx: Math.PI / 2 + 0.25 },
          undefined,
          12,
        );
      else g.sphere(0.055, tone, { y: HEAD_Y - 0.04, z: -0.15 }, 10);
      break;
    case 'braids':
      cap(1.045);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i += 1) {
          const y = HEAD_Y - 0.05 - i * 0.046;
          g.bind(i < 3 ? BONE.head : BONE.chest).sphere(
            0.027 - i * 0.0014,
            i % 2 ? light : tone,
            { x: side * (0.125 + (i > 2 ? 0.006 : 0)), y, z: -0.03 + i * 0.008, sy: 1.15 },
            8,
          );
        }
        g.sphere(0.018, '#e7b93f', { x: side * 0.131, y: HEAD_Y - 0.375, z: 0.026 }, 8);
      }
      g.bind(BONE.head);
      break;
    case 'locs':
      cap(1.045);
      for (let i = 0; i < (detail ? 17 : 8); i += 1) {
        const a = Math.PI * (0.42 + (i / (detail ? 16 : 7)) * 1.16);
        const length = 0.15 + ((i * 7) % 4) * 0.016;
        g.capsule(
          0.0145,
          length,
          i % 3 ? tone : light,
          {
            x: Math.sin(a) * 0.137,
            y: HEAD_Y - 0.035,
            z: Math.cos(a) * 0.125 - 0.018,
            rx: Math.cos(a) * -0.12,
            rz: Math.sin(a) * 0.12,
          },
          detail ? 7 : 5,
        );
      }
      break;
  }
}

function wear(g: GeoBuilder, look: Appearance, detail: 0 | 1): void {
  const accent = CLOTH_COLORS[look.accentColor];
  const dark = shade(accent, 0.75);
  const seg = detail ? 18 : 9;
  switch (look.head) {
    case 'cap':
      g.dome(0.168, accent, { y: HEAD_Y + 0.036, z: -0.008, sy: 0.95 }, seg)
        .soft(0.19, 0.014, 0.125, dark, { y: HEAD_Y + 0.036, z: 0.18, rx: 0.13 }, 0.006)
        .sphere(0.013, dark, { y: HEAD_Y + 0.187, z: -0.008 }, 6)
        .sphere(0.028, '#f4eee1', { y: HEAD_Y + 0.095, z: 0.134, sz: 0.3 }, 10);
      break;
    case 'beanie':
      g.dome(0.172, accent, { y: HEAD_Y + 0.045, z: -0.012, sy: 1.12 }, seg)
        .torus(0.159, 0.023, dark, { y: HEAD_Y + 0.05, z: -0.012, rx: Math.PI / 2 }, undefined, seg)
        .sphere(0.036, '#f4eee1', { y: HEAD_Y + 0.237, z: -0.012 }, 9);
      break;
    case 'headband':
      g.torus(
        0.156,
        0.014,
        accent,
        { y: HEAD_Y + 0.078, z: -0.01, rx: Math.PI / 2 - 0.2, sz: 1.5 },
        undefined,
        seg,
      );
      break;
    case 'hijab':
      g.sphere(0.17, accent, { y: HEAD_Y + 0.014, z: -0.034, sy: 1.04, sz: 0.93 }, seg)
        .torus(
          0.12,
          0.032,
          accent,
          { y: HEAD_Y - 0.004, z: 0.074, sy: 1.19, rx: -0.08 },
          undefined,
          seg + 4,
        )
        .torus(
          0.113,
          0.012,
          dark,
          { y: HEAD_Y - 0.004, z: 0.094, sy: 1.18, rx: -0.08 },
          undefined,
          seg + 4,
        );
      g.bind((_x, y) => [BONE.head, BONE.chest, clamp((1.44 - y) / 0.1, 0, 1)]).loft(
        [
          [1.25, 0.172, 0.142, 0.012],
          [1.31, 0.145, 0.13, 0.006],
          [1.38, 0.108, 0.108],
          [1.47, 0.123, 0.121, -0.008],
        ],
        accent,
        { shade: 0.85 },
        seg,
      );
      g.bind(BONE.head);
      break;
    case 'headphones':
      g.torus(0.176, 0.014, '#2a2d38', { y: HEAD_Y + 0.02, z: -0.008 }, Math.PI, seg);
      for (const side of [-1, 1])
        g.cylinder(
          0.044,
          0.044,
          0.038,
          accent,
          {
            x: side * 0.152 - (side < 0 ? 0.038 : 0),
            y: HEAD_Y - 0.004,
            z: -0.004,
            rz: -Math.PI / 2,
          },
          seg,
        ).torus(
          0.036,
          0.013,
          '#2a2d38',
          { x: side * 0.157, y: HEAD_Y - 0.004, z: -0.004, ry: Math.PI / 2 },
          undefined,
          12,
        );
      break;
    case 'bucket-hat':
      g.cylinder(0.138, 0.168, 0.115, accent, { y: HEAD_Y + 0.062, z: -0.01 }, seg).cylinder(
        0.168,
        0.232,
        0.062,
        dark,
        { y: HEAD_Y + 0.012, z: -0.01 },
        seg,
      );
      break;
    case 'owl-ears':
      g.torus(0.168, 0.011, '#7b4f2c', { y: HEAD_Y + 0.018, z: -0.012 }, Math.PI, seg);
      for (const side of [-1, 1])
        for (let i = 0; i < 4; i += 1)
          g.sphere(
            0.036,
            ['#a9713f', '#d5a46a', '#7b4f2c', '#f0dcb4'][i],
            {
              x: side * (0.088 + i * 0.012),
              y: HEAD_Y + 0.165 + i * 0.022,
              z: -0.012 + (i % 2) * 0.012,
              sx: 0.52,
              sy: 1.6 - i * 0.2,
              sz: 0.4,
              rz: -side * (0.42 - i * 0.1),
            },
            8,
          );
      break;
    case 'grad-cap':
      g.cylinder(0.156, 0.165, 0.085, '#2a2d38', { y: HEAD_Y + 0.062, z: -0.012 }, seg)
        .soft(
          0.33,
          0.014,
          0.33,
          '#2a2d38',
          { y: HEAD_Y + 0.146, z: -0.012, ry: Math.PI / 4 },
          0.005,
        )
        .sphere(0.013, '#e7b93f', { y: HEAD_Y + 0.166, z: -0.012 }, 7)
        .cylinder(
          0.004,
          0.004,
          0.16,
          '#e7b93f',
          { x: 0.08, y: HEAD_Y + 0.158, z: -0.012, rz: Math.PI / 2 },
          5,
        )
        .cylinder(0.006, 0.013, 0.09, '#e7b93f', { x: 0.166, y: HEAD_Y + 0.07, z: -0.012 }, 7);
      break;
    default:
  }
  if (look.eyewear !== 'none') {
    const round = look.eyewear === 'round-glasses';
    const sun = look.eyewear === 'sunglasses';
    const frame = sun ? '#1f2126' : round ? '#c79a3d' : '#2c2a2e';
    for (const side of [-1, 1]) {
      const at = { x: side * 0.056, y: HEAD_Y, z: 0.153 };
      if (sun) g.soft(0.074, 0.052, 0.012, '#23262e', { ...at, y: HEAD_Y - 0.026 }, 0.005);
      else if (detail)
        g.torus(
          round ? 0.036 : 0.037,
          0.0042,
          frame,
          { ...at, sy: round ? 1 : 0.8 },
          undefined,
          round ? 18 : 4 * 4,
        );
      if (detail)
        g.box(0.006, 0.007, 0.135, frame, {
          x: side * 0.122,
          y: HEAD_Y + 0.006,
          z: 0.085,
          ry: side * 0.36,
        });
    }
    g.box(0.04, 0.006, 0.006, frame, { y: HEAD_Y + 0.008, z: 0.156 });
  }
}

function back(g: GeoBuilder, look: Appearance, accent: string, detail: 0 | 1): void {
  const dark = shade(accent, 0.72);
  g.bind(BONE.chest);
  if (look.back === 'backpack') {
    g.soft(0.25, 0.34, 0.13, accent, { y: 0.95, z: -0.19 }, 0.045);
    if (detail) {
      g.soft(0.2, 0.15, 0.06, dark, { y: 0.965, z: -0.262 }, 0.025);
      g.torus(0.032, 0.008, dark, { y: 1.29, z: -0.18 }, Math.PI, 10);
      for (const x of [-0.092, 0.092])
        g.torus(
          0.112,
          0.0165,
          dark,
          { x, y: 1.165, z: -0.006, ry: Math.PI / 2, sy: 1.4, sx: 1.12 },
          undefined,
          18,
        );
    }
  } else if (look.back === 'satchel') {
    const strap = new THREE.TorusGeometry(1, 0.055, 6, detail ? 26 : 12)
      .scale(0.272, 0.142, 0.24)
      .rotateX(Math.PI / 2)
      .rotateZ(0.93);
    g.add(strap, dark, { x: -0.035, y: 1.095 });
    g.bind(BONE.hips)
      .soft(0.075, 0.19, 0.25, accent, { x: -0.215, y: 0.74, z: -0.01 }, 0.025)
      .soft(0.082, 0.09, 0.255, dark, { x: -0.215, y: 0.845, z: -0.01 }, 0.02);
  } else if (look.back === 'scarf') {
    g.torus(
      0.091,
      0.037,
      '#e7b93f',
      { y: 1.335, z: 0.004, rx: Math.PI / 2 - 0.1, sy: 1.08 },
      undefined,
      detail ? 18 : 9,
    )
      .soft(0.066, 0.25, 0.03, '#e7b93f', { x: 0.052, y: 1.075, z: 0.142, rz: 0.07 }, 0.012)
      .soft(0.068, 0.035, 0.032, '#c8553d', { x: 0.045, y: 1.1, z: 0.142, rz: 0.07 }, 0.01);
  } else if (look.back === 'owl-wings') {
    for (const side of [-1, 1])
      for (let i = 0; i < (detail ? 9 : 5); i += 1) {
        const t = i / (detail ? 8 : 4);
        g.sphere(
          0.15,
          ['#a9713f', '#8a5a32', '#c48d55'][i % 3],
          {
            x: side * (0.1 + t * 0.29),
            y: 1.17 + Math.sin(t * 2.6) * 0.12 - t * 0.09,
            z: -0.17 - t * 0.055,
            sx: 0.36,
            sy: 1.3 - t * 0.35,
            sz: 0.12,
            rz: side * (0.12 + t * 0.62),
          },
          9,
        );
      }
  }
}
