import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyBaseLogger } from 'fastify';
import { WebSocketServer, type RawData } from 'ws';
import { isCampusId } from '../../../shared/world/campus';
import type { Role, WorldSummary } from '../../../shared/protocol/api';
import { decodeInputs } from '../../../shared/protocol/binary';
import {
  MAX_MESSAGE_BYTES,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from '../../../shared/protocol/messages';
import { publicView } from '../../../shared/sim/WorldSim';
import { LOCAL_CHAT_RANGE, selectVoicePeers } from '../../../shared/social/proximity';
import { cleanText, maskProfanity } from '../../../shared/social/text';
import type { Config } from '../config';
import type { AuthService } from '../services/auth';
import { createLineWriter } from '../services/lines';
import type { Bus } from '../services/bus';
import type { PlayerService } from '../services/players';
import type { SocialService } from '../services/social';
import { Connection } from './Connection';
import { Traffic } from './traffic';
import { WorldInstance } from './WorldInstance';

const HEARTBEAT_MS = 10_000;
const SAVE_MS = 5_000;
const VOICE_MS = 500;
const REVALIDATE_MS = 60_000;

export interface GatewayDeps {
  config: Config;
  auth: AuthService;
  players: PlayerService;
  social: SocialService;
  bus: Bus;
  log: FastifyBaseLogger;
  cookieName: string;
  clientIp: (request: IncomingMessage) => string;
}

/** Owns every WebSocket: admission, limits, routing, chat, voice signaling, and saving. */
export class Gateway {
  readonly traffic = new Traffic();
  readonly worlds: WorldInstance[];
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false,
  });
  /** One live connection per account, across all worlds. */
  private readonly byUser = new Map<string, Connection>();
  private readonly perIp = new Map<string, number>();
  private readonly pendingSaves = new Map<string, Promise<void>>();
  private readonly timers: NodeJS.Timeout[] = [];
  private stopping = false;

  constructor(private readonly deps: GatewayDeps) {
    const { config, log, players } = deps;
    const line =
      config.lines &&
      createLineWriter(config.lines, (error) => log.warn({ err: error }, 'no line was written'));
    this.worlds = config.worlds.map(
      (name) =>
        new WorldInstance(
          name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          name,
          config.worldCapacity,
          () => Date.now() + config.clockOffsetMs,
          {
            activity: (userId, kind, ref) =>
              void players
                .logActivity(userId, kind, ref)
                .catch((error: unknown) => log.error({ error }, 'activity log failed')),
            ...(line ? { line } : {}),
          },
          (error) => log.error({ err: error, world: name }, 'world tick failed'),
        ),
    );
    this.subscribe();
    deps.social.presence = { locate: (userId) => this.locate(userId) };
  }

  start(): void {
    for (const world of this.worlds) world.start();
    const every = (ms: number, work: () => void): void => {
      this.timers.push(setInterval(work, ms));
    };
    every(HEARTBEAT_MS, () => this.heartbeat());
    every(SAVE_MS, () => this.flush());
    every(VOICE_MS, () => this.updateVoice());
    every(2_000, () => this.traffic.sample(2));
    every(REVALIDATE_MS, () => void this.revalidate());
  }

  summaries(): WorldSummary[] {
    return this.worlds.map((world) => world.summary());
  }

  connections(): Connection[] {
    return [...this.byUser.values()];
  }

  private locate(userId: string) {
    const connection = this.byUser.get(userId);
    const world = connection && this.world(connection.worldId);
    const player = world?.sim.get(userId);
    if (!world || !player) return null;
    return {
      world: world.name,
      zone: player.zone,
      x: player.state.position[0],
      y: player.state.position[1],
      z: player.state.position[2],
    };
  }

  private world(id: string): WorldInstance | undefined {
    return this.worlds.find((world) => world.id === id);
  }

  // Admission

  async handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const refuse = (status: number, text: string): void => {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    socket.on('error', () => socket.destroy());
    const { config, auth, players, social, log } = this.deps;
    if (this.stopping) return refuse(503, 'Service Unavailable');
    // Browsers always send Origin on WebSockets, so this blocks cross-site connection hijacking.
    if (!config.origins.includes(request.headers.origin ?? '')) return refuse(403, 'Forbidden');
    const ip = this.deps.clientIp(request);
    const open = this.perIp.get(ip) ?? 0;
    if (open >= config.maxConnectionsPerIp) return refuse(429, 'Too Many Requests');
    this.perIp.set(ip, open + 1);
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      const left = (this.perIp.get(ip) ?? 1) - 1;
      if (left <= 0) this.perIp.delete(ip);
      else this.perIp.set(ip, left);
    };
    socket.once('close', release);
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const token = readCookie(request.headers.cookie, this.deps.cookieName);
      const user = await auth.authenticate(token);
      if (!user || !token) {
        release();
        return refuse(401, 'Unauthorized');
      }
      const world = this.world(url.searchParams.get('world') ?? '');
      const characterId = url.searchParams.get('character') ?? '';
      const choice = url.searchParams.get('campus');
      if (
        !world ||
        !/^[0-9a-f-]{36}$/i.test(characterId) ||
        (choice !== null && !isCampusId(choice))
      ) {
        release();
        return refuse(400, 'Bad Request');
      }
      // An earlier session's save must land before this one loads.
      await this.retire(user.id, 'replaced');
      const character = await players.character(user.id, characterId).catch(() => null);
      if (!character) {
        release();
        return refuse(404, 'Not Found');
      }
      const [state, graph] = await Promise.all([players.loadState(user.id), social.graph(user.id)]);
      if (socket.destroyed) return;
      this.server.handleUpgrade(request, socket, head, (ws) => {
        const connection = new Connection(
          ws,
          user,
          character.id,
          character.name,
          world.id,
          token,
          this.traffic,
          config.rateLimitScale,
        );
        connection.friends = new Set(graph.friends);
        connection.blocked = new Set(graph.blocked);
        connection.groupId = graph.groupId;
        if (this.stopping) return connection.kick('shutdown');
        // Two tabs can pass the retire step together; the later one wins here.
        const twin = this.byUser.get(user.id);
        if (twin) this.drop(twin, 'replaced');
        if (world.connections.size >= world.capacity) return connection.kick('full');
        this.admit(connection, world, {
          ...state,
          appearance: character.appearance,
          ...(choice ? { campus: choice } : {}),
          save:
            character.x === null || character.y === null || character.z === null
              ? null
              : {
                  zone: character.zone,
                  position: [character.x, character.y, character.z],
                  facing: character.facing,
                },
        });
      });
    } catch (error) {
      release();
      log.error({ err: error }, 'websocket admission failed');
      refuse(500, 'Internal Server Error');
    }
  }

  private admit(
    connection: Connection,
    world: WorldInstance,
    loaded: Pick<
      Parameters<WorldInstance['sim']['join']>[0],
      'progress' | 'inventory' | 'appearance' | 'save' | 'campus'
    >,
  ): void {
    const { user, socket } = connection;
    this.byUser.set(user.id, connection);
    world.connections.set(user.id, connection);
    const player = world.sim.join({
      id: user.id,
      name: connection.characterName,
      guest: user.isGuest,
      staff: isStaff(user.role),
      ...loaded,
    });
    connection.send({
      t: 'welcome',
      protocol: PROTOCOL_VERSION,
      self: publicView(player),
      world: { id: world.id, name: world.name, capacity: world.capacity },
      serverTime: Date.now() + this.deps.config.clockOffsetMs,
      players: world.sim.roster(user.id),
      zone: player.zone,
      openDoors: world.sim.openDoors(player.zone),
      progress: player.progress,
      inventory: player.inventory,
      online: true,
    });
    connection.send({ t: 'gatherings', list: world.sim.gatheringsFor(user.id) });
    socket.on('pong', () => {
      connection.alive = true;
    });
    socket.on('message', (data, binary) => this.receive(connection, world, data, binary));
    socket.on('close', () => this.drop(connection));
    this.announce(user.id);
    this.deps.log.info({ userId: user.id, world: world.id }, 'player joined');
  }

  /** Removes a connection from its world and queues its final save. Safe to call twice. */
  private drop(connection: Connection, reason?: Parameters<Connection['kick']>[0]): void {
    if (reason) connection.kick(reason);
    connection.closed = true;
    if (this.byUser.get(connection.id) !== connection) return;
    this.byUser.delete(connection.id);
    const world = this.world(connection.worldId);
    if (!world) return;
    this.save(connection, world);
    world.connections.delete(connection.id);
    world.dirty.delete(connection.id);
    world.sim.leave(connection.id);
    // Someone who comes straight back has a new page behind the same id. Without this their old
    // neighbours would keep a dead call and never place a new one.
    if (connection.voice) this.updateVoice();
    this.announce(connection.id);
    this.deps.log.info({ userId: connection.id, world: world.id }, 'player left');
  }

  private async retire(userId: string, reason: 'replaced'): Promise<void> {
    const existing = this.byUser.get(userId);
    if (existing) this.drop(existing, reason);
    await this.pendingSaves.get(userId);
  }

  private announce(userId: string): void {
    const friends = this.connections().filter((other) => other.friends.has(userId));
    for (const friend of friends) friend.send({ t: 'social', what: 'presence' });
  }

  // Saving

  private save(connection: Connection, world: WorldInstance): void {
    const player = world.sim.get(connection.id);
    if (!player) return;
    const { log, players } = this.deps;
    const input = {
      userId: player.id,
      characterId: connection.characterId,
      progress: player.progress,
      inventory: player.inventory,
      appearance: player.appearance,
      save: world.sim.saveOf(player),
    };
    // Saves for one player are chained so an older state can never overwrite a newer one.
    const previous = this.pendingSaves.get(player.id) ?? Promise.resolve();
    const task = previous
      .then(() => players.saveState(input))
      .catch((error: unknown) => {
        log.error({ err: error, userId: input.userId }, 'save failed');
        if (this.byUser.has(input.userId)) world.dirty.add(input.userId);
      })
      .finally(() => {
        if (this.pendingSaves.get(input.userId) === task) this.pendingSaves.delete(input.userId);
      });
    this.pendingSaves.set(player.id, task);
  }

  private flush(): void {
    for (const world of this.worlds) {
      for (const userId of world.dirty) {
        const connection = this.byUser.get(userId);
        if (connection) this.save(connection, world);
      }
      world.dirty.clear();
    }
  }

  // Messages

  private receive(
    connection: Connection,
    world: WorldInstance,
    data: RawData,
    binary: boolean,
  ): void {
    if (connection.closed) return;
    const bytes = Buffer.isBuffer(data)
      ? data
      : Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.from(data);
    this.traffic.received(bytes.byteLength);
    if (binary) {
      if (!connection.inputBucket.take()) return connection.strike();
      const frame = decodeInputs(bytes);
      if (!frame) return connection.strike();
      world.sim.receiveInputs(connection.id, frame.firstSeq, frame.inputs);
      return;
    }
    const message = parseClientMessage(bytes.toString('utf8'));
    if (!message) return connection.strike();
    const bucket = message.t === 'rtc' ? connection.signalBucket : connection.jsonBucket;
    if (!bucket.take()) return connection.strike();
    try {
      this.route(connection, world, message);
    } catch (error) {
      this.deps.log.error({ err: error, type: message.t }, 'message handling failed');
    }
  }

  private route(connection: Connection, world: WorldInstance, message: ClientMessage): void {
    switch (message.t) {
      case 'ping':
        connection.send({
          t: 'pong',
          time: message.time,
          serverTime: Date.now() + this.deps.config.clockOffsetMs,
        });
        return;
      case 'chat':
        void this.chat(connection, world, message).catch((error: unknown) =>
          this.deps.log.error({ err: error }, 'chat failed'),
        );
        return;
      case 'voice':
        connection.voice = message.enabled;
        connection.mic = message.enabled && message.mic;
        // Pairing itself runs on a timer; only leaving takes effect at once.
        if (!message.enabled) this.clearVoice(connection);
        return;
      case 'rtc': {
        // Signals only pass between players the server itself has paired up.
        const target = world.connections.get(message.to);
        if (
          !target ||
          !connection.voicePeers.has(target.id) ||
          !target.voicePeers.has(connection.id)
        )
          return;
        target.send({ t: 'rtc', from: connection.id, signal: message.signal });
        return;
      }
      default:
        world.sim.handle(connection.id, message);
    }
  }

  private async chat(
    connection: Connection,
    world: WorldInstance,
    message: Extract<ClientMessage, { t: 'chat' }>,
  ): Promise<void> {
    const refuse = (reason: string): void => connection.send({ t: 'chat-error', reason });
    const text = maskProfanity(cleanText(message.text));
    if (!text) return;
    if (connection.muted) return refuse('You are muted for now.');
    if (!connection.chatBucket.take()) return refuse('Slow down a little.');
    if (connection.lastTexts.length >= 2 && connection.lastTexts.every((last) => last === text))
      return refuse('You already said that.');
    connection.lastTexts = [...connection.lastTexts.slice(-1), text];
    const { social } = this.deps;
    const from = { id: connection.id, name: connection.characterName };
    if (message.channel === 'local') {
      this.remember(connection, text);
      const payload = {
        t: 'chat' as const,
        message: { id: randomUUID(), channel: 'local' as const, from, text, at: Date.now() },
      };
      connection.send(payload);
      for (const other of world.connections.values())
        if (
          other !== connection &&
          !other.blocked.has(connection.id) &&
          world.sim.distanceBetween(connection.id, other.id) <= LOCAL_CHAT_RANGE
        )
          other.send(payload);
      return;
    }
    if (message.channel === 'group') {
      const { groupId } = connection;
      if (!groupId) return refuse('Join a group first.');
      this.remember(connection, text);
      const stored = await social.storeMessage(connection.user, text, { groupId });
      for (const other of this.connections())
        if (other.groupId === groupId && !other.blocked.has(connection.id))
          other.send({ t: 'chat', message: stored });
      return;
    }
    if (!message.to) return refuse('Pick someone to message.');
    const problem = await social.directMessageProblem(connection.user, message.to);
    if (problem) return refuse(problem);
    this.remember(connection, text);
    const stored = await social.storeMessage(connection.user, text, { recipientId: message.to });
    connection.send({ t: 'chat', message: stored });
    const target = this.byUser.get(message.to);
    if (target) target.send({ t: 'chat', message: stored });
    else
      await social.notify(message.to, 'message', `${connection.user.username} sent you a message.`);
  }

  private remember(connection: Connection, text: string): void {
    connection.spoken.push({ text, at: Date.now() });
    if (connection.spoken.length > 20) connection.spoken.shift();
  }

  /** What a player recently said, for a report filed against them. */
  evidence(userId: string): { text: string; at: number }[] {
    return this.byUser.get(userId)?.spoken.slice(-10) ?? [];
  }

  // Voice

  private voiceAllowed(a: Connection, b: Connection): boolean {
    if (a.blocked.has(b.id) || b.blocked.has(a.id) || a.muted || b.muted) return false;
    const accepts = (listener: Connection, speaker: Connection): boolean =>
      listener.privacy.voice === 'everyone' || listener.friends.has(speaker.id);
    return accepts(a, b) && accepts(b, a);
  }

  /**
   * Pairs up players who opted in, are close together, and allow each other. Two people who both
   * only listen have nothing to send, so they are left out.
   */
  updateVoice(): void {
    for (const world of this.worlds) {
      const speakers = [...world.connections.values()].filter((connection) => connection.voice);
      const wanted = new Map(
        speakers.map((connection) => [
          connection.id,
          new Set(
            selectVoicePeers(
              speakers
                .filter(
                  (other) =>
                    other !== connection &&
                    (connection.mic || other.mic) &&
                    this.voiceAllowed(connection, other),
                )
                .map((other) => ({
                  id: other.id,
                  distance: world.sim.distanceBetween(connection.id, other.id),
                  connected: connection.voicePeers.has(other.id),
                })),
            ),
          ),
        ]),
      );
      for (const connection of speakers) {
        const mutual = [...(wanted.get(connection.id) ?? [])].filter((id) =>
          wanted.get(id)?.has(connection.id),
        );
        connection.voicePeers.clear();
        for (const id of mutual) connection.voicePeers.add(id);
        const message: Extract<ServerMessage, { t: 'voice-peers' }> = {
          t: 'voice-peers',
          peers: mutual.sort().map((id) => ({
            id,
            // Exactly one side of each pair makes the offer.
            initiator: connection.id < id,
            mic: world.connections.get(id)?.mic ?? false,
          })),
          restricted: connection.muted,
        };
        const text = JSON.stringify(message);
        const nothingYet = !connection.voiceSent && mutual.length === 0 && !connection.muted;
        if (nothingYet || text === connection.voiceSent) continue;
        connection.voiceSent = text;
        connection.send(message);
      }
    }
  }

  private clearVoice(connection: Connection): void {
    connection.voicePeers.clear();
    connection.voiceSent = '';
    connection.send({ t: 'voice-peers', peers: [], restricted: connection.muted });
    this.updateVoice();
  }

  // Reacting to account and social changes

  private subscribe(): void {
    const { bus, players } = this.deps;
    bus.on('social', ({ userId, what }) => this.byUser.get(userId)?.send({ t: 'social', what }));
    bus.on('disconnect', ({ userId, reason }) => {
      const connection = this.byUser.get(userId);
      if (connection) this.drop(connection, reason);
    });
    bus.on('friendship', ({ a, b, active }) => {
      for (const [mine, theirs] of [
        [a, b],
        [b, a],
      ]) {
        const connection = this.byUser.get(mine);
        if (active) connection?.friends.add(theirs);
        else connection?.friends.delete(theirs);
      }
    });
    bus.on('group', ({ userId, groupId }) => {
      const connection = this.byUser.get(userId);
      if (!connection) return;
      connection.groupId = groupId;
      this.world(connection.worldId)?.sim.tellGatherings();
    });
    bus.on('block', ({ blocker, blocked, active }) => {
      const first = this.byUser.get(blocker);
      const second = this.byUser.get(blocked);
      for (const [connection, other] of [
        [first, blocked],
        [second, blocker],
      ] as const) {
        if (active) connection?.blocked.add(other);
        else connection?.blocked.delete(other);
      }
      if (first && second && first.worldId === second.worldId)
        this.world(first.worldId)?.sim.refreshVisibility(blocker, blocked);
      this.updateVoice();
    });
    bus.on('account', ({ userId, mutedUntil }) => {
      const connection = this.byUser.get(userId);
      if (!connection) return;
      if (mutedUntil !== undefined) connection.user = { ...connection.user, mutedUntil };
      void players
        .find(userId)
        .then((user) => {
          if (user) connection.user = user;
          this.updateVoice();
        })
        .catch((error: unknown) => this.deps.log.error({ err: error }, 'account refresh failed'));
    });
    bus.on('character', ({ userId, characterId, appearance }) => {
      const connection = this.byUser.get(userId);
      if (connection?.characterId !== characterId) return;
      // Renamed, restyled, or deleted outside the game: rejoin with fresh data. The final save
      // must carry the new look, not put the old one back.
      const player = this.world(connection.worldId)?.sim.get(userId);
      if (player && appearance) player.appearance = appearance;
      this.drop(connection, 'replaced');
    });
  }

  private heartbeat(): void {
    for (const connection of this.byUser.values()) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.forgive();
      connection.socket.ping();
    }
  }

  /** Catches sessions that expired or were revoked while a socket stayed open. */
  private async revalidate(): Promise<void> {
    for (const connection of this.connections()) {
      try {
        const user = await this.deps.auth.authenticate(connection.token);
        if (user) connection.user = user;
        else this.drop(connection, 'signed-out');
      } catch (error) {
        this.deps.log.error({ err: error }, 'session revalidation failed');
      }
    }
  }

  /** Stops accepting players, tells everyone, and waits for every save. */
  async stop(): Promise<void> {
    this.stopping = true;
    for (const timer of this.timers) clearInterval(timer);
    for (const world of this.worlds) world.stop();
    for (const connection of this.connections()) this.drop(connection, 'shutdown');
    await Promise.allSettled(this.pendingSaves.values());
    this.server.close();
  }
}

const isStaff = (role: Role): boolean => role !== 'player';

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(';') ?? []) {
    const separator = part.indexOf('=');
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return undefined;
}
