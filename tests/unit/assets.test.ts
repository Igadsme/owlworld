import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface Entry {
  file: string;
  source: string;
  version: string;
  licence: string;
  bytes: number;
  sha256: string;
  models?: { id: string; triangles: number[]; size: number[] }[];
}
const { files } = JSON.parse(fs.readFileSync('assets/registry.json', 'utf8')) as { files: Entry[] };
const ROOT = 'public/assets';

describe('asset registry', () => {
  it('knows every shipped file, unchanged, with a licence we may use', () => {
    const shipped = fs
      .readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
      .filter((name) => fs.statSync(path.join(ROOT, name)).isFile())
      .map((name) => name.split(path.sep).join('/'))
      .sort();
    expect(files.map(({ file }) => file)).toEqual(shipped);
    for (const entry of files) {
      const data = fs.readFileSync(path.join(ROOT, entry.file));
      expect(createHash('sha256').update(data).digest('hex'), entry.file).toBe(entry.sha256);
      expect(['CC0-1.0', 'MIT', 'Apache-2.0', 'project']).toContain(entry.licence);
      expect(entry.source && entry.version, entry.file).toBeTruthy();
    }
  });

  it('has models at believable sizes that get lighter with distance', () => {
    const models = files.flatMap((entry) => entry.models ?? []);
    expect(models.length).toBeGreaterThan(30);
    for (const { id, triangles, size } of models) {
      // Steering wheels and doors are apart on the near car only: further away the windows are opaque.
      if (/^car-(steering|.*-door-..)$/.test(id)) expect(triangles).toHaveLength(1);
      else {
        expect(triangles.length, id).toBeGreaterThan(1);
        expect(triangles[1], id).toBeLessThan(triangles[0]);
      }
      expect(Math.max(...size), id).toBeLessThan(25);
      expect(Math.max(...size), id).toBeGreaterThan(0.1);
    }
  });
});
