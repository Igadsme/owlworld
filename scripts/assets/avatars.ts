/**
 * Last step for the avatars: detail levels, compressed meshes, and compressed pictures.
 *
 *   python scripts/assets/avatars.py <rocketbox folder> && python scripts/assets/avatar_paint.py
 *   npm run assets:avatars [-- names...]
 *
 * Writes one mesh for each person with their head and their outfit apart, so that any head can wear
 * any outfit, and the pictures in two sizes: KTX2, which stays compressed on the graphics card, and
 * a small WebP for simple graphics.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Accessor } from '@gltf-transform/core';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { createDocument, ready, writeGlb } from './glb';

const SOURCE = '.cache/avatars';
const OUTPUT = 'public/assets/avatars';
/** Share of the triangles kept for each level of detail. */
const LEVELS = [1, 0.42, 0.13];
/** Positions are stored in steps of a sixteenth of a millimetre. */
export const STEP = 1 / 16384;

interface Head {
  joints: number[][];
  shapes: string[];
  materials: string[];
  vertices: number;
  corners: number;
}
interface Paint {
  body: Record<string, number[]>;
  head: Record<string, number[]>;
  tall: number;
  neck: { skin: number[]; top: number; low: number };
}
const read = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

/** `Female_Adult_01` becomes `f-adult-01`. */
const idOf = (name: string): string => {
  const words = name.split('_');
  const sex = words.find((word) => word === 'Female' || word === 'Male')!;
  const rest = words.filter((word) => word !== sex);
  return [sex[0], ...rest].join('-').toLowerCase();
};

interface Part {
  position: number[];
  normal: number[];
  uv: number[];
  bone: number[];
  weight: number[];
  zone: number[];
  shapes: number[][];
  indices: number[];
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

function split(name: string, head: Head, { tall, neck }: Paint): Record<'head' | 'body', Part> {
  const folder = path.join(SOURCE, name);
  const bytes = fs.readFileSync(path.join(folder, 'mesh.bin'));
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const zones = fs.readFileSync(path.join(folder, 'zones.bin'));
  let at = 0;
  const take = (count: number): Float32Array => data.subarray(at, (at += count));
  const { vertices: n, corners: c } = head;
  const rest = take(n * 3);
  const bone = take(n * 4);
  const weight = take(n * 4);
  const shapes = head.shapes.map(() => take(n * 3));
  const vertex = take(c);
  const material = take(c);
  const uv = take(c * 2);
  const normal = take(c * 3);
  const empty = (): Part => ({
    position: [],
    normal: [],
    uv: [],
    bone: [],
    weight: [],
    zone: [],
    shapes: head.shapes.map(() => []),
    indices: [],
  });
  const parts = { head: empty(), body: empty() };
  const seen = { head: new Map<string, number>(), body: new Map<string, number>() };
  // Skin below the middle of the neck belongs to the outfit, which knows how far it is open.
  const cut = head.joints[3][1] - 0.012;
  const add = (corner: number, to: 'head' | 'body', kind: string): void => {
    const v = vertex[corner];
    const zone = zones[Math.floor(corner / 3)];
    const u = uv[corner * 2];
    let down = 1 - uv[corner * 2 + 1];
    if (kind.endsWith('opacity')) down = 1 + down * (tall - 1);
    if (kind === 'neck') down = 1 + clamp((down - neck.top) / (neck.low - neck.top)) / 3;
    down /= to === 'head' ? tall : 4 / 3;
    const facing = [0, 1, 2].map((axis) => normal[corner * 3 + axis]);
    const key = [v, zone, u.toFixed(4), down.toFixed(4), ...facing.map((f) => f.toFixed(1))].join();
    const part = parts[to];
    let index = seen[to].get(key);
    if (index === undefined) {
      index = seen[to].size;
      seen[to].set(key, index);
      part.position.push(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]);
      part.normal.push(...facing);
      part.uv.push(u, down);
      part.zone.push(zone);
      const whole = [0, 1, 2, 3].map((k) => Math.round(weight[v * 4 + k] * 255));
      whole[0] += 255 - whole.reduce((a, b) => a + b, 0);
      part.weight.push(...whole);
      part.bone.push(...[0, 1, 2, 3].map((k) => (whole[k] ? bone[v * 4 + k] : 0)));
      if (to === 'head')
        shapes.forEach((shape, s) =>
          part.shapes[s].push(shape[v * 3], shape[v * 3 + 1], shape[v * 3 + 2]),
        );
    }
    part.indices.push(index);
  };
  for (let corner = 0; corner < c; corner += 3) {
    const kind = head.materials[material[corner]];
    const all = [corner, corner + 1, corner + 2];
    if (kind.endsWith('body')) all.forEach((at) => add(at, 'body', 'body'));
    else if (kind.endsWith('opacity')) all.forEach((at) => add(at, 'head', 'opacity'));
    // Loose glasses and stethoscopes have pictures of their own; the game has its own glasses.
    else if (kind.endsWith('head')) {
      const heights = all.map((at) => rest[vertex[at] * 3 + 1]);
      const skin = zones[corner / 3] === 1;
      if (skin && Math.min(...heights) < cut) all.forEach((at) => add(at, 'body', 'neck'));
      if (!skin || Math.max(...heights) > cut - 0.014) all.forEach((at) => add(at, 'head', 'head'));
    }
  }
  return parts;
}

function levels(part: Part): Uint32Array[] {
  const position = Float32Array.from(part.position);
  const count = position.length / 3;
  const attributes = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1)
    attributes.set(
      [...part.normal.slice(i * 3, i * 3 + 3), ...part.uv.slice(i * 2, i * 2 + 2), part.zone[i]],
      i * 6,
    );
  const full = Uint32Array.from(part.indices);
  return LEVELS.map((share) => {
    if (share === 1) return full;
    const [list] = MeshoptSimplifier.simplifyWithAttributes(
      full,
      position,
      3,
      attributes,
      6,
      [0.3, 0.3, 0.3, 0.6, 0.6, 1],
      null,
      Math.floor((full.length * share) / 3) * 3,
      0.06,
      share < 0.2 ? ['Prune'] : [],
    );
    return list;
  });
}

async function model(name: string, parts: Record<'head' | 'body', Part>, head: Head) {
  const document = createDocument();
  const buffer = document.getRoot().listBuffers()[0];
  const scene = document.createScene();
  const accessor = (
    type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4',
    array: Uint16Array | Int16Array | Int8Array | Uint8Array,
    normalized = false,
  ): Accessor =>
    document
      .createAccessor()
      .setType(type)
      .setArray(array)
      .setNormalized(normalized)
      .setBuffer(buffer);
  const triangles: number[] = [0, 0, 0];
  for (const kind of ['head', 'body'] as const) {
    const part = parts[kind];
    const lists = levels(part);
    // One order of vertices serves all three levels, the finest first.
    const [remap, unique] = MeshoptEncoder.reorderMesh(Uint32Array.from(lists[0]), true, true);
    const order = <T extends Int16Array | Int8Array | Uint8Array | Uint16Array>(
      source: number[],
      size: number,
      padded: number,
      into: T,
      scale: number,
    ): T => {
      remap.forEach((to, from) => {
        if (to === 0xffffffff) return;
        for (let k = 0; k < size; k += 1)
          into[to * padded + k] = Math.round(source[from * size + k] * scale);
      });
      return into;
    };
    const shared = {
      POSITION: accessor('VEC3', order(part.position, 3, 3, new Int16Array(unique * 3), 1 / STEP)),
      NORMAL: accessor('VEC3', order(part.normal, 3, 3, new Int8Array(unique * 3), 127), true),
      TEXCOORD_0: accessor('VEC2', order(part.uv, 2, 2, new Uint16Array(unique * 2), 65535), true),
      JOINTS_0: accessor('VEC4', order(part.bone, 4, 4, new Uint8Array(unique * 4), 1)),
      WEIGHTS_0: accessor('VEC4', order(part.weight, 4, 4, new Uint8Array(unique * 4), 1), true),
      _ZONE: accessor('SCALAR', order(part.zone, 1, 1, new Uint8Array(unique), 1)),
    };
    lists.forEach((list, level) => {
      triangles[level] += list.length / 3;
      const primitive = document.createPrimitive();
      primitive.setIndices(
        accessor(
          'SCALAR',
          Uint16Array.from(list, (i) => remap[i]),
        ),
      );
      for (const [key, value] of Object.entries(shared)) primitive.setAttribute(key, value);
      const mesh = document.createMesh(`${kind}-${level}`).addPrimitive(primitive);
      if (kind === 'head' && level === 0) {
        for (const shape of part.shapes)
          primitive.addTarget(
            document
              .createPrimitiveTarget()
              .setAttribute(
                'POSITION',
                accessor('VEC3', order(shape, 3, 3, new Int16Array(unique * 3), 1 / STEP)),
              ),
          );
        mesh.setExtras({ targetNames: head.shapes });
      }
      scene.addChild(document.createNode(`${kind}-${level}`).setMesh(mesh));
    });
  }
  const glb = await writeGlb(document);
  fs.writeFileSync(path.join(OUTPUT, `${idOf(name)}.glb`), glb);
  return { triangles, bytes: glb.length };
}

async function pictures(name: string): Promise<number> {
  let bytes = 0;
  for (const part of ['head', 'body'])
    for (const kind of ['color', 'normal', 'mask']) {
      if (process.env.ONLY && process.env.ONLY !== `${part}-${kind}`) continue;
      const file = path.join(SOURCE, name, `out-${part}-${kind}`);
      const raw = fs.readFileSync(`${file}.rgba`);
      const [width, height] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
      const pixels = new Uint8Array(raw.subarray(8));
      const color = kind === 'color';
      const packed = await encodeToKTX2(pixels, {
        imageDecoder: () => Promise.resolve({ data: pixels, width, height }),
        isUASTC: false,
        generateMipmap: true,
        qualityLevel: color ? 150 : kind === 'normal' ? 140 : 100,
        compressionLevel: 2,
        isNormalMap: kind === 'normal',
        isPerceptual: color,
        isSetKTX2SRGBTransferFunc: color,
      });
      fs.writeFileSync(path.join(OUTPUT, `${idOf(name)}-${part}-${kind}.ktx2`), packed);
      bytes += packed.length;
      if (kind !== 'normal')
        fs.copyFileSync(`${file}.webp`, path.join(OUTPUT, `${idOf(name)}-${part}-${kind}.webp`));
    }
  return bytes;
}

await ready;
fs.mkdirSync(OUTPUT, { recursive: true });
const only = process.argv.slice(2);
const names = fs
  .readdirSync(SOURCE)
  .filter((name) => fs.existsSync(path.join(SOURCE, name, 'zones.bin')))
  .filter((name) => !only.length || only.includes(name));
const index = path.join(OUTPUT, 'index.json');
for (const name of names) {
  const head = read<Head>(path.join(SOURCE, name, 'mesh.json'));
  const paint = read<Paint>(path.join(SOURCE, name, 'paint.json'));
  const { triangles, bytes } = await model(name, split(name, head, paint), head);
  const packed = await pictures(name);
  // Several of these may run side by side, so each writes a card of its own.
  const round = (list: number[]): number[] => list.map((v) => Number(v.toFixed(4)));
  fs.writeFileSync(
    path.join(SOURCE, name, 'card.json'),
    JSON.stringify({
      id: idOf(name),
      from: name,
      joints: round(head.joints.flat()),
      triangles,
      head: Object.fromEntries(Object.entries(paint.head).map(([k, v]) => [k, round(v)])),
      body: Object.fromEntries(Object.entries(paint.body).map(([k, v]) => [k, round(v)])),
      neck: round(paint.neck.skin),
    }),
  );
  console.log(idOf(name), triangles.join('/'), `${bytes >> 10} KB + ${packed >> 10} KB`);
}
const cards = fs
  .readdirSync(SOURCE)
  .map((name) => path.join(SOURCE, name, 'card.json'))
  .filter((file) => fs.existsSync(file))
  .map((file) => read<{ id: string }>(file))
  .sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(index, `${JSON.stringify(cards)}\n`);
