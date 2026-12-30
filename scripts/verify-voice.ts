// Two browsers talk with every packet forced through a real coturn relay, set up as in
// deploy/compose.yml: the server signs the credentials, and the browsers may use no other route.
//   npm run build:e2e && npm run verify:voice
// Needs `turnserver` (Debian and Ubuntu: coturn; macOS: brew install coturn).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4175;
const TURN_PORT = 34780;
const SECRET = 'verify-voice-throwaway-secret';
process.env.E2E_ORIGIN = `http://127.0.0.1:${PORT}`;

const children: ChildProcess[] = [];
const run = (command: string, args: string[], env: NodeJS.ProcessEnv = {}): ChildProcess => {
  const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: 'pipe' });
  child.on('error', (error) => console.error(`${command}: ${error.message}`));
  children.push(child);
  return child;
};
const check = (condition: boolean, text: string): void => {
  if (!condition) throw new Error(text);
  console.log(`PASS  ${text}`);
};

try {
  let relayLog = '';
  const relay = run('turnserver', [
    '-n',
    `--listening-port=${TURN_PORT}`,
    '--listening-ip=127.0.0.1',
    '--relay-ip=127.0.0.1',
    '--min-port=49160',
    '--max-port=49360',
    '--realm=localhost',
    '--use-auth-secret',
    `--static-auth-secret=${SECRET}`,
    '--fingerprint',
    '--no-tls',
    '--no-cli',
    '--log-file=stdout',
    '--simple-log',
    '--verbose',
    // Everything here is on one machine, which a real relay refuses.
    '--allow-loopback-peers',
  ]);
  relay.stdout?.on('data', (chunk: Buffer) => (relayLog += chunk.toString()));
  run('node', ['--import', 'tsx', 'tests/e2e/support/server.ts'], {
    E2E_PORT: String(PORT),
    TURN_URLS: `turn:127.0.0.1:${TURN_PORT}?transport=udp`,
    TURN_SECRET: SECRET,
    VOICE_RELAY_ONLY: 'true',
  });
  for (let tries = 0; ; tries += 1) {
    const up = await fetch(`http://127.0.0.1:${PORT}/healthz`).catch(() => null);
    if (up?.ok) break;
    if (tries > 60) throw new Error('the game server did not start');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  // Read after E2E_ORIGIN is set.
  const { close, pair } = await import('../tests/e2e/support/pair');
  const { giveMicrophone, listen } = await import('../tests/e2e/support/sound');
  const executablePath = ['/usr/bin/chromium', '/opt/pw-browsers/chromium'].find(existsSync);
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: [
      '--no-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  try {
    const players = await pair(browser, 'Maple', (context, who) =>
      giveMicrophone(context, { pitch: who === 'Ada' ? 330 : 440 }),
    );
    for (const { page } of players) {
      await page.evaluate(() => {
        window.__owlworld!.store().updateSettings({ pushToTalk: false });
      });
      await page.getByRole('button', { name: 'Turn on voice chat' }).click();
      const intro = page.getByRole('dialog', { name: 'Turn on voice chat?' });
      await intro.getByText('do not see your internet address').waitFor();
      await intro.getByRole('button', { name: 'Turn on', exact: true }).click();
    }
    for (const [i, { page, name }] of players.entries()) {
      const wanted = i === 0 ? 440 : 330;
      let pitch = 0;
      for (let tries = 0; tries < 40 && Math.abs(pitch - wanted) > 15; tries += 1)
        ({ pitch } = await listen(page));
      check(Math.abs(pitch - wanted) <= 15, `${name} hears ${wanted} Hz (measured ${pitch})`);
      const [link] = await page.evaluate(() => window.__owlworld!.voice()!.report());
      check(link.route === 'relay', `${name}'s sound goes through the relay`);
    }
    const [{ page }] = players;
    await page.getByRole('button', { name: 'Voice settings' }).click();
    await page.getByRole('button', { name: 'Test connection' }).click();
    await page.getByText('The voice relay answers').waitFor({ timeout: 15_000 });
    check(true, 'the voice check finds the relay');
    check(/ALLOCATE processed, success/.test(relayLog), 'the relay accepted signed credentials');
    await close(players);
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  for (const child of children) child.kill('SIGTERM');
}
