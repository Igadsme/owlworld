import { inject } from 'vitest';
import WebSocket from 'ws';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import type { CharacterInput } from '../../shared/core/controller';
import { decodeSnapshot, encodeInputs, type Snapshot } from '../../shared/protocol/binary';
import type { ClientMessage, ServerMessage } from '../../shared/protocol/messages';
import { createApp, type App } from '../../server/src/app';
import { loadConfig } from '../../server/src/config';
import type { CampusId } from '../../shared/world/types';
import { migrate, openDatabase, type DatabaseHandle } from '../../server/src/db/client';
import type { Mail } from '../../server/src/services/mail';
import { createDatabase } from '../support/postgres';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'brave-lantern-feather-9';

export interface Harness {
  app: App;
  database: DatabaseHandle;
  baseUrl: string;
  mail: Mail[];
  client: () => ApiClient;
  /** Registers an account with a character and returns its signed-in client. */
  player: (name: string) => Promise<ApiClient>;
  close: () => Promise<void>;
}

export async function startHarness(env: Record<string, string> = {}): Promise<Harness> {
  const created = await createDatabase(inject('databaseUrl'));
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: created.url,
    WORLDS: 'Maple,Cedar',
    RATE_LIMIT_SCALE: '50',
    MAX_CONNECTIONS_PER_IP: '100',
    ...env,
  });
  const database = await openDatabase(config.databaseUrl);
  await migrate(database);
  const mail: Mail[] = [];
  const app = await createApp(config, database, {
    mailer: {
      send: async (message) => {
        mail.push(message);
      },
    },
  });
  const baseUrl = await app.http.listen({ host: '127.0.0.1', port: 0 });
  const client = (): ApiClient => new ApiClient(baseUrl);
  let counter = 0;
  return {
    app,
    database,
    baseUrl,
    mail,
    client,
    player: async (name) => {
      counter += 1;
      const api = client();
      const registered = await api.post('/api/auth/register', {
        email: `player${counter}@example.test`,
        username: name,
        password: PASSWORD,
      });
      if (registered.status !== 201)
        throw new Error(`register failed: ${JSON.stringify(registered.body)}`);
      await api.createCharacter(name);
      return api;
    },
    close: async () => {
      await app.close();
      await created.drop();
    },
  };
}

export interface Reply {
  status: number;
  // Test code asserts on the shape, so a loose type keeps the assertions readable.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

export class ApiClient {
  cookie = '';
  id = '';
  characterId = '';
  origin: string | null = ORIGIN;

  constructor(readonly baseUrl: string) {}

  async request(method: string, path: string, body?: unknown): Promise<Reply> {
    const response = await fetch(this.baseUrl + path, {
      method,
      headers: {
        ...(this.origin ? { Origin: this.origin } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';');
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Metrics and pages are plain text.
    }
    return { status: response.status, body: parsed, headers: response.headers };
  }

  get = (path: string): Promise<Reply> => this.request('GET', path);
  post = (path: string, body: unknown = {}): Promise<Reply> => this.request('POST', path, body);
  put = (path: string, body: unknown): Promise<Reply> => this.request('PUT', path, body);
  del = (path: string): Promise<Reply> => this.request('DELETE', path);

  async me() {
    return (await this.get('/api/session')).body.me;
  }

  async createCharacter(name: string): Promise<void> {
    const reply = await this.post('/api/characters', { name, appearance: DEFAULT_APPEARANCE });
    if (reply.status !== 201) throw new Error(`character failed: ${JSON.stringify(reply.body)}`);
    this.characterId = reply.body.id;
    this.id = (await this.me()).id;
  }

  async join(world = 'maple', campus?: CampusId): Promise<GameSocket> {
    const socket = new GameSocket(this, world, campus ? { campus } : {});
    await socket.waitFor('welcome');
    return socket;
  }
}

export class GameSocket {
  readonly socket: WebSocket;
  readonly messages: ServerMessage[] = [];
  snapshot: Snapshot | null = null;
  closeCode: number | null = null;
  private seq = 0;

  constructor(
    client: ApiClient,
    world: string,
    options: { origin?: string; campus?: string } = {},
  ) {
    this.socket = new WebSocket(
      `${client.baseUrl.replace('http', 'ws')}/ws?world=${world}&character=${client.characterId}${options.campus ? `&campus=${options.campus}` : ''}`,
      { origin: options.origin ?? ORIGIN, headers: { Cookie: client.cookie } },
    );
    this.socket.on('message', (data: Buffer, binary) => {
      if (binary) this.snapshot = decodeSnapshot(data);
      else this.messages.push(JSON.parse(data.toString()) as ServerMessage);
    });
    this.socket.on('close', (code) => {
      this.closeCode = code;
    });
    this.socket.on('error', () => {
      this.closeCode ??= -1;
    });
  }

  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  raw(data: string | Uint8Array): void {
    this.socket.send(data);
  }

  /** Sends held inputs at the real tick rate for the given time. */
  async drive(input: Partial<CharacterInput>, ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const batch = [0, 1].map(() => ({
        x: 0,
        z: 0,
        sprint: false,
        jump: false,
        yaw: 0,
        ...input,
      }));
      this.socket.send(encodeInputs(this.seq + 1, batch));
      this.seq += batch.length;
      await sleep(66);
    }
  }

  of<T extends ServerMessage['t']>(type: T): Extract<ServerMessage, { t: T }>[] {
    return this.messages.filter((message) => message.t === type) as Extract<
      ServerMessage,
      { t: T }
    >[];
  }

  async waitFor<T extends ServerMessage['t']>(
    type: T,
    match: (message: Extract<ServerMessage, { t: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMessage, { t: T }>> {
    return until(() => this.of(type).find(match), `message ${type}`);
  }

  async closed(): Promise<number> {
    return until(() => this.closeCode ?? undefined, 'socket close');
  }

  async close(): Promise<void> {
    this.socket.close();
    await this.closed();
  }
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for a result. The limit is generous: a busy test machine can stand still for seconds. */
export async function until<T>(
  read: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  label = 'condition',
  timeout = 10_000,
): Promise<T> {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
    await sleep(15);
  }
}
