/**
 * Builds public/assets/furniture.glb from the CC0 Poly Haven models that `npm run assets:fetch`
 * downloads: turned to face +Z, sized to the shared furniture catalogue, and cut to two levels.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, type Material, type Texture } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  EXTTextureWebP,
  KHRMeshQuantization,
} from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import {
  addPrimitive,
  createDocument,
  extentOf,
  ready,
  separatePictures,
  writeGlb,
  type MeshData,
} from './glb';

const SOURCE = '.cache/assets/fitout-assets/package/models';

interface Piece {
  model: string;
  /** Finished width, height, and depth in metres. */
  size: [number, number, number];
  /** Quarter turns that bring the front of the source model to +Z. */
  turn: number;
  triangles: [number, number];
  /** Materials to leave out. */
  skip?: string[];
}

const PIECES: Record<string, Piece> = {
  chair: {
    model: 'chair.shell-stacking-lite',
    size: [0.5, 0.86, 0.56],
    turn: 2,
    triangles: [1500, 260],
  },
  sofa: { model: 'sofa.two-seat-lite', size: [2.3, 0.78, 0.92], turn: 2, triangles: [2700, 500] },
  armchair: {
    model: 'chair.arm-modern-lite',
    size: [0.86, 0.94, 0.92],
    turn: 2,
    triangles: [2600, 420],
  },
  stool: {
    model: 'stool.bar-metal-lite',
    size: [0.42, 0.9, 0.44],
    turn: 2,
    triangles: [1500, 260],
  },
  'coffee-table': {
    model: 'table.coffee-rect-lite',
    size: [1.2, 0.4, 0.66],
    turn: 1,
    triangles: [1200, 200],
  },
  'round-table': {
    model: 'table.cafe-round-lite',
    size: [1.16, 0.75, 1.16],
    turn: 0,
    triangles: [1600, 260],
  },
  plant: {
    model: 'plant.floor-tall-lite',
    size: [0.66, 1.5, 0.7],
    turn: 0,
    triangles: [9000, 2400],
  },
  'low-shelf': {
    model: 'cabinet.wood-modern-lite',
    size: [2, 0.8, 0.45],
    turn: 2,
    triangles: [2600, 400],
  },
  'painting-0': {
    model: 'art.frame-landscape-lite',
    size: [1.5, 1, 0.05],
    turn: 0,
    triangles: [700, 90],
    skip: ['glass'],
  },
  'painting-1': {
    model: 'art.frame-portrait-lite',
    size: [0.86, 1.2, 0.05],
    turn: 0,
    triangles: [700, 90],
    skip: ['glass'],
  },
};

await ready;
const reader = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, EXTTextureWebP])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const document = createDocument();
document.createExtension(EXTTextureWebP).setRequired(true);
const scene = document.createScene('furniture');

function simplify(data: MeshData, share: number): MeshData {
  const target = Math.max(12, Math.floor((data.indices.length / 3) * share) * 3);
  if (target >= data.indices.length) return data;
  let [indices] = MeshoptSimplifier.simplify(data.indices, data.position, 3, target, 0.06, []);
  if (indices.length > target * 1.5)
    [indices] = MeshoptSimplifier.simplifySloppy(data.indices, data.position, 3, null, target, 0.2);
  return { ...data, indices };
}

for (const [name, piece] of Object.entries(PIECES)) {
  const text = fs.readFileSync(path.join(SOURCE, `${piece.model}.js`), 'utf8');
  const encoded = /[A-Za-z0-9+/=]{200,}/.exec(text);
  if (!encoded) throw new Error(`${piece.model} holds no model.`);
  const source = await reader.readBinary(new Uint8Array(Buffer.from(encoded[0], 'base64')));
  const parts: { data: MeshData; material: Material }[] = [];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const node of source.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial();
      const label = material?.getName() ?? '';
      if (!material || piece.skip?.some((word) => label.includes(word))) continue;
      const read = (semantic: string, size: number): Float32Array => {
        const accessor = primitive.getAttribute(semantic);
        if (!accessor) throw new Error(`${piece.model} has no ${semantic}.`);
        const result = new Float32Array(accessor.getCount() * size);
        const element: number[] = [];
        for (let i = 0; i < accessor.getCount(); i += 1)
          result.set(accessor.getElement(i, element).slice(0, size), i * size);
        return result;
      };
      const position = read('POSITION', 3);
      const normal = read('NORMAL', 3);
      const angle = (piece.turn * Math.PI) / 2;
      const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
      for (const [values, move] of [
        [position, 1],
        [normal, 0],
      ] as const)
        for (let i = 0; i < values.length; i += 3) {
          const [x, y, z] = [values[i], values[i + 1], values[i + 2]];
          const at = [0, 1, 2].map(
            (r) => world[r] * x + world[r + 4] * y + world[r + 8] * z + world[r + 12] * move,
          );
          values.set([at[0] * cos + at[2] * sin, at[1], -at[0] * sin + at[2] * cos], i);
        }
      for (let i = 0; i < position.length; i += 1) {
        low[i % 3] = Math.min(low[i % 3], position[i]);
        high[i % 3] = Math.max(high[i % 3], position[i]);
      }
      const indices = primitive.getIndices()?.getArray();
      if (!indices) throw new Error(`${piece.model} is not indexed.`);
      parts.push({
        data: { indices: new Uint32Array(indices), position, normal, uv: read('TEXCOORD_0', 2) },
        material,
      });
    }
  }
  const scale = piece.size.map((value, axis) => value / (high[axis] - low[axis]));
  const middle = low.map((value, axis) => (axis === 1 ? value : (value + high[axis]) / 2));
  for (const { data } of parts)
    for (let i = 0; i < data.position.length; i += 3) {
      for (let axis = 0; axis < 3; axis += 1)
        data.position[i + axis] = (data.position[i + axis] - middle[axis]) * scale[axis];
      const n = [0, 1, 2].map((axis) => data.normal[i + axis] / scale[axis]);
      const length = Math.hypot(...n) || 1;
      data.normal.set(
        n.map((value) => value / length),
        i,
      );
    }
  const textures = new Map<Texture, Texture>();
  const copy = (texture: Texture | null, label: string): Texture | null => {
    const image = texture?.getImage();
    if (!texture || !image) return null;
    let made = textures.get(texture);
    if (!made) {
      made = document.createTexture(label).setImage(image).setMimeType(texture.getMimeType());
      textures.set(texture, made);
    }
    return made;
  };
  const materials = parts.map(({ material }, i) =>
    document
      .createMaterial(`${name}-${i}`)
      .setBaseColorTexture(copy(material.getBaseColorTexture(), `${name}-${i}`))
      .setBaseColorFactor(material.getBaseColorFactor())
      .setNormalTexture(copy(material.getNormalTexture(), `${name}-${i}-n`))
      .setRoughnessFactor(0.75)
      .setMetallicFactor(0)
      .setAlphaMode(material.getAlphaMode() === 'MASK' ? 'MASK' : 'OPAQUE')
      .setAlphaCutoff(0.4)
      .setDoubleSided(material.getAlphaMode() === 'MASK'),
  );
  const total = parts.reduce((sum, { data }) => sum + data.indices.length / 3, 0);
  for (const level of [0, 1]) {
    const cut = parts.map(({ data }) =>
      simplify(data, Math.min(1, piece.triangles[level] / total)),
    );
    const extent = extentOf(cut);
    const node = `${name}_LOD${level}`;
    const mesh = document.createMesh(node);
    const count = cut.reduce(
      (sum, data, i) => sum + addPrimitive(document, mesh, data, materials[i], extent),
      0,
    );
    scene.addChild(document.createNode(node).setMesh(mesh).setScale([extent, extent, extent]));
    console.log(node, count, 'triangles');
  }
}

const { glb, pictures } = separatePictures(await writeGlb(document), 'furniture');
fs.writeFileSync('public/assets/furniture.glb', glb);
fs.rmSync('public/assets/furniture', { recursive: true, force: true });
fs.mkdirSync('public/assets/furniture');
for (const [name, bytes] of pictures) fs.writeFileSync(`public/assets/furniture/${name}`, bytes);
const total = [glb, ...pictures.values()].reduce((sum, { byteLength }) => sum + byteLength, 0);
console.log(`furniture.glb and ${pictures.size} pictures, ${(total / 1024).toFixed(0)} KB`);
