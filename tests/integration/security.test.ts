import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadConfig } from '../../server/src/config';
import { createMailer } from '../../server/src/services/mail';
import { createDatabase } from '../support/postgres';
import { GameSocket, ORIGIN, PASSWORD, startHarness, until, type Harness } from './harness';

describe('abuse limits at production strength', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({
      RATE_LIMIT_SCALE: '1',
      MAX_CONNECTIONS_PER_IP: '2',
      TRUST_PROXY: '1',
    });
  });
  afterAll(() => h.close());

  it('slows down sign-in and sign-up floods from one address, not from others', async () => {
    let count = 0;
    // A new address each time, so the per-account lockout stays out of the picture.
    const attempt = (from: string) =>
      fetch(`${h.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-Forwarded-For': from },
        body: JSON.stringify({ email: `nobody${(count += 1)}@example.test`, password: PASSWORD }),
      }).then((reply) => reply.status);
    const flood = await Promise.all(Array.from({ length: 20 }, () => attempt('203.0.113.5')));
    expect(flood.filter((status) => status === 429).length).toBeGreaterThanOrEqual(8);
    expect(await attempt('203.0.113.6')).not.toBe(429);
    // Only the address the trusted proxy appended counts, so a forged prefix does not help.
    expect(await attempt('198.51.100.9, 203.0.113.5')).toBe(429);
  });

  it('caps sockets per address and frees the slot on close', async () => {
    const players = await Promise.all(['Ash', 'Birch', 'Elm'].map((name) => h.player(name)));
    const first = await players[0].join();
    const second = await players[1].join();
    const third = new GameSocket(players[2], 'maple');
    await third.closed();
    expect(third.of('welcome')).toHaveLength(0);
    await first.close();
    await until(async () => {
      const retry = new GameSocket(players[2], 'maple');
      const joined = await retry.waitFor('welcome').catch(() => null);
      if (joined) await retry.close();
      return joined;
    });
    await second.close();
  });
});

describe('hostile input', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h.close());

  it('treats markup as plain text and strips control characters', async () => {
    const [ada, ben] = [await h.player('Ada'), await h.player('Ben')];
    const [from, to] = [await ada.join(), await ben.join()];
    const text = '<img src=x onerror=alert(1)>\u0000\u202e';
    from.send({ t: 'chat', channel: 'local', text });
    const heard = await to.waitFor('chat');
    expect(heard.message.text).toBe('<img src=x onerror=alert(1)>');
    await from.close();
    await to.close();
  });

  it('survives upgrade requests that no browser would send', async () => {
    const { hostname, port } = new URL(h.baseUrl);
    for (const target of ['//', '//[', 'http://[bad', '/ws?world=%', '*']) {
      const socket = net.connect(Number(port), hostname);
      socket.on('error', () => undefined);
      const closed = new Promise((resolve) => socket.once('close', resolve));
      socket.write(
        `GET ${target} HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nConnection: Upgrade\r\n` +
          'Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
      );
      socket.resume();
      await closed;
    }
    expect((await fetch(`${h.baseUrl}/readyz`)).status).toBe(200);
  });

  it('survives a broken frame on a connection it has just refused', async () => {
    const crowded = await startHarness({ WORLD_CAPACITY: '1' });
    try {
      const [first, second] = [await crowded.player('First'), await crowded.player('Second')];
      const inside = await first.join();
      const refused = new GameSocket(second, 'maple');
      // Reserved bits set: the server's parser reports an error on this socket.
      refused.socket.on('message', () =>
        (refused.socket as unknown as { _socket: net.Socket })._socket.write(
          Buffer.from([0xff, 0xff, 0xff, 0xff]),
        ),
      );
      await refused.closed();
      expect(refused.of('kicked')[0]?.reason).toBe('full');
      expect((await fetch(`${crowded.baseUrl}/readyz`)).status).toBe(200);
      await inside.close();
    } finally {
      await crowded.close();
    }
  });

  it('ignores fields a client has no business setting', async () => {
    const cleo = await h.player('Cleo');
    await cleo.put('/api/me/profile', { bio: 'hi', role: 'admin', emailVerifiedAt: null });
    await cleo.post('/api/characters', {
      name: 'Second',
      appearance: {},
      userId: '00000000-0000-0000-0000-000000000000',
      ['__proto__']: { role: 'admin' },
    });
    expect(await cleo.me()).toMatchObject({ role: 'player' });
    expect((await cleo.get('/api/admin/overview')).status).toBe(403);
    expect(({} as { role?: string }).role).toBeUndefined();
  });

  it('refuses oversized, malformed, and mistyped bodies without a server error', async () => {
    const dee = await h.player('Dee');
    expect((await dee.put('/api/me/profile', { bio: 'x'.repeat(40_000) })).status).toBe(413);
    const send = (body: string, type: string) =>
      fetch(`${h.baseUrl}/api/me/profile`, {
        method: 'PUT',
        headers: { Origin: ORIGIN, Cookie: dee.cookie, 'Content-Type': type },
        body,
      }).then((reply) => reply.status);
    expect(await send('{"bio":', 'application/json')).toBe(400);
    expect(await send('<bio/>', 'application/xml')).toBe(415);
    expect((await dee.get('/api/players/not-an-id')).status).toBe(400);
    expect((await dee.get('/api/messages/dm/%27%20OR%201%3D1')).status).toBe(400);
  });

  it('does not serve files outside the client folder or name what it runs', async () => {
    for (const trick of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/etc/passwd', '/.env']) {
      const reply = await fetch(h.baseUrl + trick);
      expect(await reply.text()).not.toMatch(/root:|"dependencies"|DATABASE_URL/);
    }
    const { headers } = await fetch(`${h.baseUrl}/healthz`);
    expect(headers.get('x-powered-by')).toBeNull();
    expect(headers.get('server')).toBeNull();
  });
});

describe('mail', () => {
  it('goes to a private file when no server is configured', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-mail-'));
    await createMailer(loadConfig({}), folder).send({
      to: '../../evil@example.test',
      subject: 'Hello',
      text: 'A link',
    });
    const [file] = fs.readdirSync(folder);
    expect(fs.readFileSync(path.join(folder, file), 'utf8')).toContain('Subject: Hello');
    expect(fs.statSync(path.join(folder, file)).mode & 0o077).toBe(0);
    fs.rmSync(folder, { recursive: true });
  });

  it('speaks SMTP when one is', async () => {
    let heard = '';
    const server = net.createServer((socket) => {
      let data = false;
      socket.write('220 test\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString();
        heard += text;
        if (data) {
          if (text.endsWith('\r\n.\r\n')) {
            data = false;
            socket.write('250 ok\r\n');
          }
          return;
        }
        data = text.startsWith('DATA');
        socket.write(data ? '354 go\r\n' : '250 ok\r\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as net.AddressInfo;
    const mailer = createMailer(loadConfig({ SMTP_URL: `smtp://127.0.0.1:${port}` }));
    await mailer.send({ to: 'ada@example.test', subject: 'Reset', text: 'A link' });
    expect(heard).toContain('RCPT TO:<ada@example.test>');
    expect(heard).toContain('Subject: Reset');
    server.close();
  });
});

describe('server commands', () => {
  let database: Awaited<ReturnType<typeof createDatabase>>;
  beforeAll(async () => {
    database = await createDatabase(inject('databaseUrl'));
  });
  afterAll(() => database.drop());
  const run = (args: string[], env: Record<string, string> = {}) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/src/main.ts', ...args], {
      env: {
        PATH: process.env.PATH,
        DATABASE_URL: database.url,
        LOG_LEVEL: 'info',
        PORT: '0',
        ...env,
      },
    });
    const result = { child, output: '', code: undefined as number | null | undefined };
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk: Buffer) => (result.output += chunk.toString()));
    child.on('exit', (code) => (result.code = code));
    return result;
  };
  const finish = async (args: string[], env: Record<string, string> = {}) => {
    const result = run(args, env);
    await until(() => result.code !== undefined, args.join(' '), 15_000);
    return result;
  };

  it('migrates, seeds, and grants roles', async () => {
    expect(await finish(['migrate'])).toMatchObject({ code: 0 });
    expect((await finish(['migrate'])).output).toContain('Already up to date');
    expect((await finish(['seed'])).output).toContain('Seeded 4 accounts');
    const granted = await finish(['grant', 'player@owlworld.test', 'moderator']);
    expect(granted.output).toContain('is now moderator');
    expect(await finish(['grant', 'nobody@owlworld.test', 'admin'])).toMatchObject({ code: 1 });
    expect(await finish(['grant', 'player@owlworld.test', 'owner'])).toMatchObject({ code: 1 });
    expect(await finish(['dance'])).toMatchObject({ code: 2 });
  });

  it('refuses to seed production', async () => {
    const result = await finish(['seed'], {
      NODE_ENV: 'production',
      PUBLIC_URL: 'https://owl.example',
      SMTP_URL: 'smtp://x',
    });
    expect(result.code).toBe(1);
    expect(result.output).toContain('disabled in production');
  });

  it('serves, reports health, and stops cleanly when asked', async () => {
    const free = net.createServer();
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve));
    const { port } = free.address() as net.AddressInfo;
    await new Promise((resolve) => free.close(resolve));
    const env = { PORT: String(port) };
    expect((await finish(['healthcheck'], env)).code).toBe(1);
    const server = run(['serve'], env);
    await until(() => server.output.includes('"ready"'), 'ready', 15_000);
    expect((await finish(['healthcheck'], env)).code).toBe(0);
    server.child.kill('SIGTERM');
    await until(() => server.code !== undefined, 'exit', 15_000);
    expect(server.code).toBe(0);
  });
});
