import { type SimHooks, STEP_MS, WorldSim } from '../../../shared/sim/WorldSim';
import type { WorldSummary } from '../../../shared/protocol/api';
import type { Connection } from './Connection';

const MAX_CATCH_UP = 5;

/** Runs one WorldSim on a drift-free clock and tracks who is connected to it. */
export class WorldInstance {
  readonly connections = new Map<string, Connection>();
  readonly sim: WorldSim;
  readonly dirty = new Set<string>();
  tickMs = 0;
  tickMaxMs = 0;
  private timer: NodeJS.Timeout | null = null;
  private next = 0;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly capacity: number,
    clock: () => number,
    hooks: {
      activity: (userId: string, kind: string, ref: string) => void;
      line?: SimHooks['line'];
    },
    private readonly onError: (error: unknown) => void,
  ) {
    this.sim = new WorldSim(
      {
        send: (id, message) => this.connections.get(id)?.send(message),
        sendBinary: (id, frame) => this.connections.get(id)?.sendBinary(frame),
        dirty: (player) => this.dirty.add(player.id),
        activity: (player, kind, ref) => hooks.activity(player.id, kind, ref),
        grouped: (a, b) => {
          const group = this.connections.get(a)?.groupId;
          return Boolean(group) && group === this.connections.get(b)?.groupId;
        },
        ...(hooks.line ? { line: hooks.line } : {}),
        hidden: (a, b) => this.connections.get(a)?.blocked.has(b) ?? false,
      },
      clock,
    );
  }

  start(): void {
    this.next = performance.now() + STEP_MS;
    this.schedule();
  }

  private schedule(): void {
    this.timer = setTimeout(() => this.run(), Math.max(0, this.next - performance.now()));
  }

  private run(): void {
    let steps = 0;
    while (performance.now() >= this.next && steps < MAX_CATCH_UP) {
      const started = performance.now();
      try {
        this.sim.step();
      } catch (error) {
        this.onError(error);
      }
      const elapsed = performance.now() - started;
      this.tickMs = this.tickMs * 0.98 + elapsed * 0.02;
      this.tickMaxMs = Math.max(this.tickMaxMs * 0.999, elapsed);
      this.next += STEP_MS;
      steps += 1;
    }
    // After a long stall, drop the backlog instead of fast-forwarding everyone.
    if (performance.now() > this.next + STEP_MS * MAX_CATCH_UP)
      this.next = performance.now() + STEP_MS;
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  summary(): WorldSummary {
    return {
      id: this.id,
      name: this.name,
      players: this.connections.size,
      capacity: this.capacity,
    };
  }
}
