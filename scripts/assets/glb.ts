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
