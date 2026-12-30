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
import { dressUp, hatLine, type Figure } from './accessories';
import type { PartData, PeopleLibrary } from './library';
import { BONE, BONES } from './rig';
import { findJoints, mixShapes, morphBody, settlePoint, standStraight } from './shape';

/** Metres per source unit. */
const UNIT = 0.1;
/** Vertex colours are stored at half strength so that tints can brighten a photograph. */
export const TINT_SCALE = 2;
export const LODS = 3;

export interface PersonModel {
  /** Same vertices, three index lists: close up, across a lawn, and far away. */
  lods: THREE.BufferGeometry[];
  joints: Float32Array;
  /** Distance from the ankle joint down to the ground when standing. */
  ankle: number;
  /** From the toe joint forward to the tip, and from the ankle back to the heel. */
  height: number;
}

type Rgb = [number, number, number];
const linear = (hex: string): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const scaleRgb = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const smooth = (from: number, to: number, x: number): number => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Average linear brightness of the greyscale cloth and hair tiles, whose sRGB mean is about 0.8. */
const CLOTH_LIGHT = 0.8 ** 2.2;
const HAIR_LIGHT = 0.62 ** 2.2;

/** How a vertex is lit: roughness, hair growing on skin, skin or not, freckles. */
type Surface = [number, number, number, number];
interface Paint {
  tint: Rgb;
  surface: Surface;
}
type Painter = (vertex: number, x: number, y: number, z: number, u: number) => Paint;

/** Growing arrays for one person. Everything ends up in a single draw call. */
class Assembly {
  private size = 0;
  position = new Float32Array(3 * 24000);
  normal = new Int8Array(4 * 24000);
  color = new Uint16Array(4 * 24000);
  uv = new Uint16Array(2 * 24000);
  bones = new Uint8Array(4 * 24000);
  weights = new Uint8Array(4 * 24000);
  surface = new Uint8Array(4 * 24000);
  readonly index: number[][] = [[], [], []];

  reserve(count: number): number {
    const start = this.size;
    this.size += count;
    while (this.size * 3 > this.position.length) this.grow();
    return start;
  }

  private grow(): void {
    const bigger = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(old: T): T => {
      const next = new (old.constructor as new (n: number) => T)(old.length * 2);
      next.set(old);
      return next;
    };
    this.position = bigger(this.position);
    this.normal = bigger(this.normal);
    this.color = bigger(this.color);
    this.uv = bigger(this.uv);
    this.bones = bigger(this.bones);
    this.weights = bigger(this.weights);
    this.surface = bigger(this.surface);
  }

  paint(at: number, { tint, surface }: Paint): void {
    for (let c = 0; c < 3; c += 1)
      this.color[at * 4 + c] = Math.round(clamp(tint[c] / TINT_SCALE, 0, 1) * 65535);
    this.color[at * 4 + 3] = 65535;
    for (let c = 0; c < 4; c += 1) this.surface[at * 4 + c] = Math.round(surface[c] * 255);
  }

  finish(): THREE.BufferGeometry[] {
    const n = this.size;
    const attributes = {
      position: new THREE.BufferAttribute(this.position.slice(0, n * 3), 3),
      normal: new THREE.BufferAttribute(this.normal.slice(0, n * 4), 4, true),
      color: new THREE.BufferAttribute(this.color.slice(0, n * 4), 4, true),
      uv: new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2, true),
      skinIndex: new THREE.BufferAttribute(this.bones.slice(0, n * 4), 4),
      skinWeight: new THREE.BufferAttribute(this.weights.slice(0, n * 4), 4, true),
      surface: new THREE.BufferAttribute(this.surface.slice(0, n * 4), 4, true),
    };
    return this.index.map((list) => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(attributes))
        geometry.setAttribute(name, attribute);
      geometry.setIndex(new THREE.BufferAttribute(Uint16Array.from(list), 1));
      return geometry;
    });
  }
}

/** Area-weighted normals over shared source vertices, so picture seams never show as creases. */
function vertexNormals(
  points: Float32Array,
  lists: readonly (readonly [Uint16Array, Uint16Array])[],
): Float32Array {
  const out = new Float32Array(points.length);
  for (const [index, vert] of lists)
    for (let i = 0; i < index.length; i += 3) {
      const a = vert[index[i]] * 3;
      const b = vert[index[i + 1]] * 3;
      const c = vert[index[i + 2]] * 3;
      const ux = points[b] - points[a];
      const uy = points[b + 1] - points[a + 1];
      const uz = points[b + 2] - points[a + 2];
      const vx = points[c] - points[a];
      const vy = points[c + 1] - points[a + 1];
      const vz = points[c + 2] - points[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const v of [a, b, c]) {
        out[v] += nx;
        out[v + 1] += ny;
        out[v + 2] += nz;
      }
    }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l;
    out[i + 1] /= l;
    out[i + 2] /= l;
  }
  return out;
}

interface Landmarks {
  upperLip: Float32Array;
  lowerLip: Float32Array;
  lips: Float32Array;
  cheeks: number[];
  nostrils: number[];
  noseTip: number[];
}
const landmarks = new WeakMap<PeopleLibrary, Landmarks>();

/** Finds the lips, cheeks and nose from the shapes that change them. */
function faceMarks(library: PeopleLibrary): Landmarks {
  const known = landmarks.get(library);
  if (known) return known;
  const moved = (name: string, share: number): number[] => {
    const shape = library.shapes.get(name);
    if (!shape) return [];
    const size = Array.from(shape.at, (_, i) =>
      Math.hypot(shape.by[i * 3], shape.by[i * 3 + 1], shape.by[i * 3 + 2]),
    );
    const most = size.reduce((a, b) => Math.max(a, b), 0);
    return Array.from(shape.at)
      .filter((_, i) => size[i] > most * share)
      .map((at) => at / 3);
  };
  const lips = new Float32Array(library.rest.length / 3);
  for (const name of ['mouth-upperlip-volume-incr', 'mouth-lowerlip-volume-incr'])
    for (const v of moved(name, 0.35)) lips[v] = 1;
  const found: Landmarks = {
    upperLip: Float32Array.from(moved('mouth-upperlip-volume-incr', 0.5)),
    lowerLip: Float32Array.from(moved('mouth-lowerlip-volume-incr', 0.5)),
    lips,
    cheeks: moved('cheek-volume-incr', 0.75),
    nostrils: moved('nose-flaring-incr', 0.6),
    noseTip: moved('nose-point-up', 0.7),
  };
  landmarks.set(library, found);
  return found;
}

const HAIR_PART: Partial<Record<Appearance['hair'], string>> = {
  short: 'hair-short',
  swept: 'hair-swept',
  curly: 'hair-afro',
  waves: 'hair-waves',
  afro: 'hair-afro',
  bob: 'hair-bob',
  long: 'hair-long',
  ponytail: 'hair-ponytail',
  bun: 'hair-bun',
  braids: 'hair-braids',
  crop: 'hair-crop',
  fringe: 'hair-fringe',
  straight: 'hair-straight',
  plait: 'hair-plait',
  fade: 'hair-crop',
};

interface Garment {
  part: string;
  tile?: string;
  color: Rgb;
  /** Extra room between cloth and body, in metres. */
  puff?: number;
  rough?: number;
  sleeve?: Rgb;
  /** Straightens a cut edge at this height above the source origin, in source units. */
  hem?: number;
}

function outfit(look: Appearance): { top: Garment[]; bottom: Garment[]; shoes: Garment[] } {
  const cloth = (i: number): Rgb => scaleRgb(linear(CLOTH_COLORS[i]), 1 / CLOTH_LIGHT);
  const top = cloth(look.topColor);
  const accent = cloth(look.accentColor);
  const bottom = cloth(look.bottomColor);
  const shoe = cloth(look.shoeColor);
  const tops: Record<Appearance['top'], Garment[]> = {
    tee: [{ part: 'tee', color: top, puff: 0.006 }],
    tank: [{ part: 'tank', tile: 'tee', color: top, puff: 0.006 }],
    'long-sleeve': [{ part: 'sleeves', color: top, puff: 0.006 }],
    'button-up': [{ part: 'shirt', color: top, puff: 0.006 }],
    hoodie: [{ part: 'sleeves', tile: 'knit', color: top, puff: 0.014 }],
    sweater: [{ part: 'sleeves', tile: 'knit', color: top, puff: 0.009 }],
    varsity: [
      { part: 'sleeves', tile: 'knit', color: top, puff: 0.012, sleeve: accent, rough: 0.7 },
    ],
    jacket: [
      { part: 'jacket', color: top, rough: 0.8 },
      { part: 'lining', color: accent },
    ],
  };
  const bottoms: Record<Appearance['bottom'], Garment[]> = {
    jeans: [{ part: 'jeans', color: bottom }],
    chinos: [{ part: 'trousers', color: bottom }],
    joggers: [{ part: 'trousers', color: bottom, puff: 0.006 }],
    shorts: [{ part: 'shorts', color: bottom, puff: 0.008, hem: -3.1 }],
    skirt: [{ part: 'skirt', color: bottom, puff: 0.004 }],
    'long-skirt': [{ part: 'long-skirt', color: bottom, puff: 0.004 }],
    'cargo-pants': [{ part: 'trousers', color: bottom, puff: 0.01 }],
    // A dress is a skirt cut from the same cloth as the top.
    dress: [{ part: 'skirt', color: top, puff: 0.004 }],
    'long-dress': [{ part: 'long-skirt', color: top, puff: 0.004 }],
  };
  return {
    top: tops[look.top],
    bottom: bottoms[look.bottom],
    shoes:
      look.shoes === 'sandals'
        ? []
        : [
            {
              part: look.shoes === 'boots' ? 'boots' : 'sneakers',
              color: shoe,
              rough: look.shoes === 'boots' ? 0.55 : 0.75,
            },
          ],
  };
}

function part(library: PeopleLibrary, name: string): PartData {
  const found = library.parts.get(name);
  if (!found) throw new Error(`People file has no part called ${name}.`);
  return found;
}

const rims = new WeakMap<object, Set<number>>();
/** Points on the open edge of a mesh: the ends of any side that only one triangle has. */
function rimOf(data: { lods: ArrayLike<number>[]; vert: ArrayLike<number> }): Set<number> {
  const known = rims.get(data);
  if (known) return known;
  const uses = new Map<number, number>();
  const [list] = data.lods;
  const key = (a: number, b: number): number => Math.min(a, b) * 65536 + Math.max(a, b);
  for (let i = 0; i < list.length; i += 3) {
    const [a, b, c] = [data.vert[list[i]], data.vert[list[i + 1]], data.vert[list[i + 2]]];
    for (const side of [key(a, b), key(b, c), key(c, a)]) uses.set(side, (uses.get(side) ?? 0) + 1);
  }
  const rim = new Set<number>();
  for (const [side, count] of uses)
    if (count === 1) rim.add(Math.floor(side / 65536)).add(side % 65536);
  rims.set(data, rim);
  return rim;
}

/** Fits a garment or hair to a morphed body, in source units. */
function fit(data: PartData, body: Float32Array): Float32Array {
  const refs = data.refs!;
  const mix = data.mix!;
  const off = data.off!;
  const out = new Float32Array(refs.length);
  const scale = [0, 1, 2].map((axis) => {
    const rule = data.scale?.[axis];
    if (!rule) return 1 / 5000;
    return Math.abs(body[rule[0] * 3 + axis] - body[rule[1] * 3 + axis]) / rule[2] / 5000;
  });
  for (let i = 0; i < refs.length; i += 3)
    for (let axis = 0; axis < 3; axis += 1)
      out[i + axis] =
        (body[refs[i] * 3 + axis] * mix[i] +
          body[refs[i + 1] * 3 + axis] * mix[i + 1] +
          body[refs[i + 2] * 3 + axis] * mix[i + 2]) /
          4096 +
        off[i + axis] * scale[axis];
  return out;
}

/** Blends the bones of the three body vertices each cloth vertex hangs from. */
function borrowBones(
  library: PeopleLibrary,
  data: PartData,
): { bones: Uint8Array; weights: Uint8Array } {
  const refs = data.refs!;
  const mix = data.mix!;
  const count = refs.length / 3;
  const bones = new Uint8Array(count * 4);
  const weights = new Uint8Array(count * 4);
  const sum = new Float32Array(BONES.length);
  for (let i = 0; i < count; i += 1) {
    sum.fill(0);
    for (let r = 0; r < 3; r += 1) {
      const share = Math.max(0.02, mix[i * 3 + r]);
      const from = refs[i * 3 + r] * 4;
      for (let k = 0; k < 4; k += 1)
        sum[library.boneIndex[from + k]] += share * library.boneWeight[from + k];
    }
    let total = 0;
    const best: number[] = [];
    for (let k = 0; k < 4; k += 1) {
      let top = 0;
      for (let b = 1; b < sum.length; b += 1) if (sum[b] > sum[top]) top = b;
      best.push(top, sum[top]);
      total += sum[top];
      sum[top] = 0;
    }
    let left = 255;
    for (let k = 3; k >= 1; k -= 1) {
      const w = Math.round((best[k * 2 + 1] / total) * 255);
      bones[i * 4 + k] = best[k * 2];
      weights[i * 4 + k] = w;
      left -= w;
    }
    bones[i * 4] = best[0];
    weights[i * 4] = left;
  }
  return { bones, weights };
}
const borrowed = new WeakMap<PartData, { bones: Uint8Array; weights: Uint8Array }>();

function settle(
  points: Float32Array,
  bones: Uint8Array,
  weights: Uint8Array,
  stance: Float32Array,
  joints: Float32Array,
): Float32Array {
  const out = new Float32Array(points.length);
  const p = new Float32Array(3);
  for (let i = 0; i < points.length; i += 3) {
    p[0] = points[i];
    p[1] = points[i + 1];
    p[2] = points[i + 2];
    settlePoint(stance, joints, bones, weights, (i / 3) * 4, p, out, i);
  }
  return out;
}

const SKIN_ROUGH = 0.52;
const SLEEVES_FROM = 0.72;
const HEM_STEPS = 24;

/** Which photographed skin starts closest to a person. */
function skinPhoto(look: Appearance): string {
  const side =
    look.frame === 'masculine' ? 'm' : look.frame === 'feminine' ? 'f' : look.face % 2 ? 'm' : 'f';
  if (look.age === 'older') return look.skin >= 6 ? 'older-m' : 'older-f';
  return `${look.skin <= 3 ? 'light' : look.skin <= 5 ? 'medium' : 'dark'}-${side}`;
}

const EYE_TILE = ['brown', 'brown', 'green', 'blue', 'grey', 'brown'] as const;
const EYE_LIGHT: readonly number[] = [0.9, 1.15, 0.9, 0.9, 0.85, 0.75];

/** Builds one person: morphs the body, fits clothes and hair, and packs it all for one draw. */
export function buildPerson(library: PeopleLibrary, look: Appearance): PersonModel {
  const body = morphBody(library, mixShapes(look));
  const rawJoints = findJoints(library, body);
  const { stance, joints: placed } = standStraight(rawJoints);
  const bodyAt = settle(body, library.boneIndex, library.boneWeight, stance, rawJoints);
  const size = UNIT * look.height;
  const marks = faceMarks(library);

  const headPart = part(library, 'head');
  const bodyPart = part(library, 'body');
  const mouthPart = part(library, 'mouth');
  const bodyNormal = vertexNormals(bodyAt, [
    [headPart.lods[0], headPart.vert],
    [bodyPart.lods[0], bodyPart.vert],
  ]);

  const wear = outfit(look);
  const garments = [...wear.bottom, ...wear.top, ...wear.shoes];
  const hidden = new Uint8Array(body.length / 3);
  for (const { part: name } of garments) {
    const { hides } = part(library, name);
    if (hides) for (const v of hides) hidden[v] = 1;
  }

  // Everything below works in metres, feet on the ground at y = 0.
  const settled = new Map<string, Float32Array>();
  for (const { part: name } of [
    ...garments,
    { part: HAIR_PART[look.hair] ?? '' },
    ...FACE_PARTS(look),
  ]) {
    if (!name) continue;
    const data = part(library, name);
    let held = borrowed.get(data);
    if (!held) borrowed.set(data, (held = borrowBones(library, data)));
    settled.set(name, settle(fit(data, body), held.bones, held.weights, stance, rawJoints));
  }
  let floor = Infinity;
  for (const { part: name } of wear.shoes) {
    const points = settled.get(name)!;
    for (let i = 1; i < points.length; i += 3) floor = Math.min(floor, points[i]);
  }
  if (!wear.shoes.length) {
    for (let k = 0; k < bodyPart.vert.length; k += 1)
      floor = Math.min(floor, bodyAt[bodyPart.vert[k] * 3 + 1]);
    floor -= 0.12;
  }
  const lift = (points: Float32Array): void => {
    for (let i = 0; i < points.length; i += 3) {
      points[i] *= size;
      points[i + 1] = (points[i + 1] - floor) * size;
      points[i + 2] *= size;
    }
  };
  lift(bodyAt);
  for (const points of settled.values()) lift(points);
  const joints = new Float32Array(placed);
  lift(joints);

  const out = new Assembly();
  const put = (
    data: PartData,
    tile: string,
    points: Float32Array,
    normals: Float32Array,
    bones: Uint8Array,
    weights: Uint8Array,
    painter: Painter,
    drop?: Uint8Array,
  ): void => {
    const place = library.tiles[tile];
    if (!place) throw new Error(`People file has no tile called ${tile}.`);
    const { vert, uv } = data;
    const start = out.reserve(vert.length);
    for (let i = 0; i < vert.length; i += 1) {
      const v = vert[i];
      const to = start + i;
      const x = points[v * 3];
      const y = points[v * 3 + 1];
      const z = points[v * 3 + 2];
      out.position[to * 3] = x;
      out.position[to * 3 + 1] = y;
      out.position[to * 3 + 2] = z;
      for (let axis = 0; axis < 3; axis += 1)
        out.normal[to * 4 + axis] = Math.round(normals[v * 3 + axis] * 127);
      for (let k = 0; k < 4; k += 1) {
        out.bones[to * 4 + k] = bones[v * 4 + k];
        out.weights[to * 4 + k] = weights[v * 4 + k];
      }
      out.uv[to * 2] = Math.round((place[0] + (uv[i * 2] / 65535) * place[2]) * 65535);
      out.uv[to * 2 + 1] = Math.round((place[1] + (uv[i * 2 + 1] / 65535) * place[3]) * 65535);
      out.paint(to, painter(v, x, y, z, uv[i * 2] / 65535));
    }
    for (let level = 0; level < LODS; level += 1) {
      const from = data.lods[level];
      const list = out.index[level];
      for (let i = 0; i < from.length; i += 3) {
        const [a, b, c] = [from[i], from[i + 1], from[i + 2]];
        if (drop && drop[vert[a]] && drop[vert[b]] && drop[vert[c]]) continue;
        list.push(start + a, start + b, start + c);
      }
    }
  };

  // --- Skin ---
  const photo = skinPhoto(look);
  const mean = library.skins[photo];
  // Swatches are drawn for a screen; skin under a sun needs a narrower range to look right.
  const deepness = look.skin / (SKIN_TONES.length - 1);
  const tone = scaleRgb(linear(SKIN_TONES[look.skin]), 0.52 + deepness * deepness * 1.5);
  // Brightness follows the swatch fully; hue only partly, or the photograph turns to chalk.
  const light = (c: Rgb): number => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
  const ratio = light(tone) / light(mean);
  const skinTint = [0, 1, 2].map((c) => ratio * (tone[c] / mean[c] / ratio) ** 0.35) as Rgb;
  const hairColor = linear(HAIR_COLORS[look.hairColor]);
  const eyeY = joints[BONE.eyeL * 3 + 1];
  const eyeZ = joints[BONE.eyeL * 3 + 2];
  const headZ = joints[BONE.head * 3 + 2];
  const average = (list: ArrayLike<number>, axis: number): number => {
    let sum = 0;
    for (let i = 0; i < list.length; i += 1) sum += bodyAt[list[i] * 3 + axis];
    return sum / list.length;
  };
  const lipTop = average(marks.upperLip, 1);
  const lipZ = average(marks.upperLip, 2);
  const lipLow = average(marks.lowerLip, 1);
  const noseY = average(marks.nostrils, 1);
  const cheekY = average(marks.cheeks, 1);
  let cheekX = 0;
  for (const v of marks.cheeks) cheekX += Math.abs(bodyAt[v * 3]) / marks.cheeks.length;
  const k = size / UNIT;
  /** 1 where head hair grows. */
  const scalp = (x: number, y: number, z: number): number => {
    const back = smooth(eyeZ - 0.02 * k, eyeZ - 0.13 * k, z);
    const side = smooth(0.045 * k, 0.07 * k, Math.abs(x));
    const line = 0.072 - side * 0.03 * (1 - back) - back * 0.12;
    return smooth(-0.007 * k, 0.007 * k, y - eyeY - line * k);
  };
  const hairy = look.hair !== 'none';
  /** 1 on top of the head, down to nothing beside the ears: how far a fade has grown out. */
  const grown = (y: number): number =>
    look.hair === 'fade' ? smooth(0.012 * k, 0.085 * k, y - eyeY) : 1;
  const beard = (v: number, x: number, y: number, z: number): number => {
    if (look.detail !== 'beard' && look.detail !== 'stubble' && look.detail !== 'moustache')
      return 0;
    if (marks.lips[v]) return 0;
    const front = smooth(lipZ - 0.075 * k, lipZ - 0.055 * k, z);
    const lip =
      smooth(noseY - 0.002 * k, noseY - 0.007 * k, y) *
      smooth(lipTop - 0.012 * k, lipTop - 0.004 * k, y) *
      smooth(0.034 * k, 0.026 * k, Math.abs(x)) *
      front;
    if (look.detail === 'moustache') return lip;
    const edge = lipTop + 0.004 * k + (Math.abs(x) - 0.03 * k) * 0.75;
    const jaw =
      smooth(edge + 0.006 * k, edge - 0.006 * k, y) *
      smooth(headZ - 0.005 * k, headZ + 0.015 * k, z) *
      smooth(lipLow - 0.075 * k, lipLow - 0.055 * k, y);
    return Math.max(lip, jaw);
  };
  const growth = scaleRgb(hairColor, 0.55 / mean[0] ** 0.5);
  const paintSkin: Painter = (v, x, y, z) => {
    const onHead = y > joints[BONE.neck * 3 + 1];
    const crown =
      onHead && hairy ? scalp(x, y, z) * grown(y) * (look.hair === 'buzz' ? 0.86 : 0.92) : 0;
    const whiskers = onHead ? beard(v, x, y, z) * (look.detail === 'stubble' ? 0.42 : 0.9) : 0;
    const fuzz = Math.max(crown, whiskers);
    let tint = fuzz > 0 ? mixRgb(skinTint, growth, fuzz) : skinTint;
    let freckles = 0;
    if (onHead && (look.detail === 'blush' || look.detail === 'freckles')) {
      const near = Math.hypot(Math.abs(x) - cheekX, y - cheekY) / (0.034 * k);
      const glow = clamp(1 - near, 0, 1) * smooth(headZ, headZ + 0.04 * k, z);
      if (look.detail === 'blush')
        tint = [
          tint[0] * (1 + glow * 0.12),
          tint[1] * (1 - glow * 0.3),
          tint[2] * (1 - glow * 0.22),
        ];
      else freckles = clamp(1.5 - near * 0.8, 0, 1) * smooth(headZ + 0.02 * k, headZ + 0.05 * k, z);
    }
    return {
      tint,
      surface: [marks.lips[v] ? 0.36 : SKIN_ROUGH + fuzz * 0.3, fuzz, 1, freckles],
    };
  };
  // A real beard and moustache stand off the skin a little.
  if (look.detail === 'beard' || look.detail === 'moustache')
    for (let i = 0; i < headPart.vert.length; i += 1) {
      const v = headPart.vert[i];
      if (hidden[v] === 2) continue;
      const grow = beard(v, bodyAt[v * 3], bodyAt[v * 3 + 1], bodyAt[v * 3 + 2]) * 0.0045 * k;
      hidden[v] = 2;
      for (let axis = 0; axis < 3; axis += 1)
        bodyAt[v * 3 + axis] += bodyNormal[v * 3 + axis] * grow;
    }
  // Whatever is worn below tucks in under whatever is worn above.
  const hem = new Float32Array(HEM_STEPS).fill(Infinity);
  const waistZ = joints[BONE.spine * 3 + 2];
  const hemAt = (x: number, z: number): number => {
    const turn = Math.atan2(x, z - waistZ) / (Math.PI * 2) + 0.5;
    return Math.min(HEM_STEPS - 1, Math.floor(turn * HEM_STEPS));
  };
  for (const { part: name } of wear.top) {
    const points = settled.get(name)!;
    for (let i = 0; i < points.length; i += 3) {
      if (Math.hypot(points[i], points[i + 2] - waistZ) > 0.26 * k) continue;
      const at = hemAt(points[i], points[i + 2]);
      hem[at] = Math.min(hem[at], points[i + 1]);
    }
  }
  /** 0 below the edge of the top all the way round, 1 a hand's width above it. */
  const tucked = (x: number, y: number, z: number): number => {
    const at = hemAt(x, z);
    const edge = Math.max(
      hem[at],
      hem[(at + 1) % HEM_STEPS],
      hem[(at + HEM_STEPS - 1) % HEM_STEPS],
    );
    return edge === Infinity
      ? 0
      : smooth(edge, edge + 0.05 * k, y) * smooth(edge + 0.3 * k, edge + 0.2 * k, y);
  };
  const collar = joints[BONE.neck * 3 + 1];
  const underCloth = new Uint8Array(hidden.length);
  for (let v = 0; v < hidden.length; v += 1) {
    if (hidden[v] !== 1) continue;
    underCloth[v] = 1;
    const y = bodyAt[v * 3 + 1];
    const below = 0.012 * smooth(collar, collar - 0.06 * k, y);
    const inset = (below + 0.03 * tucked(bodyAt[v * 3], y, bodyAt[v * 3 + 2])) * k;
    for (let axis = 0; axis < 3; axis += 1)
      bodyAt[v * 3 + axis] -= bodyNormal[v * 3 + axis] * inset;
  }
  const { boneIndex, boneWeight } = library;
  put(
    headPart,
    `skin-head:${photo}`,
    bodyAt,
    bodyNormal,
    boneIndex,
    boneWeight,
    paintSkin,
    underCloth,
  );
  put(
    bodyPart,
    `skin-body:${photo}`,
    bodyAt,
    bodyNormal,
    boneIndex,
    boneWeight,
    paintSkin,
    underCloth,
  );
  put(mouthPart, 'skin-mouth', bodyAt, bodyNormal, boneIndex, boneWeight, () => ({
    tint: [0.5, 0.28, 0.26],
    surface: [0.4, 0, 0, 0],
  }));

  // --- Clothes ---
  const cloth: { points: Float32Array; data: PartData }[] = [];
  for (const garment of garments) {
    const data = part(library, garment.part);
    const points = settled.get(garment.part)!;
    const { bones, weights } = borrowed.get(data)!;
    if (garment.hem !== undefined) {
      // The lowest row of a shortened garment is moved onto one level line.
      const level = (garment.hem - floor) * size;
      for (let i = 1; i < points.length; i += 3) if (points[i] < level) points[i] = level;
    }
    const lists = [[data.lods[0], data.vert]] as const;
    const normals = vertexNormals(points, lists);
    if (garment.puff)
      for (let i = 0; i < points.length; i += 1) points[i] += normals[i] * garment.puff * k;
    if (wear.bottom.includes(garment))
      for (let i = 0; i < points.length; i += 3) {
        const under = tucked(points[i], points[i + 1], points[i + 2]);
        if (under === 0) continue;
        const from = Math.hypot(points[i], points[i + 2] - waistZ) || 1;
        const to = 1 - (under * 0.032 * k) / from;
        points[i] *= to;
        points[i + 2] = waistZ + (points[i + 2] - waistZ) * to;
      }
    cloth.push({ points, data });
    const { color: base, sleeve, rough = 0.9 } = garment;
    const isShoe = wear.shoes.includes(garment);
    const sole: Rgb = scaleRgb(
      look.shoes === 'boots' ? [0.05, 0.045, 0.04] : [0.82, 0.82, 0.8],
      1 / CLOTH_LIGHT,
    );
    const sock: Rgb = [1.2, 1.2, 1.2];
    const ankleY = joints[BONE.footL * 3 + 1];
    put(
      data,
      garment.tile ?? part(library, garment.part).tile,
      points,
      normals,
      bones,
      weights,
      (v, _x, y, _z, u) => {
        if (isShoe) {
          if (y < (look.shoes === 'boots' ? 0.022 : 0.026) * k)
            return { tint: sole, surface: [0.85, 0, 0, 0] };
          const isSock = v >= shoeVertices(data);
          if (isSock && look.shoes === 'sneakers') return { tint: sock, surface: [0.95, 0, 0, 0] };
          if (isSock && y > ankleY + 0.09 * k)
            return { tint: scaleRgb(base, 0.9), surface: [rough, 0, 0, 0] };
          return { tint: base, surface: [rough, 0, 0, 0] };
        }
        // On the pattern, both sleeves are cut from the right-hand side of the cloth.
        if (sleeve && u > SLEEVES_FROM) return { tint: sleeve, surface: [0.55, 0, 0, 0] };
        return { tint: base, surface: [rough, 0, 0, 0] };
      },
    );
  }

  // --- Face ---
  const greyBrow = scaleRgb(mixRgb(hairColor, [0.02, 0.015, 0.012], 0.45), 1.6);
  for (const { part: name } of FACE_PARTS(look)) {
    const data = part(library, name);
    const points = settled.get(name)!;
    const { bones, weights } = borrowed.get(data)!;
    const normals = vertexNormals(points, [[data.lods[0], data.vert]]);
    let tile = data.tile;
    let paint: Paint = { tint: [1, 1, 1], surface: [0.4, 0, 0, 0] };
    if (name === 'eyes') {
      tile = `eyes-${EYE_TILE[look.eyeColor]}`;
      const light = EYE_LIGHT[look.eyeColor];
      paint = { tint: [light * 0.74, light * 0.72, light * 0.72], surface: [0.08, 0, 0, 0] };
      void EYE_COLORS;
    } else if (name === 'lashes') paint = { tint: [0.5, 0.4, 0.35], surface: [0.9, 0, 0, 0] };
    else if (name.startsWith('brow')) paint = { tint: greyBrow, surface: [0.85, 0, 0, 0] };
    else paint = { tint: [0.85, 0.83, 0.78], surface: [0.25, 0, 0, 0] };
    put(data, tile, points, normals, bones, weights, () => paint);
  }

  // --- Hair ---
  const figure: Figure = {
    look,
    joints,
    scale: k,
    eyeY,
    eyeZ,
    head: collect(bodyAt, headPart.vert),
    chest: torsoCloud(cloth.slice(wear.bottom.length, wear.bottom.length + wear.top.length)),
    hips: torsoCloud(cloth.slice(0, wear.bottom.length)),
    skin: bodyAt,
    hairColor,
    scalp,
  };
  const hairName = HAIR_PART[look.hair];
  const underHat = hatLine(figure);
  if (hairName && look.head !== 'hijab') {
    const data = part(library, hairName);
    const points = settled.get(hairName)!;
    const held = borrowed.get(data)!;
    const bones = held.bones.slice();
    const weights = held.weights.slice();
    const neckY = joints[BONE.head * 3 + 1];
    const chestY = joints[BONE.armL * 3 + 1];
    // Coils stand away from the head in clumps, further for an afro than for short curls.
    const lift = look.hair === 'afro' ? 0.038 : look.hair === 'curly' ? 0.012 : 0;
    if (lift > 0)
      for (let i = 0; i < points.length; i += 3) {
        const dx = points[i];
        const dy = points[i + 1] - (eyeY + 0.03 * k);
        const dz = points[i + 2] - headZ;
        const from = Math.hypot(dx, dy, dz) || 1;
        const [a, b, c] = [dx / k, dy / k, dz / k].map(
          (v) => v * (look.hair === 'afro' ? 75 : 130),
        );
        const clump =
          Math.sin(a + 1.3 * Math.sin(b)) * Math.sin(b + 1.1) * Math.sin(c + Math.sin(a));
        // Nothing grows down over the forehead.
        const up = smooth(-0.02 * k, 0.05 * k, dy) * 0.6 + smooth(0.05 * k, -0.02 * k, dz) * 0.4;
        const by = 1 + ((lift * up + clump * 0.006) * k) / from;
        points[i] *= by;
        points[i + 1] += dy * (by - 1);
        points[i + 2] += dz * (by - 1);
      }
    for (let v = 0; v < points.length / 3; v += 1) {
      underHat(points, v * 3);
      // Hair on the head moves with the head; long hair settles onto the shoulders.
      const low = smooth(neckY - 0.01 * k, chestY - 0.04 * k, points[v * 3 + 1]);
      bones.set([BONE.head, BONE.chest, 0, 0], v * 4);
      const chest = Math.round(low * 0.75 * 255);
      weights.set([255 - chest, chest, 0, 0], v * 4);
    }
    const normals = vertexNormals(points, [[data.lods[0], data.vert]]);
    const tint = scaleRgb(hairColor, 1 / HAIR_LIGHT);
    const rough = look.hair === 'afro' || look.hair === 'curly' ? 0.85 : 0.55;
    const coils = lift > 0 ? 0.9 : 0;
    const centre = [0, eyeY + 0.03 * k, headZ];
    const rim = lift > 0 ? rimOf(data) : null;
    // The sides of a fade are shaved close, so only the top keeps its length.
    const shaved = look.hair === 'fade' ? new Uint8Array(points.length / 3) : undefined;
    shaved?.forEach((_, v) => {
      const front = smooth(headZ + 0.03 * k, headZ + 0.08 * k, points[v * 3 + 2]);
      shaved[v] = points[v * 3 + 1] < eyeY + (0.085 - front * 0.03) * k ? 1 : 0;
    });
    const paint: Painter = (v, x, y, z) => {
      // Roots and inner layers sit in shadow.
      const deep = Math.hypot(x - centre[0], y - centre[1], z - centre[2]) / (0.12 * k);
      return {
        tint: scaleRgb(tint, clamp(0.35 + deep * 0.6, 0.45, 1)),
        surface: [rough, coils, 0.5, rim?.has(v) ? 1 : 0],
      };
    };
    put(data, data.tile, points, normals, bones, weights, paint, shaved);
  }

  // --- Everything modelled by the game: hats, glasses, bags, hoods, locs, sandals ---
  for (let level = 0; level < LODS; level += 1) {
    const g = new GeoBuilder();
    const tiles = dressUp(g, figure, level);
    if (g.empty) continue;
    appendBuilt(out, library, g.build(), tiles, level);
  }

  return {
    lods: out.finish(),
    joints,
    ankle: joints[BONE.footL * 3 + 1],
    height: eyeY + 0.11 * k,
  };
}

const FACE_PARTS = (look: Appearance): { part: string }[] => [
  { part: 'eyes' },
  { part: 'lashes' },
  { part: `brow-${look.brows}` },
  { part: 'teeth' },
];

const shoeEnds = new WeakMap<PartData, number>();
/** Socks come after the shoes themselves in both shoe models. */
function shoeVertices(data: PartData): number {
  let end = shoeEnds.get(data);
  if (end === undefined) {
    end = data.refs!.length / 3;
    shoeEnds.set(data, end);
  }
  return end;
}

const collect = (points: Float32Array, vert: Uint16Array): THREE.Vector3[] =>
  [...new Set(vert)].map((v) => new THREE.Vector3().fromArray(points, v * 3));

/** Points of the clothed upper body without the arms: what straps and bags rest on. */
function torsoCloud(cloth: readonly { points: Float32Array; data: PartData }[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const { points, data } of cloth) {
    const { bones, weights } = borrowed.get(data)!;
    for (let v = 0; v < points.length / 3; v += 1) {
      let arm = 0;
      for (let j = 0; j < 4; j += 1)
        if (/^(arm|fore|hand)/.test(BONES[bones[v * 4 + j]])) arm += weights[v * 4 + j];
      if (arm < 110) out.push(new THREE.Vector3().fromArray(points, v * 3));
    }
  }
  return out;
}

/** Copies game-made geometry in, pointing its picture coordinates at a cloth or plain tile. */
function appendBuilt(
  out: Assembly,
  library: PeopleLibrary,
  built: THREE.BufferGeometry,
  runs: readonly { until: number; tile: string; rough: number }[],
  level: number,
): void {
  const { position, normal, color, uv, skinIndex, skinWeight } = built.attributes as Record<
    string,
    THREE.BufferAttribute
  >;
  const start = out.reserve(position.count);
  let run = 0;
  for (let i = 0; i < position.count; i += 1) {
    while (run < runs.length - 1 && i >= runs[run].until) run += 1;
    const { tile, rough } = runs[run];
    const place = library.tiles[tile];
    const to = start + i;
    out.position.set([position.getX(i), position.getY(i), position.getZ(i)], to * 3);
    out.normal.set(
      [normal.getX(i) * 127, normal.getY(i) * 127, normal.getZ(i) * 127].map(Math.round),
      to * 4,
    );
    const wrap = (t: number): number => 0.04 + 0.92 * Math.abs((((t % 2) + 2) % 2) - 1);
    out.uv[to * 2] = Math.round((place[0] + wrap(uv?.getX(i) ?? 0) * place[2]) * 65535);
    out.uv[to * 2 + 1] = Math.round((place[1] + wrap(uv?.getY(i) ?? 0) * place[3]) * 65535);
    const share = Math.round(skinWeight.getX(i) * 255);
    out.bones.set([skinIndex.getX(i), skinIndex.getY(i), 0, 0], to * 4);
    out.weights.set([share, 255 - share, 0, 0], to * 4);
    out.paint(to, {
      tint: [color.getX(i), color.getY(i), color.getZ(i)],
      surface: [rough, 0, 0, 0],
    });
  }
  const index = built.index!;
  for (let i = 0; i < index.count; i += 1) out.index[level].push(start + index.getX(i));
  built.dispose();
}
