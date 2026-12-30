import { Document, NodeIO, type Material, type Mesh } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

/** Shared by the asset scripts: small, compressed glTF files the client can read in one pass. */
export interface MeshData {
  indices: Uint32Array;
  position: Float32Array;
  normal: Float32Array;
  color?: Float32Array;
  uv?: Float32Array;
}

export const ready = Promise.all([
  MeshoptEncoder.ready,
  MeshoptDecoder.ready,
  MeshoptSimplifier.ready,
]);

export function createDocument(): Document {
  const document = new Document();
  document.createExtension(KHRMeshQuantization).setRequired(true);
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  document.createBuffer();
  return document;
}

export const writeGlb = (document: Document): Promise<Uint8Array> =>
  new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
    .writeBinary(document);

/** Drops unreferenced vertices and orders the rest for the vertex cache. */
export function compact(data: MeshData): MeshData {
  const indices = new Uint32Array(data.indices);
  const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
  const move = (source: Float32Array, size: number): Float32Array => {
    const result = new Float32Array(unique * size);
    remap.forEach((target, i) => {
      if (target !== 0xffffffff)
        result.set(source.subarray(i * size, i * size + size), target * size);
    });
    return result;
  };
  return {
    indices,
    position: move(data.position, 3),
    normal: move(data.normal, 3),
    ...(data.color ? { color: move(data.color, 3) } : {}),
    ...(data.uv ? { uv: move(data.uv, 2) } : {}),
  };
}

export const extentOf = (parts: readonly { position: Float32Array }[]): number =>
  Math.max(...parts.map((part) => part.position.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));

/** Positions become 16-bit integers under a uniform node scale; normals and colours, 8-bit. */
export function addPrimitive(
  document: Document,
  mesh: Mesh,
  data: MeshData,
  material: Material,
  extent: number,
): number {
  const { position, normal, color, uv, indices } = compact(data);
  const buffer = document.getRoot().listBuffers()[0];
  const accessor = (
    type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4',
    array: Uint16Array | Uint32Array | Int16Array | Int8Array | Uint8Array | Float32Array,
    normalized = false,
  ) =>
    document
      .createAccessor()
      .setType(type)
      .setNormalized(normalized)
      .setArray(array)
      .setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setMaterial(material)
    .setIndices(
      accessor(
        'SCALAR',
        position.length / 3 < 65536 ? new Uint16Array(indices) : new Uint32Array(indices),
      ),
    )
    .setAttribute(
      'POSITION',
      accessor(
        'VEC3',
        Int16Array.from(position, (value) => Math.round((value / extent) * 32767)),
        true,
      ),
    )
    .setAttribute(
      'NORMAL',
      accessor(
        'VEC3',
        Int8Array.from(normal, (value) => Math.round(value * 127)),
        true,
      ),
    );
  if (color) {
    const padded = new Uint8Array((color.length / 3) * 4).fill(255);
    for (let i = 0; i < color.length; i += 1)
      padded[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(Math.min(1, color[i]) * 255);
    primitive.setAttribute('COLOR_0', accessor('VEC4', padded, true));
  }
  if (uv) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', uv));
  mesh.addPrimitive(primitive);
  return indices.length / 3;
}

interface GltfJson {
  buffers: { byteLength: number }[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    extensions?: Record<string, { buffer: number; byteOffset?: number; byteLength: number }>;
  }[];
  accessors: { bufferView?: number }[];
  images: { name: string; mimeType?: string; bufferView?: number; uri?: string }[];
}

/**
 * Moves the pictures of a model into files of their own, named after their material. Pictures
 * inside a model have to be loaded through blob addresses, which Safari does not do reliably.
 */
export function separatePictures(
  glb: Uint8Array,
  folder: string,
): { glb: Uint8Array; pictures: Map<string, Uint8Array> } {
  const source = Buffer.from(glb.buffer, glb.byteOffset, glb.byteLength);
  const headLength = source.readUInt32LE(12);
  const json = JSON.parse(source.toString('utf8', 20, 20 + headLength)) as GltfJson;
  const data = source.subarray(28 + headLength);
  const pictures = new Map<string, Uint8Array>();
  const moved = new Set<number>();
  for (const image of json.images) {
    if (image.bufferView === undefined) continue;
    const { byteOffset = 0, byteLength } = json.bufferViews[image.bufferView];
    pictures.set(`${image.name}.webp`, data.subarray(byteOffset, byteOffset + byteLength));
    moved.add(image.bufferView);
    delete image.bufferView;
    delete image.mimeType;
    image.uri = `${folder}/${image.name}.webp`;
  }
  const kept: Buffer[] = [];
  let size = 0;
  const places = new Map<number, number>();
  const views = json.bufferViews.filter((view, i) => {
    if (moved.has(i)) return false;
    places.set(i, places.size);
    for (const range of [view, ...Object.values(view.extensions ?? {})]) {
      if (range.buffer !== 0) continue;
      const from = range.byteOffset ?? 0;
      const bytes = Buffer.alloc(Math.ceil(range.byteLength / 16) * 16);
      data.copy(bytes, 0, from, from + range.byteLength);
      range.byteOffset = size;
      kept.push(bytes);
      size += bytes.length;
    }
    return true;
  });
  json.bufferViews = views;
  for (const accessor of json.accessors)
    if (accessor.bufferView !== undefined) accessor.bufferView = places.get(accessor.bufferView);
  json.buffers[0].byteLength = size;
  const text = Buffer.from(JSON.stringify(json));
  const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const out = Buffer.alloc(20);
  out.write('glTF', 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(28 + head.length + size, 8);
  out.writeUInt32LE(head.length, 12);
  out.write('JSON', 16);
  const chunk = Buffer.alloc(8);
  chunk.writeUInt32LE(size, 0);
  chunk.write('BIN\0', 4);
  return { glb: Buffer.concat([out, head, chunk, ...kept]), pictures };
}
