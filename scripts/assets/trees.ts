/**
 * Grows the trees and shrubs in public/assets/trees.glb.
 *
 *   npm run assets:trees
 *
 * EZ-Tree (MIT) grows the branches and leaves from a seed. This script chooses settings that look
 * like the species planted around Atlanta, then thins the result into two detail levels, rounds the
 * leaf shading over the crown, and darkens the inside of it. The client draws distant trees as flat
 * pictures that it takes of these models when it starts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { BufferGeometry, Mesh } from 'three';
import { addPrimitive, createDocument, extentOf, ready, writeGlb, type MeshData } from './glb';

interface Options {
  type: 'deciduous' | 'evergreen';
  seed: number;
  branch: {
    levels: number;
    angle: Record<number, number>;
    children: Record<number, number>;
    force: { strength: number };
    gnarliness: Record<number, number>;
    length: Record<number, number>;
    radius: Record<number, number>;
    sections: Record<number, number>;
    segments: Record<number, number>;
    start: Record<number, number>;
    taper: Record<number, number>;
  };
  leaves: { count: number; start: number; size: number; sizeVariance: number; angle: number };
}
interface EzTree {
  options: Options;
  branchesMesh: Mesh;
  leavesMesh: Mesh;
  loadPreset: (name: string) => void;
  generate: () => void;
}

// The generator loads its own textures through the page; only its shapes are wanted here.
Object.assign(globalThis, {
  document: {
    createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {} }),
  },
});
const { Tree } = (await import(
  path.resolve('.cache/assets/@dgreenheck__ez-tree/package/build/ez-tree.es.js')
)) as { Tree: new () => EzTree };
await ready;

interface Species {
  preset: string;
  /** Metres to the top of the crown. */
  height: number;
  bark: 'oak' | 'pine';
  leaf: 'oak' | 'ash' | 'pine';
  seeds: number[];
  /** Leaf cards kept up close and further away. */
  leaves: [number, number];
  branches: [number, number];
  adjust?: (options: Options) => void;
}

const SPECIES: Record<string, Species> = {
  'tree-oak': {
    preset: 'Oak Medium',
    height: 12,
    bark: 'oak',
    leaf: 'oak',
    seeds: [35729, 1204],
    leaves: [3200, 620],
    branches: [1700, 280],
    adjust: ({ branch, leaves }) => {
      branch.start[1] = 0.36;
      branch.children[0] = 8;
      branch.children[1] = 5;
      leaves.start = 0.05;
      leaves.size = 1.5;
      leaves.count = Math.max(leaves.count, 40);
    },
  },
  'tree-maple': {
    preset: 'Ash Small',
    height: 9.5,
    bark: 'oak',
    leaf: 'oak',
    seeds: [30895, 4117],
    leaves: [2900, 580],
    branches: [1300, 220],
    adjust: ({ branch, leaves }) => {
      branch.start[1] = 0.26;
      branch.children[0] = 12;
      leaves.size = 1.4;
      leaves.count = Math.max(leaves.count, 44);
    },
  },
  'tree-myrtle': {
    preset: 'Bush 2',
    height: 4.6,
    bark: 'oak',
    leaf: 'ash',
    seeds: [5517],
    leaves: [1100, 280],
    branches: [900, 160],
    adjust: ({ branch, leaves }) => {
      branch.angle[1] = 20;
      leaves.count = 44;
      leaves.size = 1.4;
    },
  },
  // Loblolly pine: a long bare trunk with the crown held high.
  'tree-pine': {
    preset: 'Pine Medium',
    height: 19,
    bark: 'pine',
    leaf: 'pine',
    seeds: [13977, 402],
    leaves: [2600, 540],
    branches: [1300, 190],
    adjust: (options) => {
      const { branch, leaves } = options;
      // The generator's evergreens are cones, which loblollies stop being as they grow up.
      options.type = 'deciduous';
      branch.levels = 2;
      branch.start[1] = 0.52;
      branch.children[0] = 24;
      branch.children[1] = 4;
      branch.angle[1] = 68;
      branch.angle[2] = 42;
      branch.length[1] = 15;
      branch.length[2] = 7;
      branch.gnarliness[0] = 0.02;
      branch.gnarliness[1] = 0.12;
      branch.radius[0] = 0.8;
      branch.taper[0] = 0.66;
      leaves.count = 22;
      leaves.size = 2.5;
      leaves.sizeVariance = 0.4;
      leaves.start = 0.35;
    },
  },
  bush: {
    preset: 'Bush 1',
    height: 1.25,
    bark: 'oak',
    leaf: 'ash',
    seeds: [45590],
    leaves: [420, 120],
    branches: [160, 60],
    adjust: ({ leaves }) => {
      leaves.count = 24;
      leaves.size = 3.4;
    },
  },
};

const read = (geometry: BufferGeometry): MeshData => ({
  indices: Uint32Array.from(geometry.index?.array ?? []),
  position: Float32Array.from(geometry.attributes.position.array),
  normal: Float32Array.from(geometry.attributes.normal.array),
  uv: Float32Array.from(geometry.attributes.uv.array),
});

/** Leaves come as pairs of crossed quads: eight vertices, four triangles. */
const CARD = 8;

function thin(data: MeshData, keep: number, centre: [number, number, number], reach: number) {
  const total = data.position.length / 3 / CARD;
  const count = Math.min(total, keep);
  const grow = Math.min(2.1, Math.sqrt(total / count) * 0.92);
  const position = new Float32Array(count * CARD * 3);
  const normal = new Float32Array(count * CARD * 3);
  const color = new Float32Array(count * CARD * 3);
  const uv = new Float32Array(count * CARD * 2);
  const indices = new Uint32Array(count * 12);
  for (let n = 0; n < count; n += 1) {
    // A stride that shares no factor with the total spreads the kept cards over the crown.
    const from = Math.floor(((n + 0.5) * total) / count) * CARD;
    const root = [0, 0, 0];
    for (let v = 0; v < CARD; v += 1)
      for (let axis = 0; axis < 3; axis += 1)
        root[axis] += data.position[(from + v) * 3 + axis] / CARD;
    const out = root.map((value, axis) => value - centre[axis]);
    const depth = Math.min(1, Math.hypot(...out) / reach);
    // Sprays differ, and those deep inside or low down stand in the shade of the rest.
    const own = 0.8 + 0.4 * ((n * 0.7548776662) % 1);
    const shade = Math.min(1, (0.36 + 0.5 * depth ** 1.8 + (out[1] / reach) * 0.16) * own * 1.12);
    for (let v = 0; v < CARD; v += 1) {
      const to = n * CARD + v;
      const at = [0, 1, 2].map((axis) => {
        const value = data.position[(from + v) * 3 + axis];
        return root[axis] + (value - root[axis]) * grow;
      });
      position.set(at, to * 3);
      // Mostly the outward direction of the crown, so it is lit as one soft volume.
      const n3 = at.map(
        (value, axis) =>
          ((value - centre[axis]) / reach) * 1.5 + data.normal[(from + v) * 3 + axis] * 0.7,
      );
      n3[1] += 0.3;
      const length = Math.hypot(...n3) || 1;
      normal.set(
        n3.map((value) => value / length),
        to * 3,
      );
      color.set([shade, shade, shade], to * 3);
      uv.set(data.uv?.subarray((from + v) * 2, (from + v) * 2 + 2) ?? [0, 0], to * 2);
    }
    for (let i = 0; i < 12; i += 1)
      // Every card is wound like the first. The generator's own list wraps round at 65536.
      indices[n * 12 + i] = data.indices[i] + n * CARD;
  }
  return { indices, position, normal, color, uv };
}

/**
 * Lays bark along every limb in metres. The generator only marks rings as odd and even, which is
 * lost as soon as rings are merged.
 */
function wrapBark(data: MeshData): MeshData {
  const { position, indices } = data;
  const uv = Float32Array.from(data.uv ?? []);
  const total = uv.length / 2;
  // A ring runs around the limb from u = 0 to u = 1.
  const starts: number[] = [];
  for (let i = 0; i < total; i += 1) if (i === 0 || uv[i * 2] < uv[(i - 1) * 2]) starts.push(i);
  starts.push(total);
  const ringOf = new Uint32Array(total);
  for (let r = 0; r + 1 < starts.length; r += 1) ringOf.fill(r, starts[r], starts[r + 1]);
  const joined = new Set<number>();
  for (let i = 0; i < indices.length; i += 3) {
    const rings = [0, 1, 2].map((k) => ringOf[indices[i + k]]);
    if (Math.max(...rings) !== Math.min(...rings)) joined.add(Math.max(...rings));
  }
  const at = (i: number): number[] => [...position.subarray(i * 3, i * 3 + 3)];
  const away = (a: number[], b: number[]): number =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let [along, turns, before] = [0, 1, [0, 0, 0]];
  for (let r = 0; r + 1 < starts.length; r += 1) {
    const [from, to] = [starts[r], starts[r + 1]];
    const middle = [0, 1, 2].map((axis) => {
      let sum = 0;
      for (let i = from; i < to - 1; i += 1) sum += position[i * 3 + axis];
      return sum / Math.max(1, to - 1 - from);
    });
    if (joined.has(r)) along += away(middle, before);
    else {
      along = 0;
      turns = Math.max(1, Math.round((away(at(from), middle) * Math.PI * 2) / 0.8));
    }
    before = middle;
    for (let i = from; i < to; i += 1) {
      uv[i * 2] *= turns;
      uv[i * 2 + 1] = along * 0.8;
    }
  }
  return { ...data, uv };
}

function prune(data: MeshData, triangles: number): MeshData {
  if (data.indices.length / 3 <= triangles) return data;
  let [indices] = MeshoptSimplifier.simplifyWithAttributes(
    data.indices,
    data.position,
    3,
    data.uv ?? new Float32Array(0),
    2,
    [0.02, 0.02],
    null,
    triangles * 3,
    0.05,
  );
  if (indices.length > triangles * 3 * 1.4)
    [indices] = MeshoptSimplifier.simplifySloppy(
      data.indices,
      data.position,
      3,
      null,
      triangles * 3,
      0.1,
    );
  return { ...data, indices };
}

const document = createDocument();
const scene = document.createScene('trees');
const materials = new Map(
  ['bark-oak', 'bark-pine', 'leaf-oak', 'leaf-ash', 'leaf-pine'].map((name) => [
    name,
    document.createMaterial(name),
  ]),
);
const material = (name: string) => {
  const found = materials.get(name);
  if (!found) throw new Error(`No material ${name}`);
  return found;
};

for (const [name, species] of Object.entries(SPECIES))
  species.seeds.forEach((seed, variant) => {
    const tree = new Tree();
    tree.loadPreset(species.preset);
    species.adjust?.(tree.options);
    tree.options.seed = seed;
    tree.generate();
    const branches = read(tree.branchesMesh.geometry);
    const leaves = read(tree.leavesMesh.geometry);
    let top = 0;
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < leaves.position.length; i += 1) {
      low[i % 3] = Math.min(low[i % 3], leaves.position[i]);
      high[i % 3] = Math.max(high[i % 3], leaves.position[i]);
      if (i % 3 === 1) top = Math.max(top, leaves.position[i]);
    }
    const scale = species.height / top;
    for (const data of [branches, leaves])
      for (let i = 0; i < data.position.length; i += 1) data.position[i] *= scale;
    const centre = low.map((value, axis) => ((value + high[axis]) / 2) * scale);
    centre[1] = (low[1] * 0.6 + high[1] * 0.4) * scale;
    const reach = (Math.max(...high.map((value, axis) => value - low[axis])) / 2) * scale;
    const limbs = wrapBark(branches);
    for (const level of [0, 1]) {
      const wood = prune(limbs, species.branches[level]);
      const crown = thin(leaves, species.leaves[level], centre as [number, number, number], reach);
      const extent = extentOf([wood, crown]);
      const node = `${name}-${variant}_LOD${level}`;
      const mesh = document.createMesh(node);
      const count =
        addPrimitive(document, mesh, wood, material(`bark-${species.bark}`), extent) +
        addPrimitive(document, mesh, crown, material(`leaf-${species.leaf}`), extent);
      scene.addChild(document.createNode(node).setMesh(mesh).setScale([extent, extent, extent]));
      console.log(node, count, 'triangles', (reach * 2).toFixed(1), 'm across');
    }
  });

const glb = await writeGlb(document);
fs.writeFileSync('public/assets/trees.glb', glb);
console.log(`trees.glb ${(glb.byteLength / 1024).toFixed(0)} KB`);
