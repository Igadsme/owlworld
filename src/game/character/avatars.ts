import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import {
  CLOTH_COLORS,
  EYE_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  type Appearance,
  type Keep,
} from '../../../shared/core/appearance';
import { clamp } from '../../../shared/core/math';
import { likeness, type PersonId } from '../../../shared/core/people';
import { loadPicture } from '../render/pictures';
import { COVERS } from './accessories';
import { avatarMaterial, type AvatarPaint } from './avatarMaterial';
import { BONE, BONES } from './rig';
import { standStraight, type Stance } from './shape';

/** Metres for one step of a stored position: see STEP in scripts/assets/avatars.ts. */
const STEP = 1 / 16384;
const LEVELS = 3;
const ROOT = '/assets/avatars';

type Rgb = [number, number, number];
export type Layer = 'head' | 'body';

/** What scripts/assets/avatars.ts notes down about one person. */
interface Card {
  id: PersonId;
  joints: number[];
  head: { skin: Rgb; hair: Rgb };
  body: { skin: Rgb; top: Rgb; bottom: Rgb; shoes: Rgb };
  neck: Rgb;
}
interface Maps {
  color: THREE.Texture;
  mask: THREE.Texture;
  normal: THREE.Texture | null;
}
/** One half of a person: the head with its hair, or the outfit with the hands. */
interface Half {
  lods: THREE.BufferGeometry[];
  maps: Maps;
}

/** One thing to draw on a body: shapes for each distance, and where its bones were when it was made. */
export interface Dress {
  lods: THREE.BufferGeometry[];
  material: THREE.Material;
  inverses: THREE.Matrix4[];
}

/** Turns plain numbers from the file into metres. */
function metres(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const convert = (from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const out = new Float32Array(from.count * 3);
    for (let i = 0; i < from.count; i += 1)
      out.set([from.getX(i) * STEP, from.getY(i) * STEP, from.getZ(i) * STEP], i * 3);
    return new THREE.BufferAttribute(out, 3);
  };
  geometry.setAttribute('position', convert(geometry.attributes.position));
  const { position } = geometry.morphAttributes;
  if (position) geometry.morphAttributes.position = position.map(convert);
  return geometry;
}

const HAIR = 2;
/**
 * Lets hair below the ears hang from its own bone. The artist tied it to the head and the back,
 * which looks like a helmet when somebody runs. Further down it follows more, and near the face less.
 */
function loosen(geometry: THREE.BufferGeometry, joints: number[]): void {
  const { position, _zone: zone, skinIndex, skinWeight } = geometry.attributes;
  const mane = BONE.mane * 3;
  const bones = new Uint8Array(position.count * 4);
  const shares = new Uint8Array(position.count * 4);
  for (let i = 0; i < position.count; i += 1) {
    const list = [0, 1, 2, 3].map((k) => ({
      bone: skinIndex.getComponent(i, k),
      share: skinWeight.getComponent(i, k),
    }));
    if (zone.getX(i) === HAIR) {
      const below = joints[mane + 1] - 0.02 - position.getY(i);
      const behind = joints[mane + 2] + 0.07 - position.getZ(i);
      const free = clamp(below / 0.1, 0, 1) * clamp(behind / 0.05, 0, 1);
      list.sort((a, b) => b.share - a.share);
      list[3] = { bone: BONE.mane, share: free };
      const rest = list[0].share + list[1].share + list[2].share;
      for (const each of list.slice(0, 3)) each.share *= (1 - free) / rest;
    }
    // Rounded one after the other, so that they still add up to a whole.
    let sum = 0;
    let given = 0;
    list.forEach(({ bone, share }, k) => {
      sum += share * 255;
      bones[i * 4 + k] = bone;
      shares[i * 4 + k] = Math.round(sum) - given;
      given += shares[i * 4 + k];
    });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(shares, 4, true));
}

/** Fetches people the first time they are wanted, shares them, and lets go of who has left. */
export class Wardrobe {
  private readonly cards = new Map<PersonId, Card>();
  private readonly halves = new Map<string, { half: Promise<Half>; users: number; left: number }>();
  private readonly meshes = new Map<PersonId, Promise<THREE.Object3D>>();
  private readonly ktx2: KTX2Loader | null = null;
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private clock = 0;

  /** Without a renderer, or on simple graphics, the small pictures are used. */
  constructor(
    private readonly rich: boolean,
    renderer: THREE.WebGLRenderer | null,
  ) {
    // The pictures are unpacked by workers.
    if (rich && renderer && typeof Worker !== 'undefined')
      this.ktx2 = new KTX2Loader()
        .setTranscoderPath('/assets/basis/')
        .setWorkerLimit(2)
        .detectSupport(renderer);
  }

  async open(): Promise<this> {
    const text = (await new THREE.FileLoader().loadAsync(`${ROOT}/index.json`)) as string;
    for (const card of JSON.parse(text) as Card[]) this.cards.set(card.id, card);
    return this;
  }

  card(id: PersonId): Card {
    const card = this.cards.get(id);
    if (!card) throw new Error(`There is nobody called ${id}.`);
    return card;
  }

  private async picture(name: string, color: boolean): Promise<THREE.Texture> {
    let texture: THREE.Texture;
    if (this.ktx2) texture = await this.ktx2.loadAsync(`${ROOT}/${name}.ktx2`);
    else {
      texture = await loadPicture(`${ROOT}/${name}.webp`);
      texture.flipY = false;
    }
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }

  private mesh(id: PersonId): Promise<THREE.Object3D> {
    let found = this.meshes.get(id);
    if (!found) {
      found = this.loader.loadAsync(`${ROOT}/${id}.glb`).then((file) => file.scene);
      found.catch(() => this.meshes.delete(id));
      this.meshes.set(id, found);
    }
    return found;
  }

  private async fetch(id: PersonId, layer: Layer): Promise<Half> {
    const [scene, color, mask, normal] = await Promise.all([
      this.mesh(id),
      this.picture(`${id}-${layer}-color`, true),
      this.picture(`${id}-${layer}-mask`, false),
      this.ktx2 ? this.picture(`${id}-${layer}-normal`, false) : null,
    ]);
    const lods = Array.from({ length: LEVELS }, (_, level) => {
      const mesh = scene.getObjectByName(`${layer}-${level}`) as THREE.Mesh;
      return metres(mesh.geometry.clone());
    });
    if (layer === 'head') loosen(lods[0], this.card(id).joints);
    // All three levels show the same corners.
    for (const lod of lods.slice(1))
      for (const name of Object.keys(lod.attributes))
        lod.setAttribute(name, lods[0].attributes[name]);
    return { lods, maps: { color, mask, normal } };
  }

  borrow(id: PersonId, layer: Layer): Promise<Half> {
    const key = `${id}/${layer}`;
    let entry = this.halves.get(key);
    if (!entry) {
      const half = this.fetch(id, layer);
      entry = { half, users: 0, left: 0 };
      this.halves.set(key, entry);
      // A lost download must not leave somebody invisible for the rest of the visit.
      half.catch(() => this.halves.delete(key));
    }
    entry.users += 1;
    return entry.half;
  }

  giveBack(id: PersonId, layer: Layer): void {
    const entry = this.halves.get(`${id}/${layer}`);
    if (!entry) return;
    entry.users -= 1;
    entry.left = this.clock += 1;
    this.tidy();
  }

  /** Keeps a few people nobody wears, since whoever walked off often comes back. */
  private tidy(): void {
    const idle = [...this.halves].filter(([, entry]) => entry.users <= 0);
    idle.sort(([, a], [, b]) => a.left - b.left);
    for (const [key, entry] of idle.slice(0, Math.max(0, idle.length - 10))) this.drop(key, entry);
  }

  private drop(key: string, entry: { half: Promise<Half> }): void {
    this.halves.delete(key);
    entry.half
      .then(({ lods, maps }) => {
        for (const lod of lods) lod.dispose();
        for (const map of Object.values(maps) as (THREE.Texture | null)[]) map?.dispose();
      })
      .catch(() => undefined);
  }

  /** How many halves are held in memory. */
  get size(): number {
    return this.halves.size;
  }

  dispose(): void {
    for (const [key, entry] of [...this.halves]) this.drop(key, entry);
    this.meshes.clear();
    this.ktx2?.dispose();
  }

  get detailed(): boolean {
    return this.rich;
  }
}

const GIRTH: Record<Appearance['body'], { trunk: number; limb: number; shoulders: number }> = {
  slim: { trunk: 0.93, limb: 0.92, shoulders: 0.98 },
  average: { trunk: 1, limb: 1, shoulders: 1 },
  athletic: { trunk: 1.02, limb: 1.07, shoulders: 1.05 },
  curvy: { trunk: 1.07, limb: 1.08, shoulders: 1.01 },
  broad: { trunk: 1.14, limb: 1.13, shoulders: 1.06 },
};

export interface Frame {
  /** The joints of the person, standing straight, in metres. */
  joints: Float32Array;
  /** From the shapes in the file to each bone, for the head and for the body. */
  inverses: Record<Layer, THREE.Matrix4[]>;
  height: number;
}

/** Everything about a figure that follows from its measures alone, before any shape has loaded. */
export function frameOf(wardrobe: Wardrobe, look: Appearance): Frame {
  const { person, outfit } = likeness(look);
  const own = { head: wardrobe.card(person).joints, body: wardrobe.card(outfit).joints };
  const stood = (list: number[]) => {
    const raw = Float32Array.from(list);
    const { stance, joints } = standStraight(raw);
    // Straightened legs reach a little further down.
    const lift = raw[BONE.footL * 3 + 1] - joints[BONE.footL * 3 + 1];
    for (let i = 1; i < joints.length; i += 3) joints[i] += lift;
    return { raw, stance, joints };
  };
  const body = stood(own.body);
  const head = person === outfit ? body : stood(own.head);
  const girth = GIRTH[look.body];
  const size = look.height;
  const joints = body.joints.map((v) => v * size);
  for (const side of ['L', 'R'] as const) {
    for (const bone of ['clav', 'arm', 'fore', 'hand', 'thumb', 'knuckle', 'finger'] as const)
      joints[BONE[`${bone}${side}`] * 3] +=
        joints[BONE[`arm${side}`] * 3] * (girth.shoulders * (1 + (girth.trunk - 1) * 0.5) - 1);
    for (const bone of ['thigh', 'shin', 'foot', 'toe'] as const)
      joints[BONE[`${bone}${side}`] * 3] *= 1 + (girth.trunk - 1) * 0.6;
  }
  // The head keeps its own distances between neck, skull, and eyes.
  const neck = BONE.neck * 3;
  BONES.forEach((name, bone) => {
    if (!/^(head|jaw|eye|lid|brow|corner|mane)/.test(name)) return;
    for (let axis = 0; axis < 3; axis += 1)
      joints[bone * 3 + axis] =
        joints[neck + axis] + (head.joints[bone * 3 + axis] - head.joints[neck + axis]) * size;
  });
  const inverse = (from: { raw: Float32Array; stance: Stance }): THREE.Matrix4[] =>
    BONES.map((name, bone) => {
      const at = bone * 12;
      const r = from.stance;
      const wide = /^(hips|spine|chest)/.test(name)
        ? girth.trunk
        : /^(clav|arm|fore|thigh|shin)/.test(name)
          ? girth.limb
          : name === 'neck'
            ? 1 + (girth.trunk - 1) * 0.5
            : 1;
      const along = [size * wide, size, size * wide];
      const rows = [0, 1, 2].map((row) => {
        const [a, b, c] = [r[at + row * 3], r[at + row * 3 + 1], r[at + row * 3 + 2]];
        const [x, y, z] = from.raw.subarray(bone * 3, bone * 3 + 3);
        return [a, b, c, -(a * x + b * y + c * z)].map((v) => v * along[row]);
      });
      return new THREE.Matrix4().fromArray([...rows.flat(), 0, 0, 0, 1]).transpose();
    });
  const dressed = inverse(body);
  return {
    joints,
    inverses: { body: dressed, head: head === body ? dressed : inverse(head) },
    height: joints[BONE.eyeL * 3 + 1] + 0.11 * size,
  };
}

const linear = (hex: string): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const grey = (c: Rgb): number => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;

/** Skin swatches are drawn for a screen. In sunlight real skin covers a narrower range. */
function skinTone(index: number): Rgb {
  const deep = index / (SKIN_TONES.length - 1);
  const k = 0.62 + deep * deep * 0.9;
  return linear(SKIN_TONES[index]).map((v) => v * k) as Rgb;
}
/** Dyed cloth is duller than the swatch that stands for it. */
function dye(index: number): Rgb {
  const c = linear(CLOTH_COLORS[index]);
  const g = grey(c);
  return c.map((v) => (v * 0.8 + g * 0.2) * 0.8) as Rgb;
}

/** What colours each half of a person is given, as asked for in the look. */
export function paintOf(wardrobe: Wardrobe, look: Appearance): Record<Layer, AvatarPaint> {
  const { person, outfit } = likeness(look);
  const { head, joints } = wardrobe.card(person);
  const eye = BONE.eyeL * 3;
  const { body, neck } = wardrobe.card(outfit);
  const kept = (part: Keep): boolean => look.keep.includes(part);
  const skin = kept('skin') ? head.skin : skinTone(look.skin);
  const ratio = (to: Rgb, from: Rgb): Rgb => {
    // Brightness follows fully, the hue mostly, so that skin keeps some of its own life.
    const light = grey(to) / Math.max(grey(from), 1e-3);
    return to.map((v, i) => light * (v / Math.max(from[i], 1e-3) / light) ** 0.75) as Rgb;
  };
  const cloth = (part: 'top' | 'bottom' | 'shoes', index: number) =>
    kept(part) ? null : { to: dye(index), from: grey(body[part]) };
  return {
    head: {
      skin: ratio(skin, head.skin),
      neck: ratio(skin, head.skin),
      hair: kept('hair')
        ? null
        : { to: linear(HAIR_COLORS[look.hairColor]), from: grey(head.hair) },
      eyes: kept('eyes') ? null : linear(EYE_COLORS[look.eyeColor]),
      top: null,
      bottom: null,
      shoes: null,
      hat: COVERS.includes(look.head)
        ? { y: joints[eye + 1] + 0.05, z: joints[eye + 2], rise: 0.25 }
        : null,
    },
    body: {
      skin: ratio(skin, body.skin),
      neck: ratio(skin, neck),
      hair: null,
      eyes: null,
      top: cloth('top', look.topColor),
      bottom: cloth('bottom', look.bottomColor),
      shoes: cloth('shoes', look.shoeColor),
      hat: null,
    },
  };
}

/** Both halves of somebody, ready to draw. */
export async function dressAvatar(
  wardrobe: Wardrobe,
  look: Appearance,
  frame: Frame,
  direct: boolean,
): Promise<Record<Layer, Dress>> {
  const { person, outfit } = likeness(look);
  const [head, body] = await Promise.all([
    wardrobe.borrow(person, 'head'),
    wardrobe.borrow(outfit, 'body'),
  ]);
  const paint = paintOf(wardrobe, look);
  const dress = (half: Half, layer: Layer): Dress => ({
    lods: half.lods,
    inverses: frame.inverses[layer],
    material: avatarMaterial(half.maps, paint[layer], {
      rich: wardrobe.detailed,
      direct,
      cut: layer === 'head',
    }),
  });
  return { head: dress(head, 'head'), body: dress(body, 'body') };
}

/** Where the corners of a half are while the person stands straight, for fitting things on them. */
export function standing(dress: Dress, joints: Float32Array): Float32Array {
  const [geometry] = dress.lods;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const out = new Float32Array(position.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1)
    for (let k = 0; k < 4; k += 1) {
      const w = skinWeight.getComponent(i, k);
      if (w === 0) continue;
      const bone = skinIndex.getComponent(i, k);
      p.fromBufferAttribute(position, i).applyMatrix4(dress.inverses[bone]);
      out[i * 3] += w * (p.x + joints[bone * 3]);
      out[i * 3 + 1] += w * (p.y + joints[bone * 3 + 1]);
      out[i * 3 + 2] += w * (p.z + joints[bone * 3 + 2]);
    }
  return out;
}
