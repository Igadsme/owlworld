import { EventEmitter } from 'node:events';
import type { Appearance } from '../../../shared/core/appearance';

/**
 * In-process events that connect HTTP services to live connections. Running several server
 * processes later means backing this one class with Redis pub/sub or Postgres NOTIFY.
 */
export interface BusEvents {
  /** Something in a player's social graph changed. */
  social: { userId: string; what: 'friends' | 'groups' | 'notifications' | 'presence' };
  block: { blocker: string; blocked: string; active: boolean };
  friendship: { a: string; b: string; active: boolean };
  group: { userId: string; groupId: string | null };
  /** Close live connections and drop cached state. */
  disconnect: { userId: string; reason: 'restricted' | 'signed-out' };
  /** Mute, privacy, or role changed; live connections reload the account. */
  account: {
    userId: string;
    /** Set when a mute began or ended, so that it holds before the account has been read again. */
    mutedUntil?: Date | null;
  };
  /** Changed outside the game; `appearance` is missing when the character was deleted. */
  character: { userId: string; characterId: string; appearance?: Appearance };
}

export class Bus {
  private readonly emitter = new EventEmitter();

  emit<K extends keyof BusEvents>(event: K, payload: BusEvents[K]): void {
    this.emitter.emit(event, payload);
  }

  on<K extends keyof BusEvents>(event: K, listener: (payload: BusEvents[K]) => void): void {
    this.emitter.on(event, listener);
  }
}
