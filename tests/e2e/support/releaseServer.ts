import { spawn } from 'node:child_process';
import { createDatabase, startPostgres } from '../../support/postgres';

/** Runs the bundled production server and production client exactly as a deployment would. */
const port = process.env.E2E_PORT ?? '4174';
const postgres = await startPostgres();
const created = await createDatabase(postgres.url);
const server = spawn(process.execPath, ['server/dist/main.js'], {
  stdio: 'inherit',
  env: {
    PATH: process.env.PATH,
    NODE_ENV: 'production',
    LOG_LEVEL: 'warn',
    PORT: port,
    PUBLIC_URL: `http://localhost:${port}`,
    DATABASE_URL: created.url,
    STATIC_DIR: 'dist',
    REQUIRE_EMAIL_VERIFICATION: 'false',
  },
});
const stop = (): void => {
  server.once('exit', () => {
    void created
      .drop()
      .then(postgres.stop)
      .finally(() => process.exit(0));
  });
  server.kill('SIGTERM');
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
