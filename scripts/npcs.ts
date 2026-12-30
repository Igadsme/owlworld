/**
 * Works out everyone's day and every walk in it, and writes shared/npc/data/roster.json.
 *
 *   npm run npcs            write the file
 *   npm run npcs -- --check fail if the file no longer matches the campus, rooms, and schedules
 */
import fs from 'node:fs';
import { buildRoster } from '../shared/npc/walks';

const FILE = 'shared/npc/data/roster.json';
const text = JSON.stringify(buildRoster());
if (process.argv.includes('--check')) {
  if (fs.readFileSync(FILE, 'utf8') !== text) {
    console.error(`${FILE} is stale. Run: npm run npcs`);
    process.exit(1);
  }
} else {
  fs.mkdirSync('shared/npc/data', { recursive: true });
  fs.writeFileSync(FILE, text);
}
console.log(`${FILE} ${(text.length / 1024).toFixed(0)} KB`);
