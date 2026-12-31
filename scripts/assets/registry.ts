/**
 * Lists every file the game ships as art, what it is made from, and what it costs to draw.
 *
 *   npm run assets:registry          rewrite assets/registry.json
 *   npm run assets:registry check    fail if a file is missing, changed, unlicensed, or too big
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { propColliders } from '../../shared/world/campus';
import { FURNITURE } from '../../shared/world/furniture';
import type { Prop } from '../../shared/world/types';
import { ready } from './glb';

const ROOT = 'public/assets';
const OUTPUT = 'assets/registry.json';
/**
 * Kilobytes for one file, for everything that every visit needs, for vehicles, for what only rooms need, for one
 * person, and for all people together. Somebody's files are only fetched when that person comes into view.
 */
const LIMIT = {
  file: 3_200,
  all: 11_600,
  vehicles: 1_100,
  rooms: 2_400,
  person: 1_900,
  people: 72_000,
  texture: 4096,
};

type Licence = 'CC0-1.0' | 'MIT' | 'Apache-2.0' | 'project';
interface Origin {
  source: string;
  version: string;
  licence: Licence;
  script: string;
}

const pinned = JSON.parse(fs.readFileSync('scripts/assets/sources.json', 'utf8')) as Record<
  string,
  string
>;
const { version: release } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
  version: string;
};
const from = (name: string, licence: Licence, script: string): Origin => ({
  source: `npm:${name}`,
  version: pinned[name],
  licence,
  script,
});
const own = (script: string): Origin => ({
  source: 'OwlWorld',
  version: release.split('.')[0],
  licence: 'project',
  script,
});

const objects = JSON.parse(fs.readFileSync('scripts/assets/objects.json', 'utf8')) as object;

const photographs = Object.keys(
  JSON.parse(fs.readFileSync('scripts/assets/polyhaven.json', 'utf8')) as object,
);
const photograph = (asset: string): Origin => {
  if (!photographs.includes(asset)) throw new Error(`${asset} is not in polyhaven.json`);
  return {
    source: `https://polyhaven.com/a/${asset}`,
    version: 'sha256 in polyhaven.json',
    licence: 'CC0-1.0',
    script: 'photographs.py',
  };
};
/** Which Poly Haven photograph a surface was made from. */
const PHOTOGRAPHED: Record<string, string> = {
  clouds: 'kloofendal_48d_partly_cloudy_puresky',
  brick: 'red_brick',
  'brick-tan': 'brick_wall_09',
  asphalt: 'worn_asphalt',
};

/** Pictures drawn by our own script. The rest of the folder is adapted from Poly Haven. */
const DRAWN =
  /^(stone|panel|concrete|mulch|precast|siding|metal|shingle|screen|lattice|ceiling|vinyl|water)(_n)?\.webp$/;

/** The commit that people and their movements were taken from. */
const rocketbox = (script: string): Origin => ({
  source: 'https://github.com/microsoft/Microsoft-Rocketbox',
  version: '0943055db6ec570bcef9f2c8b41c9e5467c808f9',
  licence: 'MIT',
  script,
});

function originOf(file: string): Origin {
  const name = path.basename(file);
  if (file.startsWith('objects'))
    return {
      source: `https://polyhaven.com (${Object.keys(objects).join(', ')})`,
      version: 'sha256 in objects.json',
      licence: 'CC0-1.0',
      script: 'objects.py, objects.ts',
    };
  if (file.startsWith('furniture')) return from('fitout-assets', 'CC0-1.0', 'furniture.ts');
  if (file.startsWith('avatars/'))
    return rocketbox(name.endsWith('.jpg') ? 'portraits.ts' : 'avatars.ts');
  if (name === 'motion.bin') return rocketbox('motion.ts');
  if (file.startsWith('basis/'))
    return {
      source: 'https://github.com/BinomialLLC/basis_universal (from npm:three)',
      version: 'three 0.171.0',
      licence: 'Apache-2.0',
      script: 'basis.ts',
    };
  if (file.startsWith('sounds/'))
    return {
      source: 'https://opengameart.org (pages listed in sounds.py)',
      version: 'sha256 in sounds.py',
      licence: 'CC0-1.0',
      script: 'sounds.py',
    };
  if (name === 'cars.glb') return own('cars.py');
  if (name === 'trees.glb') return from('@dgreenheck/ez-tree', 'MIT', 'trees.ts');
  const picture = PHOTOGRAPHED[name.replace(/(_n)?\.webp$/, '')];
  if (picture) return photograph(picture);
  if (/^grass(_n)?\.webp$/.test(name)) return own('lawn.py');
  if (/^textures\/leaf-/.test(file)) return from('@dgreenheck/ez-tree', 'MIT', 'photographs.py');
  if (/^textures\/bark-/.test(file)) return from('@dgreenheck/ez-tree', 'MIT', 'textures.py');
  if (file.startsWith('textures/'))
    return DRAWN.test(name) ? own('textures.py') : from('fitout-assets', 'CC0-1.0', 'textures.py');
  if (name === 'props.glb' || name === 'manifest.json') return own('../build-assets.ts');
  if (name === 'menu.webp') return own('../acceptance.ts');
  throw new Error(`Nobody has said where ${file} comes from. Add it to originOf().`);
}

/** Width and height from the header of a WebP file. */
function pictureSize(data: Buffer): [number, number] {
  const kind = data.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
  if (kind === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
}

interface Model {
  id: string;
  /** Metres: width, height, depth. */
  size: [number, number, number];
  /** Triangles at each level of detail, finest first. */
  triangles: number[];
  materials: string[];
  collision: 'box' | 'circle' | 'none';
}

function collisionOf(id: string): Model['collision'] {
  const kind = id.replace(/^car-.*/, 'car').replace(/-\d$/, '');
  if (kind in FURNITURE) return FURNITURE[kind as keyof typeof FURNITURE].solid ? 'box' : 'none';
  const prop = { kind, x: 0, y: 0, z: 0, scale: 1, rotation: 0, tint: 0 } as unknown as Prop;
  const { circles, rings } = propColliders([prop]);
  return rings.length > 0 ? 'box' : circles.length > 0 ? 'circle' : 'none';
}

async function modelsOf(file: string): Promise<{ models: Model[]; pictures: string[] }> {
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const document = await io.read(path.join(ROOT, file));
  const models = new Map<string, Model>();
  const scene = document.getRoot().listScenes()[0];
  const nodes = scene.listChildren().sort((a, b) => a.getName().localeCompare(b.getName()));
  for (const node of nodes) {
    const person = file.startsWith('avatars/') ? `${path.basename(file, '.glb')}/` : '';
    const id =
      person +
      node.getName().replace(/(_LOD|-)\d$/, (level) => (person || level[0] === '_' ? '' : level));
    let triangles = 0;
    const materials = new Set<string>();
    node.traverse((child) => {
      for (const part of child.getMesh()?.listPrimitives() ?? []) {
        triangles += (part.getIndices()?.getCount() ?? 0) / 3;
        materials.add(part.getMaterial()?.getName() ?? '');
      }
    });
    const known = models.get(id);
    if (known) {
      known.triangles.push(triangles);
      continue;
    }
    const { min, max } = getBounds(node);
    // People are stored in whole steps of this size: see STEP in avatars.ts.
    const scale = person ? 1 / 16384 : 1;
    models.set(id, {
      id,
      size: [0, 1, 2].map(
        (i) => Math.round((max[i] - min[i]) * scale * 100) / 100,
      ) as Model['size'],
      triangles: [triangles],
      materials: [...materials].filter(Boolean).sort(),
      collision: collisionOf(id),
    });
  }
  const pictures = document
    .getRoot()
    .listTextures()
    .map((texture) => texture.getURI())
    .sort();
  return { models: [...models.values()], pictures };
}

await ready;
const files = fs
  .readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .map((name) => name.split(path.sep).join('/'))
  .filter((name) => fs.statSync(path.join(ROOT, name)).isFile())
  .sort();
const problems: string[] = [];
let total = 0;
let rooms = 0;
let vehicles = 0;
const people = new Map<string, number>();
const entries = [];
for (const file of files) {
  const data = fs.readFileSync(path.join(ROOT, file));
  const person = /^avatars\/([a-z]+-[a-z]+-\d+)/.exec(file)?.[1];
  if (person) people.set(person, (people.get(person) ?? 0) + data.length);
  else if (file.startsWith('objects')) rooms += data.length;
  else if (file === 'cars.glb') vehicles += data.length;
  else total += data.length;
  if (data.length > LIMIT.file * 1024) problems.push(`${file} is over ${LIMIT.file} KB.`);
  const texture = file.endsWith('.webp') ? pictureSize(data) : undefined;
  if (texture && Math.max(...texture) > LIMIT.texture)
    problems.push(`${file} is wider than ${LIMIT.texture} pixels.`);
  const { models, pictures } = file.endsWith('.glb')
    ? await modelsOf(file)
    : { models: undefined, pictures: [] };
  for (const picture of pictures)
    if (!files.includes(picture)) problems.push(`${file} needs ${picture}, which is missing.`);
  for (const model of models ?? [])
    if (model.triangles.some((count, i) => i > 0 && count >= model.triangles[i - 1]))
      problems.push(`${model.id} does not get lighter with distance.`);
  entries.push({
    id: file.replace(/\.[a-z]+$/, ''),
    file,
    ...originOf(file),
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
    ...(texture ? { texture } : {}),
    ...(models ? { models } : {}),
    ...(pictures.length > 0 ? { dependencies: pictures } : {}),
  });
}
if (total > LIMIT.all * 1024) problems.push(`All files together are over ${LIMIT.all} KB.`);
if (vehicles > LIMIT.vehicles * 1024) problems.push(`Vehicles are over ${LIMIT.vehicles} KB.`);
if (rooms > LIMIT.rooms * 1024) problems.push(`Objects are over ${LIMIT.rooms} KB.`);
let crowd = 0;
for (const [person, bytes] of people) {
  crowd += bytes;
  if (bytes > LIMIT.person * 1024) problems.push(`${person} is over ${LIMIT.person} KB.`);
}
if (crowd > LIMIT.people * 1024) problems.push(`People are over ${LIMIT.people} KB.`);
const text = `${JSON.stringify({ $comment: 'Written by npm run assets:registry.', files: entries }, null, 1)}\n`;
if (process.argv.includes('check')) {
  if (!fs.existsSync(OUTPUT) || fs.readFileSync(OUTPUT, 'utf8') !== text)
    problems.push(`${OUTPUT} is out of date. Run npm run assets:registry.`);
} else fs.writeFileSync(OUTPUT, text);
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log(
  `${entries.length} files, ${((total + vehicles + rooms + crowd) / 1024).toFixed(0)} KB, all accounted for`,
);
