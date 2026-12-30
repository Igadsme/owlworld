import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import pg from 'pg';
import WebSocket from 'ws';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { createRng } from '../../shared/core/math';
import { decodeSnapshot, encodeInputs } from '../../shared/protocol/binary';
import type { ServerMessage } from '../../shared/protocol/messages';
import { createDatabase, startPostgres } from '../support/postgres';

/**
 * Drives the bundled server with simulated players over real sockets: everyone walks, turns, jumps,
 * and chats, some with voice signaling on. Prints a report and fails when a budget is missed.
 *
 *   npm run test:load -- --players 50 --seconds 40
 */
const { values } = parseArgs({
  options: {
    players: { type: 'string', default: '50' },
    seconds: { type: 'string', default: '40' },
    worlds: { type: 'string', default: '1' },
    out: { type: 'string', default: 'test-results/load.json' },
  },
});
const PLAYERS = Number(values.players);
const SECONDS = Number(values.seconds);
const WORLDS = ['Maple', 'Cedar', 'Juniper', 'Rowan'].slice(0, Number(values.worlds));
const PER_WORLD = Math.ceil(PLAYERS / WORLDS.length);
const PORT = 8899;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'load-test-metrics-token';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const quantile = (list: number[], q: number): number => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length === 0
    ? NaN
    : Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(2));
};
const spread = (list: number[]) => ({
  p50: quantile(list, 0.5),
  p95: quantile(list, 0.95),
  p99: quantile(list, 0.99),
  max: quantile(list, 1),
});

class Bot {
  readonly gaps: number[] = [];
  readonly rtt: number[] = [];
  bytes = 0;
  largest = 0;
  position: readonly number[] | null = null;
  start: readonly number[] | null = null;
  walked = 0;
  entities = 0;
  closed: number | null = null;
  private socket: WebSocket | null = null;
  private seq = 0;
  private lastSnapshot = 0;
  private yaw: number;
  private readonly rng;
  measuring = false;

  constructor(
    readonly index: number,
    readonly cookie: string,
    readonly character: string,
    readonly world: string,
  ) {
    this.rng = createRng(index + 1);
    this.yaw = this.rng() * Math.PI * 2;
  }

  async connect(): Promise<number> {
    const from = performance.now();
    const socket = new WebSocket(
      `ws://127.0.0.1:${PORT}/ws?world=${this.world}&character=${this.character}`,
      { origin: BASE, headers: { Cookie: this.cookie } },
    );
    this.socket = socket;
    this.closed = null;
    this.seq = 0;
    this.lastSnapshot = 0;
    return new Promise((resolve, reject) => {
      socket.on('error', reject);
      socket.on('close', (code) => {
        this.closed = code;
        reject(new Error(`closed ${code}`));
      });
      socket.on('message', (data: Buffer, binary) => {
        if (this.measuring) this.bytes += data.length;
        if (!binary) {
          const message = JSON.parse(data.toString()) as ServerMessage;
          if (message.t === 'welcome') resolve(performance.now() - from);
          else if (message.t === 'pong' && this.measuring)
            this.rtt.push(performance.now() - message.time);
          return;
        }
        const snapshot = decodeSnapshot(data);
        if (!snapshot) return;
        const now = performance.now();
        if (this.lastSnapshot && this.measuring) this.gaps.push(now - this.lastSnapshot);
        this.lastSnapshot = now;
        this.largest = Math.max(this.largest, data.length);
        this.entities = Math.max(this.entities, snapshot.entities.length);
        const at = snapshot.self.position;
        if (this.position && this.measuring)
          this.walked += Math.hypot(at[0] - this.position[0], at[2] - this.position[2]);
        this.position = at;
      });
    });
  }

  /** One client frame of input: 30 inputs a second in packets of two, like the real client. */
  step(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    if (this.rng() < 0.02) this.yaw += (this.rng() - 0.5) * 2.4;
    const input = {
      x: 0,
      z: -1,
      sprint: this.index % 3 === 0,
      jump: this.rng() < 0.01,
      yaw: this.yaw,
    };
    this.socket.send(encodeInputs(this.seq + 1, [input, input]));
    this.seq += 2;
  }
  ping(): void {
    this.send({ t: 'ping', time: performance.now() });
  }
  send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
  drop(): void {
    this.socket?.terminate();
  }
}

const postgres = await startPostgres();
const created = await createDatabase(postgres.url);
const bootedAt = performance.now();
const server = spawn(process.execPath, ['server/dist/main.js'], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    PATH: process.env.PATH,
    NODE_ENV: 'development',
    LOG_LEVEL: 'silent',
    PORT: String(PORT),
    PUBLIC_URL: BASE,
    DATABASE_URL: created.url,
    WORLDS: WORLDS.join(','),
    WORLD_CAPACITY: String(PER_WORLD),
    RATE_LIMIT_SCALE: '1000',
    MAX_CONNECTIONS_PER_IP: '1000',
    METRICS_TOKEN: TOKEN,
  },
});
let failed = false;
try {
  while (
    !(await fetch(`${BASE}/readyz`).then(
      ({ ok }) => ok,
      () => false,
    ))
  ) {
    if (performance.now() - bootedAt > 20_000) throw new Error('The server did not start.');
    await sleep(20);
  }
  const startupMs = Math.round(performance.now() - bootedAt);

  const metrics = async (): Promise<Record<string, number>> => {
    const response = await fetch(`${BASE}/metrics`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    const text = await response.text();
    return Object.fromEntries(
      text
        .split('\n')
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => {
          const cut = line.lastIndexOf(' ');
          return [line.slice(0, cut), Number(line.slice(cut + 1))];
        }),
    );
  };
  /** CPU seconds used so far, from the kernel's own accounting. */
  const cpuSeconds = (): number => {
    const fields = fs.readFileSync(`/proc/${server.pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return (Number(fields[11]) + Number(fields[12])) / 100;
  };
  const rssMb = (): number =>
    Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${server.pid}/status`, 'utf8'))?.[1]) /
    1024;

  const post = async (path: string, body: unknown, cookie = '') =>
    fetch(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookie },
      body: JSON.stringify(body),
    });
  const loginMs: number[] = [];
  const bots: Bot[] = [];
  for (let from = 0; from < PLAYERS; from += 10)
    bots.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(10, PLAYERS - from) }, async (_, offset) => {
          const index = from + offset;
          const at = performance.now();
          const account = await post('/api/auth/register', {
            email: `bot${index}@example.test`,
            username: `Walker ${index}`,
            password: 'brave-lantern-feather-9',
          });
          loginMs.push(performance.now() - at);
          if (account.status !== 201) throw new Error(`register: ${await account.text()}`);
          const [cookie] = account.headers.getSetCookie()[0].split(';');
          const character = (await (
            await post(
              '/api/characters',
              { name: `Walker ${index}`, appearance: DEFAULT_APPEARANCE },
              cookie,
            )
          ).json()) as { id: string };
          const world = WORLDS[index % WORLDS.length].toLowerCase();
          return new Bot(index, cookie, character.id, world);
        }),
      )),
    );

  console.log(`${PLAYERS} accounts ready. Joining ${WORLDS.length} world(s)…`);
  const joinMs = await Promise.all(bots.map((bot) => bot.connect()));
  let tick = 0;
  let expected = performance.now();
  let generatorLag = 0;
  const driver = setInterval(() => {
    generatorLag = Math.max(generatorLag, performance.now() - expected - 66);
    expected = performance.now();
    tick += 1;
    for (const bot of bots) {
      bot.step();
      if ((tick + bot.index) % 15 === 0) bot.ping();
      if ((tick + bot.index * 3) % 150 === 0)
        bot.send({ t: 'chat', channel: 'local', text: `anyone near the fountain? ${tick}` });
    }
  }, 66);
  for (const bot of bots)
    if (bot.index % 3 === 0) bot.send({ t: 'voice', enabled: true, mic: true });
  await sleep(4000);

  for (const bot of bots) bot.measuring = true;
  const before = { metrics: await metrics(), cpu: cpuSeconds(), at: performance.now() };
  const memory: number[] = [];
  const ticks: number[] = [];
  for (let second = 0; second < SECONDS; second += 1) {
    await sleep(1000);
    memory.push(rssMb());
    const now = await metrics();
    for (const [name, value] of Object.entries(now))
      if (name.startsWith('owlworld_tick_ms')) ticks.push(value);
  }
  const after = { metrics: await metrics(), cpu: cpuSeconds(), at: performance.now() };
  for (const bot of bots) bot.measuring = false;
  const elapsed = (after.at - before.at) / 1000;
  const dropped = bots.filter((bot) => bot.closed !== null).length;

  // Everyone loses the network at the same moment and comes straight back.
  for (const bot of bots) bot.drop();
  await sleep(300);
  const stormFrom = performance.now();
  const rejoinMs = await Promise.all(bots.map((bot) => bot.connect()));
  const stormMs = performance.now() - stormFrom;
  clearInterval(driver);

  const client = new pg.Client({ connectionString: created.url });
  await client.connect();
  const { rows: users } = await client.query<{ id: string }>('SELECT id FROM users LIMIT 50');
  const time = async (
    work: (id: string) => Promise<unknown>,
  ): Promise<ReturnType<typeof spread>> => {
    const samples: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      const from = performance.now();
      await work(users[i % users.length].id);
      samples.push(performance.now() - from);
    }
    return spread(samples);
  };
  const database = {
    userById: await time((id) => client.query('SELECT * FROM users WHERE id = $1', [id])),
    friendships: await time((id) =>
      client.query('SELECT * FROM friendships WHERE user_a = $1 OR user_b = $1', [id]),
    ),
    characters: await time((id) =>
      client.query('SELECT * FROM characters WHERE user_id = $1', [id]),
    ),
  };
  await client.end();
  const sessionMs: number[] = [];
  for (const bot of bots) {
    const from = performance.now();
    await (await fetch(`${BASE}/api/session`, { headers: { Cookie: bot.cookie } })).json();
    sessionMs.push(performance.now() - from);
  }

  const delta = (name: string): number => after.metrics[name] - before.metrics[name];
  const report = {
    players: PLAYERS,
    worlds: WORLDS.length,
    seconds: Math.round(elapsed),
    startupMs,
    registerMs: spread(loginMs),
    joinMs: spread(joinMs),
    dropped,
    rejected: delta('owlworld_messages_rejected_total'),
    snapshotGapMs: spread(bots.flatMap((bot) => bot.gaps)),
    roundTripMs: spread(bots.flatMap((bot) => bot.rtt)),
    tickMs: spread(ticks),
    tickMaxMs: Math.max(
      ...Object.entries(after.metrics)
        .filter(([name]) => name.startsWith('owlworld_tick_max_ms'))
        .map(([, value]) => value),
    ),
    eventLoopP99Ms: Number(after.metrics.owlworld_event_loop_p99_ms.toFixed(2)),
    cpuPercentOfOneCore: Math.round(((after.cpu - before.cpu) / elapsed) * 100),
    memoryMb: {
      first: Math.round(memory[0]),
      last: Math.round(memory.at(-1) ?? 0),
      max: Math.round(Math.max(...memory)),
    },
    perPlayerDownKBs: Number(
      (
        quantile(
          bots.map((bot) => bot.bytes),
          0.5,
        ) /
        elapsed /
        1024
      ).toFixed(2),
    ),
    serverOutKBs: Math.round(delta('owlworld_bytes_sent_total') / elapsed / 1024),
    serverInKBs: Math.round(delta('owlworld_bytes_received_total') / elapsed / 1024),
    largestSnapshotBytes: Math.max(...bots.map((bot) => bot.largest)),
    mostEntitiesSeen: Math.max(...bots.map((bot) => bot.entities)),
    metresWalked: spread(bots.map((bot) => bot.walked)),
    reconnectAllMs: Math.round(stormMs),
    rejoinMs: spread(rejoinMs),
    sessionApiMs: spread(sessionMs),
    databaseMs: database,
    generatorLagMs: Math.round(generatorLag),
  };
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));

  const budgets: [string, number, number][] = [
    ['connections dropped', report.dropped, 0],
    ['messages rejected', report.rejected, 0],
    ['tick p95 (ms)', report.tickMs.p95, 12],
    ['round trip p95 (ms)', report.roundTripMs.p95, 100],
    ['snapshot gap p99 (ms)', report.snapshotGapMs.p99, 150],
    ['reconnect everyone (ms)', report.reconnectAllMs, 5000],
    ['download per player (KB/s)', report.perPlayerDownKBs, 40],
    ['memory growth (MB)', report.memoryMb.last - report.memoryMb.first, 80],
  ];
  for (const [name, value, limit] of budgets) {
    const pass = value <= limit;
    failed ||= !pass;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${value} (limit ${limit})`);
  }
  // Players who never moved would make every other number meaningless.
  if (report.metresWalked.p50 < SECONDS * 0.5) {
    failed = true;
    console.log('FAIL  players barely moved');
  }
  for (const bot of bots) bot.drop();
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill('SIGTERM');
  await exited;
  await created.drop();
  await postgres.stop();
}
process.exit(failed ? 1 : 0);
