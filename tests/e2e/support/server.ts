import { createApp } from '../../../server/src/app';
import { loadConfig } from '../../../server/src/config';
import { migrate, openDatabase } from '../../../server/src/db/client';
import type { Mail } from '../../../server/src/services/mail';
import type { ZoneId } from '../../../shared/world/types';
import { createDatabase, startPostgres } from '../../support/postgres';

/**
 * The real server on a throwaway database, serving the test build of the client. The `/__test`
 * routes below exist only in this file, so no production server can answer them.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
const postgres = await startPostgres();
const created = await createDatabase(postgres.url);
const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
  PORT: String(port),
  PUBLIC_URL: `http://127.0.0.1:${port}`,
  DATABASE_URL: created.url,
  STATIC_DIR: process.env.E2E_STATIC_DIR ?? 'dist-e2e',
  RATE_LIMIT_SCALE: '100',
  MAX_CONNECTIONS_PER_IP: '200',
  // `npm run verify:voice` brings a relay.
  TURN_URLS: process.env.TURN_URLS,
  TURN_SECRET: process.env.TURN_SECRET,
  VOICE_RELAY_ONLY: process.env.VOICE_RELAY_ONLY,
  // Mid-morning whenever the tests start, so screenshots do not depend on the clock.
  CLOCK_OFFSET_MS: String(10 * 120_000 - (Date.now() % (48 * 60_000))),
});
const database = await openDatabase(config.databaseUrl);
await migrate(database);
const outbox: Mail[] = [];
const app = await createApp(config, database, {
  mailer: {
    send: async (mail) => {
      outbox.push(mail);
    },
  },
});

app.http.get('/__test/mail', (request) => {
  const { to } = request.query as { to?: string };
  return outbox.filter((mail) => mail.to === to);
});
app.http.post('/__test/place', (request, reply) => {
  const { id, zone, position, facing } = request.body as {
    id: string;
    zone: ZoneId;
    position: [number, number, number];
    facing: number;
  };
  const world = app.gateway.worlds.find((candidate) => candidate.sim.get(id));
  if (!world) return reply.status(404).send({ ok: false });
  world.sim.place(id, zone, position, facing);
  return { ok: true };
});
app.http.post('/__test/role', async (request) => {
  const { username, role } = request.body as { username: string; role: 'admin' | 'moderator' };
  const [user] = await database.query<{ id: string }>(
    'SELECT id FROM users WHERE lower(username) = lower($1)',
    [username],
  );
  await app.moderation.setRole(null, user.id, role);
  return { ok: true };
});

await app.http.listen({ host: '127.0.0.1', port });
console.log(`End-to-end server ready on ${config.publicUrl}`);

const stop = (): void => {
  void app
    .close()
    .then(created.drop)
    .then(postgres.stop)
    .finally(() => process.exit(0));
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
