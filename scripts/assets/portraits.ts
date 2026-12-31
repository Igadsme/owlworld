/**
 * Photographs every face and every outfit for the character editor.
 *
 *   npm run assets:portraits
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { DEFAULT_APPEARANCE, KEEPS } from '../../shared/core/appearance';
import { PERSON_IDS } from '../../shared/core/people';

for (const [name, view, cell] of [
  ['faces', 'portrait', [132, 132]],
  ['outfits', 'outfit', [120, 210]],
] as const) {
  const sheet = `.cache/${name}.json`;
  const figures = PERSON_IDS.map((id) => ({
    look: { ...DEFAULT_APPEARANCE, person: id, outfit: id, keep: KEEPS, back: 'none' },
    view,
    yaw: 0.22,
    seconds: 0.5,
  }));
  fs.writeFileSync(sheet, JSON.stringify({ figures, columns: 11, cell, still: true }));
  execFileSync('npx', ['tsx', 'scripts/studio.ts', `public/assets/avatars/${name}.jpg`, sheet], {
    stdio: 'inherit',
  });
}
