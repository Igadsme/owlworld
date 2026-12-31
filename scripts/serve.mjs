// `npm run server`: the server and the built game on one address, ready to play on this computer.
//   npm run server -- --lan   also lets other computers on this network in, over HTTPS, because
//                             browsers allow the microphone only there.
// Anything set in the environment or in .env wins over the defaults here.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

/** This computer's address on the home or campus network. */
function lanAddress() {
  const all = Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry?.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
  return all.find((address) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(address)) ?? all[0];
}

/** A home-made certificate for one address, kept in .data and never committed. */
function certificate(address) {
  const [cert, key] = ['crt', 'key'].map((kind) => `.data/lan/${address}.${kind}`);
  if (!existsSync(cert) || !existsSync(key)) {
    mkdirSync('.data/lan', { recursive: true });
    const config = `.data/lan/${address}.cnf`;
    writeFileSync(
      config,
      `[req]
distinguished_name=name
x509_extensions=extra
prompt=no
[name]
CN=OwlWorld on this network
[extra]
subjectAltName=IP:${address},IP:127.0.0.1,DNS:localhost
`,
    );
    execFileSync(
      'openssl',
      `req -x509 -newkey rsa:2048 -nodes -days 365 -config ${config} -keyout ${key} -out ${cert}`.split(
        ' ',
      ),
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
  }
  return { cert, key };
}

const lan = process.argv.includes('--lan');
if (lan) process.argv.splice(process.argv.indexOf('--lan'), 1);
const [command = 'serve'] = process.argv.slice(2);
if (process.env.NODE_ENV !== 'production')
  // For the links that commands such as `invite` print.
  process.env.PUBLIC_URL ||=
    command === 'serve' ? '' : `http://localhost:${process.env.PORT || '8787'}`;
if (command === 'serve' && process.env.NODE_ENV !== 'production') {
  const port = process.env.PORT || '8787';
  process.env.STATIC_DIR ||= 'dist';
  if (lan) {
    const address = lanAddress();
    if (!address) {
      console.error('\nThis computer is not on a network, so nobody else could reach it.\n');
      process.exit(1);
    }
    const { cert, key } = certificate(address);
    Object.assign(process.env, {
      HOST: '0.0.0.0',
      TLS_CERT: cert,
      TLS_KEY: key,
      PUBLIC_URL: `https://${address}:${port}`,
      ALLOWED_ORIGINS: `https://localhost:${port},https://127.0.0.1:${port}`,
    });
  }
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
  if (lan)
    console.log(
      'Use that address on every computer on this network, this one too. Each browser warns once\n' +
        'about the certificate, because this computer made it: choose Advanced, then Proceed.\n' +
        'If your computer asks whether node may accept connections, allow it.\n',
    );
}
await import('../server/src/main.ts');
