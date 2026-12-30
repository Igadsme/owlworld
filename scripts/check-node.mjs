// Runs before the commands that start or build the game. Old Node versions fail in confusing ways,
// so this file sticks to syntax and modules they understand.
import { readFileSync } from 'node:fs';

const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const needed = engines.node.replace('>=', '');
const parts = (version) => version.split('.').map(Number);
const [major, minor] = parts(process.versions.node);
const [neededMajor, neededMinor] = parts(needed);
if (major < neededMajor || (major === neededMajor && minor < neededMinor)) {
  console.error(
    `\nOwlWorld needs Node.js ${needed} or newer. This terminal is using ${process.versions.node}.\n` +
      'Install the current version from https://nodejs.org, open a new terminal, run `npm ci`,\n' +
      'and try again.\n',
  );
  process.exit(1);
}
