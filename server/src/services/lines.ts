import { z } from 'zod';
import type { Moment } from '../../../shared/npc/character';
import { maskProfanity } from '../../../shared/social/text';

/** Longest wait before the game says its own line instead. */
export const LINE_WAIT_MS = 1200;
const LINE_LENGTH = 240;
/** Lines asked for at once, over all worlds. */
const AT_ONCE = 8;

const answer = z.object({ line: z.string().trim().min(1).max(LINE_LENGTH) });

/**
 * Asks a service of the operator's choosing to put a scripted line into fresh words. It is off
 * unless NPC_LINES_URL is set. The service hears what the person of the campus is doing, never who
 * they talk to. Anything but a short, prompt, plain answer leaves the scripted line as it is.
 */
export function createLineWriter(
  { url, token }: { url: string; token: string | null },
  onError: (error: unknown) => void,
): (moment: Moment) => Promise<string | null> {
  let busy = 0;
  return async (moment) => {
    if (busy >= AT_ONCE) return null;
    busy += 1;
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(moment),
        signal: AbortSignal.timeout(LINE_WAIT_MS),
      });
      if (!response.ok) throw new Error(`The line service answered ${response.status}`);
      const { line } = answer.parse(await response.json());
      // The interface shows text as text, but links and line breaks have no place in small talk.
      return /https?:|www\.|[\p{Cc}<>]/u.test(line) ? null : maskProfanity(line);
    } catch (error) {
      onError(error);
      return null;
    } finally {
      busy -= 1;
    }
  };
}
