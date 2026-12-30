// Follows the steps in the README on what is already installed and built: `npm run server`, with no
// settings, must serve a game that can be played.
//   npm run build && npm run verify:start
import { spawn } from 'node:child_process';

const ORIGIN = 'http://localhost:8787';
const env = { ...process.env };
for (const name of ['STATIC_DIR', 'PUBLIC_URL', 'ALLOWED_ORIGINS', 'PORT', 'HOST', 'NODE_ENV'])
  delete env[name];
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};

const server = spawn('npm', ['run', 'server'], { env, detached: true });
let output = '';
for (const stream of [server.stdout, server.stderr])
  stream.on('data', (chunk) => (output += chunk.toString()));
let ended = false;
server.once('exit', () => (ended = true));

try {
  for (let tries = 0; ; tries += 1) {
    // Waiting for our own server's word, so that another one on this port cannot answer for it.
    expect(!ended && tries < 120, `the server did not start:\n${output}`);
    if (output.includes('"msg":"ready"')) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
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
} catch (error) {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
} finally {
  if (!ended) process.kill(-server.pid, 'SIGTERM');
}
