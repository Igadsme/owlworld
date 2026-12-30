import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export type Database = NodePgDatabase;

export interface DatabaseHandle {
  db: Database;
  /** Runs a multi-statement SQL script. */
  exec: (sql: string) => Promise<void>;
  query: <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
  close: () => Promise<void>;
  kind: 'postgres' | 'embedded';
}

export async function openDatabase(url: string | null, poolSize = 10): Promise<DatabaseHandle> {
  if (url) return openPostgres(url, poolSize);
  return openEmbedded(process.env.EMBEDDED_DATABASE_DIR ?? '.data/postgres');
}

function openPostgres(url: string, poolSize: number): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: url,
    max: poolSize,
    connectionTimeoutMillis: 8_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
  });
  // Idle clients can lose their connection; the pool replaces them, so this must not crash us.
  pool.on('error', () => undefined);
  return {
    db: drizzle(pool),
    exec: async (sql) => {
      const client = await pool.connect();
      try {
        await client.query(sql);
      } catch (error) {
        // Never hand a connection with an aborted transaction back to the pool.
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    close: () => pool.end(),
    kind: 'postgres',
  };
}

/**
 * Development only: PostgreSQL compiled to WebAssembly, so the game runs with nothing installed.
 * The packages are dev dependencies and are not part of the production bundle.
 */
async function openEmbedded(directory: string): Promise<DatabaseHandle> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('DATABASE_URL is required in production.');
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle: drizzleLite } = await import('drizzle-orm/pglite');
  if (directory !== 'memory://')
    fs.mkdirSync(path.dirname(path.resolve(directory)), { recursive: true });
  const client = new PGlite(directory);
  await client.waitReady;
  return {
    // Both drivers expose the same query builder; only the result envelope of raw SQL differs.
    db: drizzleLite(client) as unknown as Database,
    exec: async (sql) => {
      try {
        await client.exec(sql);
      } catch (error) {
        await client.exec('ROLLBACK').catch(() => undefined);
        throw error;
      }
    },
    query: async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) =>
      (await client.query<T>(sql, params)).rows,
    close: () => client.close(),
    kind: 'embedded',
  };
}

function migrationsDirectory(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.join(here, '../migrations'),
    path.join(here, '../../migrations'),
  ];
  for (const candidate of candidates) if (candidate && fs.existsSync(candidate)) return candidate;
  throw new Error('Could not find the migrations directory.');
}

/** Applies pending migrations in order, each in its own transaction, under an advisory lock. */
export async function migrate(handle: DatabaseHandle): Promise<string[]> {
  // `IF NOT EXISTS` alone still fails when two servers get here in the same instant.
  await handle.exec(`
    BEGIN;
    SELECT pg_advisory_xact_lock(72419);
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
    COMMIT;
  `);
  const directory = migrationsDirectory();
  const files = fs
    .readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const applied: string[] = [];
  for (const file of files) {
    const name = file.replace(/\.sql$/, '');
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected migration name: ${file}`);
    const isDone = async (): Promise<boolean> =>
      (await handle.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name])).length > 0;
    if (await isDone()) continue;
    const body = fs.readFileSync(path.join(directory, file), 'utf8');
    try {
      await handle.exec(`
        BEGIN;
        SELECT pg_advisory_xact_lock(72419);
        INSERT INTO schema_migrations (name) VALUES ('${name}');
        ${body}
        COMMIT;
      `);
      applied.push(name);
    } catch (error) {
      // Another server may have applied it while this one waited for the lock.
      if (!(await isDone())) throw error;
    }
  }
  return applied;
}
