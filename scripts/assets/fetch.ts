/**
 * Downloads the third-party asset packages named in sources.json into .cache/assets.
 *
 *   npm run assets:fetch
 *
 * The packages are only needed to rebuild the files in public/assets, never to run the game.
 * Licences and authors are recorded in docs/ASSET_LICENSES.md.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.resolve('scripts/assets');
const CACHE = path.resolve('.cache/assets');
const LOCK = path.join(HERE, 'integrity.json');
const sources = JSON.parse(fs.readFileSync(path.join(HERE, 'sources.json'), 'utf8')) as Record<
  string,
  string
>;
const known = (fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : {}) as Record<
  string,
  string
>;

for (const [name, version] of Object.entries(sources)) {
  const id = `${name}@${version}`;
  const target = path.join(CACHE, name.replace('/', '__'));
  if (fs.existsSync(path.join(target, 'package/package.json'))) {
    console.log(`${id} is already here`);
    continue;
  }
  const file = `${name.split('/').pop()}-${version}.tgz`;
  const response = await fetch(`https://registry.npmjs.org/${name}/-/${file}`);
  if (!response.ok) throw new Error(`${id}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (known[id] && known[id] !== integrity) throw new Error(`${id} does not match its checksum`);
  known[id] = integrity;
  fs.mkdirSync(target, { recursive: true });
  const archive = path.join(target, 'package.tgz');
  fs.writeFileSync(archive, bytes);
  execFileSync('tar', ['xzf', archive, '-C', target]);
  fs.rmSync(archive);
  console.log(`${id} ${(bytes.length / 1e6).toFixed(1)} MB`);
}
fs.writeFileSync(LOCK, `${JSON.stringify(known, null, 2)}\n`);
