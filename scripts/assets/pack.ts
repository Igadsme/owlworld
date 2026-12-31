import fs from 'node:fs';
import { NodeIO, type Document, type Material, type Texture } from '@gltf-transform/core';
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

export interface Piece {
  model: string;
  /** Finished width, height, and depth in metres. Without it the model keeps its real size. */
  size?: [number, number, number];
  scale?: number;
  /** Quarter turns that bring the front of the source model to +Z. */
  turn: number;
  triangles: [number, number];
  /** Materials to leave out. */
  skip?: string[];
  /** Parts to leave out. */
  skipNodes?: RegExp;
  /** Parts that may be cut down to next to nothing. */
  coarse?: RegExp;
  /** Drops what lies below this height in the source. */
  above?: number;
  /** Takes over how rough and how metallic each spot is, and glass that can be seen through. */
  shiny?: boolean;
}

function simplify(data: MeshData, share: number): MeshData {
  const target = Math.max(12, Math.floor((data.indices.length / 3) * share) * 3);
  if (target >= data.indices.length) return data;
  let [indices] = MeshoptSimplifier.simplify(data.indices, data.position, 3, target, 0.06, []);
  if (indices.length > target * 1.5)
    [indices] = MeshoptSimplifier.simplifySloppy(data.indices, data.position, 3, null, target, 0.2);
  return { ...data, indices };
}

interface Part {
  data: MeshData;
  material: Material;
  coarse: boolean;
}

/** Parts made of the same material are drawn together. */
function join(loose: readonly Part[]): Part[] {
  const groups = new Map<string, Part[]>();
  const order = [...new Set(loose.map(({ material }) => material))];
  for (const part of loose) {
    const key = `${order.indexOf(part.material)}:${part.coarse}`;
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const chain = (pick: (data: MeshData) => Float32Array): Float32Array =>
      Float32Array.from(group.flatMap(({ data }) => [...pick(data)]));
    let before = 0;
    const indices = group.flatMap(({ data }) => {
      const moved = [...data.indices].map((index) => index + before);
      before += data.position.length / 3;
      return moved;
    });
    return {
      ...group[0],
      data: {
        indices: new Uint32Array(indices),
        position: chain((data) => data.position),
        normal: chain((data) => data.normal),
        uv: chain((data) => data.uv ?? new Float32Array()),
      },
    };
  });
}

/** Writes `public/assets/<pack>.glb` in two levels of detail, with its pictures beside it. */
export async function writePack(
  pack: string,
  pieces: Record<string, Piece>,
  read: (reader: NodeIO, model: string) => Promise<Document>,
): Promise<void> {
  await ready;
  const reader = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, EXTTextureWebP])
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const document = createDocument();
  document.createExtension(EXTTextureWebP).setRequired(true);
  const scene = document.createScene(pack);
  for (const [name, piece] of Object.entries(pieces)) {
    const source = await read(reader, piece.model);
    const loose: Part[] = [];
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (const node of source.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || piece.skipNodes?.test(node.getName())) continue;
      const world = node.getWorldMatrix();
      for (const primitive of mesh.listPrimitives()) {
        const material = primitive.getMaterial();
        const label = material?.getName() ?? '';
        if (!material || piece.skip?.some((word) => label.includes(word))) continue;
        const values = (semantic: string, size: number): Float32Array => {
          const accessor = primitive.getAttribute(semantic);
          if (!accessor) throw new Error(`${piece.model} has no ${semantic}.`);
          const result = new Float32Array(accessor.getCount() * size);
          const element: number[] = [];
          for (let i = 0; i < accessor.getCount(); i += 1)
            result.set(accessor.getElement(i, element).slice(0, size), i * size);
          return result;
        };
        const position = values('POSITION', 3);
        const normal = values('NORMAL', 3);
        const angle = (piece.turn * Math.PI) / 2;
        const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
        for (const [list, move] of [
          [position, 1],
          [normal, 0],
        ] as const)
          for (let i = 0; i < list.length; i += 3) {
            const [x, y, z] = [list[i], list[i + 1], list[i + 2]];
            const at = [0, 1, 2].map(
              (r) => world[r] * x + world[r + 4] * y + world[r + 8] * z + world[r + 12] * move,
            );
            list.set([at[0] * cos + at[2] * sin, at[1], -at[0] * sin + at[2] * cos], i);
          }
        let indices: ArrayLike<number> | null | undefined = primitive.getIndices()?.getArray();
        if (!indices) throw new Error(`${piece.model} is not indexed.`);
        if (piece.above !== undefined) {
          const floor = piece.above;
          const kept: number[] = [];
          for (let i = 0; i < indices.length; i += 3) {
            const face = [indices[i], indices[i + 1], indices[i + 2]];
            if (face.every((vertex) => position[vertex * 3 + 1] >= floor)) kept.push(...face);
          }
          indices = kept;
        }
        for (let i = 0; i < indices.length; i += 1)
          for (let axis = 0; axis < 3; axis += 1) {
            const value = position[indices[i] * 3 + axis];
            low[axis] = Math.min(low[axis], value);
            high[axis] = Math.max(high[axis], value);
          }
        loose.push({
          coarse: piece.coarse?.test(node.getName()) ?? false,
          data: {
            indices: new Uint32Array(indices),
            position,
            normal,
            uv: values('TEXCOORD_0', 2),
          },
          material,
        });
      }
    }
    const parts = join(loose);
    const scale = [0, 1, 2].map((axis) =>
      piece.size ? piece.size[axis] / (high[axis] - low[axis]) : (piece.scale ?? 1),
    );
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
        .setRoughnessFactor(piece.shiny ? 1 : 0.75)
        .setMetallicFactor(piece.shiny ? 1 : 0)
        .setMetallicRoughnessTexture(
          piece.shiny ? copy(material.getMetallicRoughnessTexture(), `${name}-${i}-r`) : null,
        )
        .setAlphaMode(
          material.getAlphaMode() === 'BLEND' && !piece.shiny ? 'OPAQUE' : material.getAlphaMode(),
        )
        .setAlphaCutoff(0.4)
        .setDoubleSided(material.getAlphaMode() === 'MASK'),
    );
    // Soil and gravel have more triangles than the plant that stands in them.
    const weigh = (coarse: boolean): number =>
      parts.reduce(
        (sum, part) => sum + (part.coarse === coarse ? part.data.indices.length / 3 : 0),
        0,
      );
    const [total, rough] = [weigh(false), weigh(true)];
    for (const level of [0, 1]) {
      const cut = parts.map(({ data, coarse }) =>
        simplify(
          data,
          Math.min(1, (piece.triangles[level] * (coarse ? 0.1 : 1)) / (coarse ? rough : total)),
        ),
      );
      const extent = extentOf(cut);
      const node = `${name}_LOD${level}`;
      const mesh = document.createMesh(node);
      const count = cut.reduce(
        (sum, data, i) =>
          data.indices.length > 0
            ? sum + addPrimitive(document, mesh, data, materials[i], extent)
            : sum,
        0,
      );
      scene.addChild(document.createNode(node).setMesh(mesh).setScale([extent, extent, extent]));
      console.log(node, count, 'triangles');
    }
  }

  const { glb, pictures } = separatePictures(await writeGlb(document), pack);
  fs.writeFileSync(`public/assets/${pack}.glb`, glb);
  fs.rmSync(`public/assets/${pack}`, { recursive: true, force: true });
  fs.mkdirSync(`public/assets/${pack}`);
  for (const [name, bytes] of pictures) fs.writeFileSync(`public/assets/${pack}/${name}`, bytes);
  const total = [glb, ...pictures.values()].reduce((sum, { byteLength }) => sum + byteLength, 0);
  console.log(`${pack}.glb and ${pictures.size} pictures, ${(total / 1024).toFixed(0)} KB`);
}
