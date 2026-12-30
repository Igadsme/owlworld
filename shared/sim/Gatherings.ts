import { distance2d } from '../core/math';
import { HOUR_MS } from '../env/clock';
import type { Gathering } from '../protocol/messages';
import type { ZoneId } from '../world/types';

/** How long one lasts: five campus hours, which is ten minutes. */
export const GATHERING_MS = 5 * HOUR_MS;
/** Metres from the middle that still count as being there. */
export const GATHERING_REACH = 14;
/** The host may wander this far before it is over. */
const HOST_REACH = 40;
/** Somebody who ends one waits this long before calling the next. */
const REST_MS = 10_000;

interface Place {
  zone: ZoneId;
  position: readonly number[];
}

/** Get-togethers that players call. One for each host, gone when the host goes. */
export class Gatherings {
  private readonly held = new Map<string, Gathering>();
  private readonly rested = new Map<string, number>();

  get size(): number {
    return this.held.size;
  }

  /** Those a player may know about: not from people they are hidden from, nor private ones. */
  visible(allowed: (gathering: Gathering) => boolean): Gathering[] {
    return [...this.held.values()].filter(allowed);
  }

  of(host: string): Gathering | undefined {
    return this.held.get(host);
  }

  start(
    host: { id: string; name: string },
    place: Place,
    plan: Pick<Gathering, 'kind' | 'audience'>,
    now: number,
  ): boolean {
    if (this.held.has(host.id) || now < (this.rested.get(host.id) ?? -Infinity)) return false;
    const [x, y, z] = place.position.map((value) => Math.round(value * 10) / 10);
    this.held.set(host.id, {
      host: host.id,
      name: host.name,
      ...plan,
      zone: place.zone,
      x,
      y,
      z,
      until: now + GATHERING_MS,
      here: 1,
    });
    return true;
  }

  end(host: string, now: number): boolean {
    if (!this.held.delete(host)) return false;
    // Nobody waits any more after this, so the list stays as short as the number of hosts.
    for (const [id, until] of this.rested) if (until < now) this.rested.delete(id);
    this.rested.set(host, now + REST_MS);
    return true;
  }

  static near(gathering: Gathering, place: Place, reach = GATHERING_REACH): boolean {
    const [x, y, z] = place.position;
    return (
      place.zone === gathering.zone &&
      Math.abs(y - gathering.y) < 3 &&
      distance2d(x, z, gathering.x, gathering.z) < reach
    );
  }

  /** Ends what is over and counts who is there. True if anything changed. */
  step(
    now: number,
    whereIs: (host: string) => Place | null,
    count: (gathering: Gathering) => number,
  ): boolean {
    let changed = false;
    for (const [host, gathering] of this.held) {
      const place = whereIs(host);
      if (now >= gathering.until || !place || !Gatherings.near(gathering, place, HOST_REACH)) {
        this.end(host, now);
        changed = true;
        continue;
      }
      const here = count(gathering);
      if (here === gathering.here) continue;
      this.held.set(host, { ...gathering, here });
      changed = true;
    }
    return changed;
  }
}
