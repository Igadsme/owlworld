import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Gateway } from './realtime/Gateway';

const loop = monitorEventLoopDelay({ resolution: 20 });
loop.enable();

/** Keeps the last few unexpected errors in memory for the admin overview. */
export class ErrorLog {
  private readonly entries: { at: string; message: string; where: string }[] = [];
  private cpu = process.cpuUsage();
  private sampledAt = performance.now();

  record(error: unknown, where: string): void {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.entries.unshift({ at: new Date().toISOString(), message: message.slice(0, 300), where });
    this.entries.length = Math.min(this.entries.length, 30);
  }

  recent(): { at: string; message: string; where: string }[] {
    return [...this.entries];
  }

  /** CPU use since the previous call, as a percentage of one core. */
  cpuPercent(): number {
    const now = performance.now();
    const used = process.cpuUsage(this.cpu);
    const elapsed = Math.max(1, now - this.sampledAt);
    this.cpu = process.cpuUsage();
    this.sampledAt = now;
    return Math.round((used.user + used.system) / 10 / elapsed);
  }
}

/** Prometheus text format, written by hand to avoid a dependency for a dozen gauges. */
export function renderMetrics(gateway: Gateway): string {
  const memory = process.memoryUsage();
  const lines: string[] = [];
  const metric = (
    name: string,
    type: 'gauge' | 'counter',
    help: string,
    values: [string, number][],
  ): void => {
    lines.push(`# HELP owlworld_${name} ${help}`, `# TYPE owlworld_${name} ${type}`);
    for (const [labels, value] of values) lines.push(`owlworld_${name}${labels} ${value}`);
  };
  const perWorld = (read: (world: Gateway['worlds'][number]) => number): [string, number][] =>
    gateway.worlds.map((world) => [`{world="${world.id}"}`, read(world)]);
  metric(
    'players',
    'gauge',
    'Connected players.',
    perWorld((world) => world.connections.size),
  );
  metric(
    'tick_ms',
    'gauge',
    'Smoothed simulation tick time.',
    perWorld((world) => world.tickMs),
  );
  metric(
    'tick_max_ms',
    'gauge',
    'Slowly decaying worst tick.',
    perWorld((world) => world.tickMaxMs),
  );
  metric('voice_players', 'gauge', 'Players with voice on.', [
    ['', gateway.connections().filter((connection) => connection.voice).length],
  ]);
  metric('bytes_sent_total', 'counter', 'WebSocket bytes sent.', [['', gateway.traffic.bytesSent]]);
  metric('bytes_received_total', 'counter', 'WebSocket bytes received.', [
    ['', gateway.traffic.bytesReceived],
  ]);
  metric('messages_rejected_total', 'counter', 'Malformed or excessive messages.', [
    ['', gateway.traffic.rejected],
  ]);
  metric('event_loop_p99_ms', 'gauge', 'Event loop delay, 99th percentile.', [
    ['', loop.percentile(99) / 1e6],
  ]);
  metric('memory_rss_bytes', 'gauge', 'Resident memory.', [['', memory.rss]]);
  metric('uptime_seconds', 'gauge', 'Process uptime.', [['', process.uptime()]]);
  return `${lines.join('\n')}\n`;
}
