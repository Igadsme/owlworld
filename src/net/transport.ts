import type { Appearance } from '../../shared/core/appearance';
import { appearanceSchema, DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { readProgress, type Progress } from '../../shared/activities/quests';
import type { Inventory } from '../../shared/activities/items';
import type { CampusId } from '../../shared/world/types';
import { STEP_MS } from '../../shared/sim/WorldSim';
import { WorldSim, publicView, type PlayerSave } from '../../shared/sim/WorldSim';
import { decodeInputs, decodeSnapshot, type Snapshot } from '../../shared/protocol/binary';
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from '../../shared/protocol/messages';

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface TransportEvents {
  message: (message: ServerMessage) => void;
  snapshot: (snapshot: Snapshot) => void;
  state: (state: ConnectionState, detail?: { attempt: number; retryInMs: number }) => void;
}

/** The game talks to a server or to a simulation in this tab through the same interface. */
export interface Transport {
  readonly online: boolean;
  start: (events: TransportEvents) => void;
  send: (message: ClientMessage) => void;
  sendInputs: (frame: ArrayBuffer) => void;
  close: () => void;
}

const RETRY_MS = [500, 1000, 2000, 4000, 8000, 8000, 8000, 8000];

export class OnlineTransport implements Transport {
  readonly online = true;
  private socket: WebSocket | null = null;
  private events: TransportEvents | null = null;
  private attempt = 0;
  private stopped = false;
  private timer = 0;

  constructor(
    private readonly world: string,
    private readonly character: string,
    /** Where to arrive. Only the first connection asks; a dropped one picks up where it was. */
    private campus?: CampusId,
  ) {}

  start(events: TransportEvents): void {
    this.events = events;
    this.open();
  }

  private open(): void {
    if (this.stopped) return;
    this.events?.state(this.attempt === 0 ? 'connecting' : 'reconnecting', {
      attempt: this.attempt,
      retryInMs: 0,
    });
    const url = new URL('/ws', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('world', this.world);
    url.searchParams.set('character', this.character);
    if (this.campus) url.searchParams.set('campus', this.campus);
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (typeof event.data !== 'string') {
        const snapshot = decodeSnapshot(event.data);
        if (snapshot) this.events?.snapshot(snapshot);
        return;
      }
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.t === 'welcome') {
        this.attempt = 0;
        delete this.campus;
        this.events?.state('open');
      }
      // A restart is the one removal that is worth coming back from.
      if (message.t === 'kicked' && message.reason !== 'shutdown') this.stopped = true;
      this.events?.message(message);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.stopped) {
        this.events?.state('closed');
        return;
      }
      if (this.attempt >= RETRY_MS.length) {
        this.stopped = true;
        this.events?.state('closed');
        return;
      }
      const retryInMs = RETRY_MS[this.attempt] * (0.8 + Math.random() * 0.4);
      this.attempt += 1;
      this.events?.state('reconnecting', { attempt: this.attempt, retryInMs });
      this.timer = window.setTimeout(() => this.open(), retryInMs);
    };
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  sendInputs(frame: ArrayBuffer): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame);
  }

  close(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    this.socket?.close(1000);
  }

  /** Test seam: drops the connection the way a bad network would. */
  drop(): void {
    this.socket?.close(4000);
  }
}

const SOLO_KEY = 'owlworld.solo.v1';
export const SOLO_ID = 'solo';

export interface SoloSave {
  name: string;
  appearance: Appearance;
  progress: Progress;
  inventory: Inventory;
  save: PlayerSave | null;
}

export function readSolo(): SoloSave | null {
  try {
    const stored = JSON.parse(localStorage.getItem(SOLO_KEY) ?? 'null') as Partial<SoloSave> | null;
    if (!stored || typeof stored.name !== 'string') return null;
    const appearance = appearanceSchema.safeParse(stored.appearance);
    return {
      name: stored.name,
      appearance: appearance.success ? appearance.data : DEFAULT_APPEARANCE,
      progress: readProgress(stored.progress),
      inventory: stored.inventory ?? {},
      save: stored.save ?? null,
    };
  } catch {
    return null;
  }
}

export function writeSolo(save: SoloSave): void {
  try {
    localStorage.setItem(SOLO_KEY, JSON.stringify(save));
  } catch {
    // Private windows may refuse storage; solo play still works for the session.
  }
}

export function clearSolo(): void {
  try {
    localStorage.removeItem(SOLO_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Runs the same authoritative simulation as the server, in this tab, with progress saved locally. */
export class SoloTransport implements Transport {
  readonly online = false;
  readonly sim: WorldSim;
  /** Moves the simulation's clock. Only test builds touch it. */
  shift = 0;
  private events: TransportEvents | null = null;
  private timer = 0;
  private saveTimer = 0;
  private last = 0;
  private owed = 0;

  constructor(
    private readonly profile: SoloSave,
    private readonly campus?: CampusId,
  ) {
    this.sim = new WorldSim(
      {
        send: (_id, message) => this.events?.message(message),
        sendBinary: (_id, frame) => {
          const snapshot = decodeSnapshot(frame);
          if (snapshot)
            this.events?.snapshot({ ...snapshot, serverTime: snapshot.serverTime - this.shift });
        },
        dirty: () => this.save(),
      },
      () => Date.now() + this.shift,
    );
  }

  start(events: TransportEvents): void {
    this.events = events;
    const player = this.sim.join({
      id: SOLO_ID,
      name: this.profile.name,
      appearance: this.profile.appearance,
      guest: true,
      staff: false,
      progress: this.profile.progress,
      inventory: this.profile.inventory,
      save: this.profile.save,
      ...(this.campus ? { campus: this.campus } : {}),
    });
    events.state('open');
    events.message({
      t: 'welcome',
      protocol: PROTOCOL_VERSION,
      self: publicView(player),
      world: { id: 'solo', name: 'Solo', capacity: 1 },
      serverTime: Date.now(),
      players: [],
      zone: player.zone,
      openDoors: [],
      progress: player.progress,
      inventory: player.inventory,
      online: false,
    });
    this.last = performance.now();
    this.timer = window.setInterval(() => this.advance(), STEP_MS);
    this.saveTimer = window.setInterval(() => this.save(), 10_000);
    window.addEventListener('pagehide', this.save);
  }

  private advance(): void {
    const now = performance.now();
    // After a background pause, skip ahead rather than replaying minutes of ticks.
    this.owed = Math.min(this.owed + now - this.last, STEP_MS * 6);
    this.last = now;
    while (this.owed >= STEP_MS) {
      this.owed -= STEP_MS;
      this.sim.step();
    }
  }

  private readonly save = (): void => {
    const player = this.sim.get(SOLO_ID);
    if (!player) return;
    writeSolo({
      name: player.name,
      appearance: player.appearance,
      progress: player.progress,
      inventory: player.inventory,
      save: this.sim.saveOf(player),
    });
  };

  send(message: ClientMessage): void {
    if (message.t === 'ping')
      this.events?.message({ t: 'pong', time: message.time, serverTime: Date.now() });
    else if (message.t === 'chat') {
      if (message.channel === 'local')
        this.events?.message({
          t: 'chat',
          message: {
            id: `solo-${Date.now()}`,
            channel: 'local',
            from: { id: SOLO_ID, name: this.profile.name },
            text: message.text,
            at: Date.now(),
          },
        });
      else this.events?.message({ t: 'chat-error', reason: 'Messages need an online campus.' });
    } else this.sim.handle(SOLO_ID, message);
  }

  sendInputs(frame: ArrayBuffer): void {
    const decoded = decodeInputs(frame);
    if (decoded) this.sim.receiveInputs(SOLO_ID, decoded.firstSeq, decoded.inputs);
  }

  close(): void {
    window.clearInterval(this.timer);
    window.clearInterval(this.saveTimer);
    window.removeEventListener('pagehide', this.save);
    this.save();
    this.sim.leave(SOLO_ID);
    this.events?.state('closed');
  }
}
