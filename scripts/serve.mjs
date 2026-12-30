// `npm run server`: the server and the built game on one address, ready to play on this computer.
// Anything set in the environment or in .env wins over the defaults here.
import { existsSync } from 'node:fs';

const [command = 'serve'] = process.argv.slice(2);
if (command === 'serve' && process.env.NODE_ENV !== 'production') {
  const port = process.env.PORT || '8787';
  process.env.STATIC_DIR ||= 'dist';
  if (!process.env.PUBLIC_URL) {
    process.env.PUBLIC_URL = `http://localhost:${port}`;
    // The same computer by its other name, and the development client.
    process.env.ALLOWED_ORIGINS ||= `http://127.0.0.1:${port},http://localhost:5173`;
  }
  if (!existsSync(`${process.env.STATIC_DIR}/index.html`)) {
    console.error(
      '\nThe game is not built yet. Run `npm run build`, then `npm run server` again.\n',
    );
    process.exit(1);
  }
  console.log(`\nStarting OwlWorld. When it says "ready", open ${process.env.PUBLIC_URL}\n`);
}
await import('../server/src/main.ts');
