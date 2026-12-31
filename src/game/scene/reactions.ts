import type { ClipName } from '../character/poses';

/** How far away people notice something, in metres. */
const SEEN = 7;
const HEARD = 24;
/** Seconds that an answer lasts, and how long a horn turns heads. */
const ANSWER = 2.4;
const STARTLED = 2;

/** What somebody else does when a player does this next to them. */
const ANSWERS: Partial<Record<ClipName, ClipName>> = {
  wave: 'wave',
  cheer: 'clap',
  clap: 'clap',
  dance: 'clap',
  laugh: 'laugh',
};

interface Act {
  clip: ClipName;
  since: number;
  x: number;
  y: number;
  z: number;
}

export interface Reaction {
  clip?: ClipName;
  /** Where to look, and to turn to when an answer goes with it. */
  toward: readonly [number, number, number];
}

/**
 * Lets the crowd answer what players do around it: wave back, clap along, laugh, and look round at
 * a horn. It only shows on this screen, but follows from who the people are, so others see much
 * the same.
 */
export class Reactions {
  private readonly acts = new Map<string, Act>();
  private horn: Omit<Act, 'clip'> | null = null;

  /** Says what a player is doing now. */
  see(id: string, clip: ClipName, x: number, y: number, z: number, now: number): void {
    if (!ANSWERS[clip]) {
      this.acts.delete(id);
      return;
    }
    const known = this.acts.get(id);
    if (known?.clip === clip) Object.assign(known, { x, y, z });
    else this.acts.set(id, { clip, since: now, x, y, z });
  }

  hear(x: number, y: number, z: number, now: number): void {
    this.horn = { since: now, x, y, z };
  }

  clear(): void {
    this.acts.clear();
    this.horn = null;
  }

  /** What somebody at a place does about it. One in four is too shy, or too busy, to answer. */
  answer(seed: number, x: number, y: number, z: number, now: number): Reaction | null {
    let nearest: Act | null = null;
    let best = SEEN;
    for (const act of this.acts.values()) {
      const away = Math.hypot(act.x - x, act.z - z);
      if (away >= best || Math.abs(act.y - y) > 2.5) continue;
      best = away;
      nearest = act;
    }
    if (nearest) {
      const wait = 0.5 + (seed % 9) * 0.12;
      const passed = now - nearest.since - wait;
      const toward = [nearest.x, nearest.y + 1.6, nearest.z] as const;
      if (passed > 0 && passed < ANSWER && seed % 4 !== 3)
        return { clip: ANSWERS[nearest.clip]!, toward };
      if (passed > -0.3) return { toward };
    }
    const { horn } = this;
    if (horn && now - horn.since < STARTLED && Math.hypot(horn.x - x, horn.z - z) < HEARD)
      return { toward: [horn.x, horn.y + 1, horn.z] };
    return null;
  }
}
