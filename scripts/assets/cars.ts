/**
 * Packs the cars that scripts/assets/cars.py models into public/assets/cars.glb.
 *
 *   npm run assets:cars     model them in Blender, then pack them
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addPrimitive, createDocument, extentOf, ready, writeGlb, type MeshData } from './glb';

const OUTPUT = path.resolve('public/assets/cars.glb');
/** Triangles of a whole car with its four wheels, at each level of detail. */
const BUDGET = [36_000, 7_500];

type Dump = Record<string, Record<string, { position: number[]; normal: number[] }>>;

function weld({ position, normal }: { position: number[]; normal: number[] }): MeshData {
  const seen = new Map<string, number>();
  const out = { position: [] as number[], normal: [] as number[] };
  const indices: number[] = [];
  for (let i = 0; i < position.length; i += 3) {
    const place = position.slice(i, i + 3);
    const facing = normal.slice(i, i + 3);
    const key = [
      ...place.map((v) => v.toFixed(4)),
      ...facing.map((v) => Math.round(v * 40)),
    ].join();
    let at = seen.get(key);
    if (at === undefined) {
      at = seen.size;
      seen.set(key, at);
      out.position.push(...place);
      out.normal.push(...facing);
    }
    indices.push(at);
  }
  return {
    indices: new Uint32Array(indices),
    position: new Float32Array(out.position),
    normal: new Float32Array(out.normal),
  };
}

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cars-'));
const file = path.join(folder, 'cars.json');
execFileSync(process.env.PYTHON ?? 'python3', ['scripts/assets/cars.py', '--out', file], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
const dump = JSON.parse(fs.readFileSync(file, 'utf8')) as Dump;
fs.rmSync(folder, { recursive: true });

await ready;
const document = createDocument();
const scene = document.createScene();
const materials = new Map(
  [...new Set(Object.values(dump).flatMap((parts) => Object.keys(parts)))].map((name) => [
    name,
    document.createMaterial(name),
  ]),
);
const count = new Map<string, number>();
for (const [name, source] of Object.entries(dump)) {
  const parts = Object.entries(source).map(([part, data]) => ({ part, data: weld(data) }));
  const extent = extentOf(parts.map(({ data }) => data));
  const mesh = document.createMesh(name);
  let triangles = 0;
  for (const { part, data } of parts)
    triangles += addPrimitive(document, mesh, data, materials.get(part)!, extent);
  count.set(name, triangles);
  scene.addChild(
    document.createNode(`car-${name}`).setMesh(mesh).setScale([extent, extent, extent]),
  );
}
for (const kind of ['sedan', 'suv', 'pickup'])
  BUDGET.forEach((limit, level) => {
    const body = [...count].filter(
      ([name]) => name === `${kind}_LOD${level}` || (!level && name.startsWith(`${kind}-door`)),
    );
    const all =
      body.reduce((sum, [, triangles]) => sum + triangles, 0) +
      4 * count.get(`${kind}-wheel_LOD${level}`)!;
    if (all > limit) throw new Error(`The ${kind} has ${all} triangles at level ${level}.`);
    console.log(`${kind}, level ${level}: ${all} triangles`);
  });
const glb = await writeGlb(document);
fs.writeFileSync(OUTPUT, glb);
console.log(`${OUTPUT}: ${(glb.length / 1024).toFixed(0)} KB`);
