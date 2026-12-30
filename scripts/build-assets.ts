/**
 * Asset pipeline: props authored in assets/props.ts -> one compressed GLB with two detail levels.
 *
 *   npm run assets          rebuild public/assets/props.glb and its manifest
 *   npm run assets:check    fail if the committed file is stale or over budget
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { BufferGeometry } from 'three';
import { PROP_MODELS } from '../assets/props';
import { addPrimitive, createDocument, extentOf, ready, writeGlb } from './assets/glb';

const OUTPUT = path.resolve('public/assets/props.glb');
const MANIFEST = path.resolve('public/assets/manifest.json');
const BUDGET = { bytes: 400_000, trianglesPerProp: 3_200 };

await ready;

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

const document = createDocument();
const scene = document.createScene('props');
const materials = Object.fromEntries(
  ['main', 'tint', 'glow', 'glass'].map((name) => [name, document.createMaterial(name)]),
);

const manifest: Record<string, { triangles: [number, number] }> = {};
for (const [name, model] of Object.entries(PROP_MODELS)) {
  const parts = Object.entries(model).map(([material, builder]) => ({
    material,
    level: weld(builder.build()),
  }));
  const extent = extentOf(parts.map(({ level }) => level));
  const counts: number[] = [];
  for (const [detail, ratio] of [
    [0, 1],
    [1, 0.3],
  ]) {
    const mesh = document.createMesh(`${name}_LOD${detail}`);
    counts.push(
      parts.reduce(
        (sum, { material, level }) =>
          sum +
          addPrimitive(
            document,
            mesh,
            ratio === 1 ? level : simplify(level, ratio),
            materials[material],
            extent,
          ),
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

const glb = await writeGlb(document);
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
