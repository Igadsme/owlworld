// Follows the steps in the README on what is already installed and built: `npm run server`, with no
// settings, must serve a game that can be played.
// Then the same with `--lan`, which lets other computers in over HTTPS.
//   npm run build && npm run verify:start
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import https from 'node:https';

const ORIGIN = 'http://localhost:8787';
const env = { ...process.env };
for (const name of ['STATIC_DIR', 'PUBLIC_URL', 'ALLOWED_ORIGINS', 'PORT', 'HOST', 'NODE_ENV'])
  delete env[name];
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};

/** Starts `npm run server`, hands over what it printed once it is ready, and stops it again. */
async function withServer(args, visit) {
  const server = spawn('npm', ['run', 'server', ...args], { env, detached: true });
  let output = '';
  for (const stream of [server.stdout, server.stderr])
    stream.on('data', (chunk) => (output += chunk.toString()));
  let ended = false;
  const exit = new Promise((resolve) => server.once('exit', resolve)).then(() => (ended = true));
  try {
    for (let tries = 0; ; tries += 1) {
      // Waiting for our own server's word, so that another one on this port cannot answer for it.
      expect(!ended && tries < 120, `the server did not start:\n${output}`);
      if (output.includes('"msg":"ready"')) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    await visit(output);
  } finally {
    if (!ended) process.kill(-server.pid, 'SIGTERM');
    await exit;
  }
}

try {
  await withServer([], async () => {
    const page = await fetch(ORIGIN);
    const html = await page.text();
    expect(page.ok && html.includes('<div id="root">'), `the page is ${page.status}: ${html}`);
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script && (await fetch(ORIGIN + script)).ok, 'the page has no working script');
    for (const origin of [ORIGIN, 'http://127.0.0.1:8787']) {
      const login = await fetch(`${origin}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email: 'nobody@example.test', password: 'not-a-real-password' }),
      });
      expect(login.status === 401, `signing in from ${origin} answered ${login.status}`);
    }
    console.log(`PASS  npm run server serves the game at ${ORIGIN}`);
  });
  await withServer(['--', '--lan'], async (output) => {
    const address = /https:\/\/([\d.]+):8787/.exec(output)?.[1];
    expect(address, `no network address was announced:\n${output}`);
    const page = await new Promise((resolve, reject) => {
      https
        .get(
          `https://${address}:8787/`,
          { ca: readFileSync(`.data/lan/${address}.crt`), agent: false },
          resolve,
        )
        .on('error', reject);
    });
    page.resume();
    expect(page.statusCode === 200, `the page is ${page.statusCode}`);
    expect(
      !page.headers['strict-transport-security'],
      'a home-made certificate must not be pinned',
    );
    console.log('PASS  npm run server -- --lan serves it to the network over HTTPS');
  });
} catch (error) {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
}
