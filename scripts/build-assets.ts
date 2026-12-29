/**
 * Asset pipeline: props authored in assets/props.ts -> one compressed GLB with two detail levels.
 *
 *   npm run assets          rebuild public/assets/props.glb and its manifest
 *   npm run assets:check    fail if the committed file is stale or over budget
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO, type Mesh } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import type { BufferGeometry } from 'three';
import { PROP_MODELS } from '../assets/props';

const OUTPUT = path.resolve('public/assets/props.glb');
const MANIFEST = path.resolve('public/assets/manifest.json');
const BUDGET = { bytes: 400_000, trianglesPerProp: 2_600 };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);

interface Level {
  indices: Uint32Array;
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
}

/** Merges identical vertices so simplification can cross primitive seams. */
function weld(geometry: BufferGeometry): Level {
  const position = geometry.attributes.position.array as Float32Array;
  const normal = geometry.attributes.normal.array as Float32Array;
  const color = geometry.attributes.color.array as Float32Array;
  const seen = new Map<string, number>();
  const remap: number[] = [];
  const out = { position: [] as number[], normal: [] as number[], color: [] as number[] };
  for (let i = 0; i < position.length / 3; i += 1) {
    const key = [position, normal, color]
      .map((source) => [0, 1, 2].map((axis) => source[i * 3 + axis].toFixed(3)).join())
      .join('|');
    let target = seen.get(key);
    if (target === undefined) {
      target = seen.size;
      seen.set(key, target);
      for (let axis = 0; axis < 3; axis += 1) {
        out.position.push(position[i * 3 + axis]);
        out.normal.push(normal[i * 3 + axis]);
        out.color.push(color[i * 3 + axis]);
      }
    }
    remap.push(target);
  }
  const source = geometry.index?.array ?? [];
  return {
    indices: Uint32Array.from(source, (index) => remap[index]),
    position: new Float32Array(out.position),
    normal: new Float32Array(out.normal),
    color: new Float32Array(out.color),
  };
}

function simplify(level: Level, ratio: number): Level {
  const target = Math.floor((level.indices.length * ratio) / 3) * 3;
  const [indices] = MeshoptSimplifier.simplifySloppy(
    level.indices,
    level.position,
    3,
    null,
    Math.max(36, target),
    0.12,
  );
  return { ...level, indices: indices.length >= 36 ? indices : level.indices };
}

/** Drops unreferenced vertices and orders the rest for the vertex cache. */
function compact(level: Level): Level {
  const indices = new Uint32Array(level.indices);
  const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
  const move = (source: Float32Array): Float32Array => {
    const result = new Float32Array(unique * 3);
    remap.forEach((target, i) => {
      if (target !== 0xffffffff) result.set(source.subarray(i * 3, i * 3 + 3), target * 3);
    });
    return result;
  };
  return {
    indices,
    position: move(level.position),
    normal: move(level.normal),
    color: move(level.color),
  };
}

const document = new Document();
document.createExtension(KHRMeshQuantization).setRequired(true);
document
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
const buffer = document.createBuffer();
const scene = document.createScene('props');
const materials = Object.fromEntries(
  ['main', 'tint', 'glow'].map((name) => [name, document.createMaterial(name)]),
);

/** Positions become 16-bit integers under a uniform node scale; normals and colours, 8-bit. */
function addPrimitive(mesh: Mesh, level: Level, material: string, extent: number): number {
  const { position, normal, color, indices } = compact(level);
  const pad = (
    source: Float32Array,
    map: (value: number) => number,
    Kind: typeof Int8Array | typeof Uint8Array,
  ) => {
    const result = new Kind((source.length / 3) * 4);
    for (let i = 0; i < source.length / 3; i += 1) {
      for (let axis = 0; axis < 3; axis += 1) result[i * 4 + axis] = map(source[i * 3 + axis]);
      if (Kind === Uint8Array) result[i * 4 + 3] = 255;
    }
    return result;
  };
  const primitive = document
    .createPrimitive()
    .setMaterial(materials[material])
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array(indices))
        .setBuffer(buffer),
    )
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setNormalized(true)
        .setArray(Int16Array.from(position, (value) => Math.round((value / extent) * 32767)))
        .setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      document
        .createAccessor()
        .setType('VEC3')
        .setNormalized(true)
        .setArray(Int8Array.from(normal, (value) => Math.round(value * 127)))
        .setBuffer(buffer),
    )
    .setAttribute(
      'COLOR_0',
      document
        .createAccessor()
        .setType('VEC4')
        .setNormalized(true)
        .setArray(pad(color, (value) => Math.round(Math.min(1, value) * 255), Uint8Array))
        .setBuffer(buffer),
    );
  mesh.addPrimitive(primitive);
  return indices.length / 3;
}

const manifest: Record<string, { triangles: [number, number] }> = {};
for (const [name, model] of Object.entries(PROP_MODELS)) {
  const parts = Object.entries(model).map(([material, builder]) => ({
    material,
    level: weld(builder.build()),
  }));
  const extent = Math.max(
    ...parts.map(({ level }) => level.position.reduce((m, v) => Math.max(m, Math.abs(v)), 0)),
  );
  const counts: number[] = [];
  for (const [detail, ratio] of [
    [0, 1],
    [1, 0.3],
  ]) {
    const mesh = document.createMesh(`${name}_LOD${detail}`);
    counts.push(
      parts.reduce(
        (sum, { material, level }) =>
          sum + addPrimitive(mesh, ratio === 1 ? level : simplify(level, ratio), material, extent),
        0,
      ),
    );
    scene.addChild(
      document.createNode(`${name}_LOD${detail}`).setMesh(mesh).setScale([extent, extent, extent]),
    );
  }
  if (counts[0] > BUDGET.trianglesPerProp)
    throw new Error(`${name} has ${counts[0]} triangles; the budget is ${BUDGET.trianglesPerProp}`);
  manifest[name] = { triangles: [counts[0], counts[1]] };
}

const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const glb = await io.writeBinary(document);
if (glb.byteLength > BUDGET.bytes)
  throw new Error(`props.glb is ${glb.byteLength} bytes; the budget is ${BUDGET.bytes}`);
const sha256 = createHash('sha256').update(glb).digest('hex');
const json = `${JSON.stringify({ file: 'props.glb', bytes: glb.byteLength, sha256, props: manifest }, null, 2)}\n`;

if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUTPUT)
    ? createHash('sha256').update(fs.readFileSync(OUTPUT)).digest('hex')
    : 'missing';
  if (current !== sha256) {
    console.error('public/assets/props.glb is out of date. Run: npm run assets');
    process.exit(1);
  }
} else {
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, glb);
  fs.writeFileSync(MANIFEST, json);
}
const total = Object.values(manifest).reduce((sum, prop) => sum + prop.triangles[0], 0);
console.log(
  `${Object.keys(manifest).length} props, ${total} triangles, ${(glb.byteLength / 1024).toFixed(0)} KB`,
);
