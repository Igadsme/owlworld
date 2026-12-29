import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

/**
 * Disposable PostgreSQL for tests. Uses TEST_DATABASE_URL when set; otherwise starts a throwaway
 * cluster from locally installed binaries and deletes it afterwards.
 */
export interface TestPostgres {
  url: string;
  stop: () => Promise<void>;
}

function binaryDirectory(): string {
  const candidates: string[] = [];
  if (process.env.PG_BIN) candidates.push(process.env.PG_BIN);
  const debian = '/usr/lib/postgresql';
  if (fs.existsSync(debian))
    for (const version of fs.readdirSync(debian).sort((a, b) => Number(b) - Number(a)))
      candidates.push(path.join(debian, version, 'bin'));
  for (const prefix of ['/opt/homebrew/opt', '/usr/local/opt'])
    if (fs.existsSync(prefix))
      for (const formula of fs.readdirSync(prefix).filter((name) => name.startsWith('postgresql')))
        candidates.push(path.join(prefix, formula, 'bin'));
  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) candidates.push(entry);
  const found = candidates.find((directory) => fs.existsSync(path.join(directory, 'initdb')));
  if (!found)
    throw new Error(
      'PostgreSQL was not found. Install it, set PG_BIN, or point TEST_DATABASE_URL at a server you can create databases on.',
    );
  return found;
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

export async function startPostgres(): Promise<TestPostgres> {
  if (process.env.TEST_DATABASE_URL)
    return { url: process.env.TEST_DATABASE_URL, stop: async () => undefined };
  const bin = binaryDirectory();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'owlworld-pg-'));
  // PostgreSQL refuses to run as root, which is what containers usually are.
  let identity: { uid?: number; gid?: number } = {};
  if (process.getuid?.() === 0) {
    const user = ['postgres', 'nobody'].find((name) => {
      try {
        execFileSync('id', ['-u', name], { stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    });
    if (!user) throw new Error('No unprivileged user is available to run PostgreSQL.');
    identity = {
      uid: Number(execFileSync('id', ['-u', user]).toString()),
      gid: Number(execFileSync('id', ['-g', user]).toString()),
    };
    fs.chownSync(directory, identity.uid!, identity.gid!);
  }
  const data = path.join(directory, 'data');
  execFileSync(
    path.join(bin, 'initdb'),
    ['-D', data, '-U', 'owl', '-A', 'trust', '--no-sync', '-E', 'UTF8', '--locale=C'],
    { stdio: 'ignore', cwd: directory, ...identity },
  );
  const port = await freePort();
  const server = spawn(
    path.join(bin, 'postgres'),
    [
      '-D',
      data,
      '-p',
      String(port),
      '-h',
      '127.0.0.1',
      '-k',
      directory,
      '-c',
      'fsync=off',
      '-c',
      'full_page_writes=off',
      '-c',
      'max_connections=60',
    ],
    { stdio: 'ignore', cwd: directory, ...identity },
  );
  const url = `postgres://owl@127.0.0.1:${port}/postgres`;
  for (let attempt = 0; ; attempt += 1) {
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      await client.end();
      break;
    } catch (error) {
      if (attempt > 80) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  return {
    url,
    stop: async () => {
      await new Promise<void>((resolve) => {
        server.once('exit', () => resolve());
        server.kill('SIGINT');
      });
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** Creates an empty database on the test server and returns its URL. */
export async function createDatabase(
  adminUrl: string,
): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `owlworld_test_${randomBytes(6).toString('hex')}`;
  const run = async (sql: string): Promise<void> => {
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    await client.query(sql);
    await client.end();
  };
  await run(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return { url: url.href, drop: () => run(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) };
}
