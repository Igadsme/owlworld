// Proves the deployment files work: builds the image, runs the staging stack, and checks HTTPS,
// headers, WebSockets, mail, backup, restore, deploy, and rollback. Needs Docker.
//   npm run verify:infra            (--keep leaves the stack running)
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import crypto from 'node:crypto';

const ORIGIN = 'https://localhost:8443';
const FILES = ['-f', 'deploy/compose.yml', '-f', 'deploy/compose.staging.yml'];
const ENV_FILE = ['--env-file', 'deploy/staging.env'];
const env = {
  ...process.env,
  ENV_FILE: 'staging.env',
  COMPOSE_FILES: 'compose.yml compose.staging.yml',
  STATE_FILE: '.deployed-staging',
};
const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
const compose = (...args) => run('docker', ['compose', ...FILES, ...ENV_FILE, ...args]);
const script = (name, ...args) => run(`deploy/scripts/${name}.sh`, args);

/** A plain starting look, spelled out so this script needs nothing installed. */
const APPEARANCE = {
  ...{ body: 'average', height: 1, skin: 4, eyes: 'round', eyeColor: 0, brows: 'soft' },
  ...{ mouth: 'smile', nose: 'button', detail: 'none', hair: 'curly', hairColor: 1 },
  ...{ top: 'hoodie', topColor: 7, accentColor: 5, bottom: 'jeans', bottomColor: 9 },
  ...{ shoes: 'sneakers', shoeColor: 0, head: 'none', eyewear: 'none', back: 'backpack' },
};

const results = [];
async function check(name, work) {
  const from = Date.now();
  try {
    const detail = await work();
    results.push(true);
    console.log(
      `PASS  ${name}${detail ? `: ${detail}` : ''} (${((Date.now() - from) / 1000).toFixed(1)} s)`,
    );
  } catch (error) {
    results.push(false);
    const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    console.log(`FAIL  ${name}: ${error.message.split('\n')[0]}\n${output.slice(-1500)}`);
  }
}
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};

let authority = '';
/** Requests through Caddy, trusting only the certificate authority Caddy made for this stack. */
function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const call = https.request(
      ORIGIN + path,
      {
        method,
        ca: authority,
        headers: {
          Origin: ORIGIN,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (reply) => {
        let text = '';
        reply.on('data', (chunk) => (text += chunk));
        reply.on('end', () => resolve({ status: reply.statusCode, headers: reply.headers, text }));
      },
    );
    call.on('upgrade', (reply, socket) => {
      socket.destroy();
      resolve({ status: reply.statusCode, headers: reply.headers, text: '' });
    });
    call.on('error', reject);
    call.end(body ? JSON.stringify(body) : undefined);
  });
}
const users = () =>
  Number(
    compose(
      ...['exec', '-T', 'database', 'psql', '-U', 'owlworld', '-tAc', 'SELECT count(*) FROM users'],
    ),
  );

const secrets = process.env.NODE_EXTRA_CA_CERTS
  ? ['--secret', `id=ca,src=${process.env.NODE_EXTRA_CA_CERTS}`]
  : [];
// A proxy on this machine's loopback address is only reachable from the host's network.
const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
const network = proxy
  ? [
      '--network',
      'host',
      '--build-arg',
      `HTTPS_PROXY=${proxy}`,
      '--build-arg',
      'NO_PROXY=localhost',
    ]
  : [];

try {
  await check('image builds', () => {
    run('docker', ['build', ...network, ...secrets, '-t', 'owlworld:latest', '.']);
    const bytes = Number(run('docker', ['image', 'inspect', '-f', '{{.Size}}', 'owlworld:latest']));
    expect(bytes < 400e6, 'the image is over 400 MB');
    return `${Math.round(bytes / 1e6)} MB`;
  });
  await check('image holds no source, tests, or package manager, and does not run as root', () => {
    const probe = 'id -u; ls /app /app/server; which npm yarn || true';
    const seen = run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'sh',
      'owlworld:latest',
      '-c',
      probe,
    ]);
    expect(!seen.startsWith('0\n'), 'it runs as root');
    expect(!/src|tests|node_modules|npm|\.env/.test(seen), seen);
  });
  await check('compose files are valid', () => {
    compose('config', '-q');
    const filled = { ...env, DOMAIN: 'owl.example', ACME_EMAIL: 'a@b.c', POSTGRES_PASSWORD: 'x' };
    Object.assign(filled, { TURN_SECRET: 'x', SMTP_URL: 'smtp://x', PUBLIC_IP: '203.0.113.1' });
    const production = ['compose', '-f', 'deploy/compose.yml', '--env-file', '/dev/null'];
    run('docker', [...production, 'config', '-q'], { env: filled });
    const blank = spawnSync('docker', [...production, 'config', '-q'], { env: process.env });
    expect(blank.status !== 0, 'production starts with blank secrets');
  });
  await check('staging stack becomes healthy', () => void script('deploy', 'owlworld:latest'));
  await check('proxy gets its certificate, and its configuration is valid', async () => {
    // `validate` would create a second authority if it ran before Caddy had made its own.
    for (let tries = 1; ; tries += 1) {
      try {
        const file = '/data/caddy/pki/authorities/local/root.crt';
        authority = compose('exec', '-T', 'proxy', 'cat', file);
        await request('/readyz');
        break;
      } catch (error) {
        if (tries === 30) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    compose('exec', '-T', 'proxy', 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile');
  });
  await check('page, health, and security headers over HTTPS', async () => {
    const page = await request('/');
    expect(page.status === 200 && page.text.includes('<div id="root">'), `page ${page.status}`);
    expect(/max-age=\d+/.test(page.headers['strict-transport-security'] ?? ''), 'no HSTS');
    expect(
      (page.headers['content-security-policy'] ?? '').includes("default-src 'self'"),
      'no CSP',
    );
    expect(!page.headers.server, 'the proxy names itself');
    expect((await request('/readyz')).status === 200, 'not ready');
    expect((await request('/metrics')).status === 404, 'metrics are public');
  });
  await check('sign-up sends mail, the link works, and a WebSocket connects', async () => {
    const account = { email: 'infra@example.test', password: 'brave-lantern-feather-9' };
    const signedUp = await request('/api/auth/register', {
      method: 'POST',
      body: { ...account, username: 'Infra Check' },
    });
    expect(signedUp.status === 202, `register ${signedUp.status} ${signedUp.text}`);
    const inbox = await (await fetch('http://127.0.0.1:8025/api/v1/messages')).json();
    const mail = await (
      await fetch(`http://127.0.0.1:8025/api/v1/message/${inbox.messages[0].ID}`)
    ).json();
    const token = /verify=([\w-]+)/.exec(mail.Text)?.[1];
    expect(token, 'no link in the mail');
    await request('/api/auth/verify', { method: 'POST', body: { token } });
    const login = await request('/api/auth/login', { method: 'POST', body: account });
    const cookie = login.headers['set-cookie']?.[0] ?? '';
    expect(/^__Host-.*HttpOnly.*Secure/i.test(cookie), `cookie: ${cookie.replace(/=[^;]+/, '=…')}`);
    const session = cookie.split(';')[0];
    const character = await request('/api/characters', {
      method: 'POST',
      cookie: session,
      body: { name: 'Infra', appearance: APPEARANCE },
    });
    expect(character.status === 201, `character ${character.status} ${character.text}`);
    const upgrade = (origin) =>
      request(`/ws?world=maple&character=${JSON.parse(character.text).id}`, {
        cookie: session,
        headers: {
          Origin: origin,
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
        },
      });
    expect((await upgrade(ORIGIN)).status === 101, 'the WebSocket did not upgrade');
    expect((await upgrade('https://evil.example')).status === 403, 'another site could connect');
  });
  await check('database is not reachable from outside its network', () => {
    const ports = compose('ps', '--format', '{{.Service}} {{.Ports}}');
    expect(!/database.*0\.0\.0\.0/.test(ports), ports);
  });
  await check(
    'voice relay accepts credentials made with the shared secret, and no others',
    async () => {
      compose('--profile', 'relay', 'up', '-d', 'relay');
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const allocate = (secret) =>
        spawnSync(
          'docker',
          ['compose', ...FILES, ...ENV_FILE, '--profile', 'relay', 'exec', '-T', 'relay'].concat(
            ['timeout', '4', 'turnutils_uclient', '-v', '-y', '-c', '-n', '1', '-m', '1'],
            ['-u', 'probe', '-W', secret, '127.0.0.1'],
          ),
          { env, encoding: 'utf8' },
        ).stdout;
      const good = allocate('staging-only-relay-secret-value');
      // Read only the start of the output: the client is stopped by the timeout, which cuts the end off.
      expect(/Received relay addr/.test(good), good.slice(-800));
      expect(!/Received relay addr/.test(allocate('a-guess')), 'a wrong secret was accepted');
    },
  );
  await check('backup, then restore brings back deleted accounts', () => {
    const before = users();
    expect(before > 0, 'there is nothing to back up');
    const files = () =>
      compose('exec', '-T', 'backup', 'sh', '-c', 'ls -1 /backups/*.dump').trim().split('\n');
    const count = files().length;
    // Within one second, so that both would like the same name.
    const twice = 'sh /backup-loop.sh once && sh /backup-loop.sh once';
    compose('exec', '-T', 'backup', 'sh', '-c', twice);
    expect(files().length === count + 2, `two backups left ${files().length - count} file(s)`);
    script('backup');
    const wipe = ['exec', '-T', 'database', 'psql', '-U', 'owlworld', '-c', 'DELETE FROM users'];
    const backup = files().at(-1);
    compose(...wipe);
    expect(users() === 0, 'the test could not delete accounts');
    script('restore', backup, '--yes');
    expect(users() === before, `${users()} of ${before} accounts came back`);
    // The copy of the empty database that the restore kept must not count as the latest backup.
    compose(...wipe);
    script('restore', 'latest', '--yes');
    expect(users() === before, `latest brought back ${users()} of ${before} accounts`);
    return `${before} account(s)`;
  });
  await check('a broken release goes back to the running one by itself', async () => {
    run('docker', ['build', '-t', 'owlworld:broken', '-'], {
      input: 'FROM owlworld:latest\nENTRYPOINT ["node", "-e", "process.exit(1)"]\n',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const attempt = spawnSync('deploy/scripts/deploy.sh', ['owlworld:broken'], { env });
    expect(attempt.status !== 0, 'the broken release was accepted');
    expect((await request('/readyz')).status === 200, 'the old version is not back');
  });
  await check('manual rollback returns to the previous image', async () => {
    run('docker', ['tag', 'owlworld:latest', 'owlworld:next']);
    script('deploy', 'owlworld:next');
    script('deploy', '--rollback');
    const image = compose('ps', '--format', '{{.Service}} {{.Image}}');
    expect(/game owlworld:latest/.test(image), image);
    expect((await request('/readyz')).status === 200, 'not ready after rollback');
  });
} finally {
  if (!process.argv.includes('--keep')) {
    spawnSync('docker', ['compose', ...FILES, ...ENV_FILE, '--profile', 'relay', 'down', '-v'], {
      env,
    });
    spawnSync('docker', ['image', 'rm', '-f', 'owlworld:broken', 'owlworld:next']);
    fs.rmSync('deploy/.deployed-staging', { force: true });
  }
}
const failed = results.filter((ok) => !ok).length;
console.log(failed === 0 ? `All ${results.length} checks passed.` : `${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
