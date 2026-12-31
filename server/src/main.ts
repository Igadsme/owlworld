import { eq } from 'drizzle-orm';
import { createApp } from './app';
import { loadConfig } from './config';
import { migrate, openDatabase } from './db/client';
import { users } from './db/schema';
import { inviteSchema } from '../../shared/protocol/api';
import { seed } from './seed';

const USAGE = `Usage: owlworld-server [command]
  serve               Apply migrations and start the server (default)
  migrate             Apply pending migrations and exit
  seed                Add development accounts (refused in production)
  grant <email> <role>  Set an account's role: player, moderator, or admin
  invite <label> [uses] [days]  Make an invitation code (one use and 14 days unless given)
  healthcheck         Exit 0 when the local server answers`;

async function main(): Promise<void> {
  const [command = 'serve', ...args] = process.argv.slice(2);
  const config = loadConfig();
  if (command === 'healthcheck') {
    const response = await fetch(`http://127.0.0.1:${config.port}/readyz`);
    process.exit(response.ok ? 0 : 1);
  }
  if (!['serve', 'migrate', 'seed', 'grant', 'invite'].includes(command)) {
    console.error(USAGE);
    process.exit(2);
  }
  const database = await openDatabase(config.databaseUrl, config.databasePool);
  const applied = await migrate(database);
  if (command === 'migrate') {
    console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Already up to date.');
    return database.close();
  }
  if (command === 'seed') {
    if (config.env === 'production') throw new Error('Seeding is disabled in production.');
    await seed(database.db);
    return database.close();
  }
  const app = await createApp(config, database);
  if (command === 'grant') {
    const [email = '', role = ''] = args;
    if (role !== 'player' && role !== 'moderator' && role !== 'admin') throw new Error(USAGE);
    const [user] = await database.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()));
    if (!user) throw new Error(`No account uses ${email}.`);
    await app.moderation.setRole(null, user.id, role);
    console.log(`${user.username} is now ${role}.`);
    return app.close();
  }
  if (command === 'invite') {
    const [label = '', uses = '1', days = '14'] = args;
    const input = inviteSchema.safeParse({ label, uses: Number(uses), days: Number(days) });
    if (!input.success) throw new Error(USAGE);
    const { code } = await app.invites.create(null, input.data);
    console.log(`Code for ${input.data.label}: ${code}`);
    console.log(`Link: ${config.publicUrl}/?invite=${code}`);
    console.log('It is not shown again.');
    return app.close();
  }
  const shutdown = (signal: string): void => {
    app.http.log.info({ signal }, 'shutting down');
    // Give saves time to finish, but never hang a deploy.
    setTimeout(() => process.exit(1), 10_000).unref();
    void app.close().then(() => process.exit(0));
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (error) =>
    app.http.log.error({ err: error }, 'unhandled rejection'),
  );
  await app.http.listen({ host: config.host, port: config.port });
  app.http.log.info(
    { database: database.kind, worlds: config.worlds, migrations: applied },
    'ready',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
