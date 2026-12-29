// Bundles the server and its dependencies into one file, so the runtime image needs no node_modules.
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['server/src/main.ts'],
  outfile: 'server/dist/main.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: 'linked',
  metafile: true,
  legalComments: 'external',
  // The embedded database is for development only, and pg-native is an optional speed-up.
  external: ['@electric-sql/pglite', 'drizzle-orm/pglite', 'pg-native'],
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});
const [size] = Object.entries(result.metafile.outputs)
  .filter(([file]) => file.endsWith('main.js'))
  .map(([, output]) => output.bytes);
console.log(`server/dist/main.js ${(size / 1024).toFixed(0)} kB`);
