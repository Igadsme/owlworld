import type { WebSocket } from 'ws';
import type { Privacy } from '../../../shared/protocol/api';
import type { ServerMessage } from '../../../shared/protocol/messages';
import type { User } from '../db/schema';
import { TokenBucket } from '../services/limits';
import { privacyOf } from '../services/players';
import type { Traffic } from './traffic';

const MAX_BUFFERED = 512 * 1024;
const MAX_STRIKES = 25;

/** One authenticated socket plus the cached account data that permission checks read. */
export class Connection {
  readonly connectedAt = Date.now();
  readonly jsonBucket: TokenBucket;
  readonly inputBucket = new TokenBucket(60, 32);
  readonly signalBucket = new TokenBucket(120, 25);
  readonly chatBucket: TokenBucket;
  readonly voicePeers = new Set<string>();
  friends = new Set<string>();
  blocked = new Set<string>();
  groupId: string | null = null;
  voice = false;
  /** Whether this player said they have a working microphone, or only listens. */
  mic = false;
  /** The last voice pairing sent, so that only changes go out. */
  voiceSent = '';
  alive = true;
  closed = false;
  lastTexts: string[] = [];
  /** Recent chat lines, attached to reports so moderators see what was actually said. */
  readonly spoken: { text: string; at: number }[] = [];
  private strikes = 0;

  constructor(
    readonly socket: WebSocket,
    public user: User,
    readonly characterId: string,
    readonly characterName: string,
    readonly worldId: string,
    readonly token: string,
    private readonly traffic: Traffic,
    scale: number,
  ) {
    this.jsonBucket = new TokenBucket(40 * scale, 15 * scale);
    this.chatBucket = new TokenBucket(5 * scale, 0.7 * scale);
    // From the first moment: an unhandled socket error, even on one being refused, ends the process.
    socket.on('error', () => socket.terminate());
  }

  get id(): string {
    return this.user.id;
  }

  get privacy(): Privacy {
    return privacyOf(this.user);
  }

  get muted(): boolean {
    return this.user.mutedUntil !== null && this.user.mutedUntil.getTime() > Date.now();
  }

  send(message: ServerMessage): void {
    if (this.closed) return;
    const text = JSON.stringify(message);
    this.traffic.sent(text.length);
    this.socket.send(text);
  }

  /** Snapshots are disposable: a slow client skips frames instead of building a backlog. */
  sendBinary(frame: ArrayBuffer): void {
    if (this.closed || this.socket.bufferedAmount > 64 * 1024) {
      if (this.socket.bufferedAmount > MAX_BUFFERED) this.close(1013, 'too slow');
      return;
    }
    this.traffic.sent(frame.byteLength);
    this.socket.send(frame);
  }

  /** Called on each heartbeat, so that hiccups spread over an evening do not add up to a kick. */
  forgive(): void {
    this.strikes = Math.max(0, this.strikes - 1);
  }

  /** Counts a protocol violation. Repeat offenders are disconnected. */
  strike(): void {
    this.traffic.reject();
    this.strikes += 1;
    if (this.strikes >= MAX_STRIKES) this.close(1008, 'protocol violations');
  }

  kick(reason: Extract<ServerMessage, { t: 'kicked' }>['reason']): void {
    this.send({ t: 'kicked', reason });
    this.close(4000, reason);
  }

  close(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.close(code, reason);
    // A peer that never answers the close frame must not hold the socket open.
    setTimeout(() => this.socket.terminate(), 2_000).unref();
  }
}
