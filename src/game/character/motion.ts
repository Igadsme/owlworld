import { BONE, type BoneName } from './rig';
import recorded from './motion.json';

/**
 * Motion recorded from real people, already turned into angles for our own bones.
 * scripts/assets/motion.ts writes motion.json from the recordings that come with Rocketbox.
 */
export type Recording = keyof typeof recorded.clips;
export type Sex = 'f' | 'm';

interface Track {
  duration: number;
  frames: number;
  data: Float32Array;
  /** The average frame, around which a movement can be made larger or smaller. */
  middle: Float32Array;
}

const BONE_AT = (recorded.bones as BoneName[]).map((name) => BONE[name] * 3);
/** Three angles per bone, then the hips: sideways, up, and ahead, in standing heights. */
export const ROW = BONE_AT.length * 3 + 3;
const SCALE = 1 / 5000;

function unpack({ duration, frames, data }: { duration: number; frames: number; data: string }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const values = Float32Array.from(new Int16Array(bytes.buffer), (v) => v * SCALE);
  const middle = new Float32Array(ROW);
  values.forEach((v, i) => (middle[i % ROW] += v / frames));
  return { duration, frames, data: values, middle };
}

const tracks = Object.fromEntries(
  Object.entries(recorded.clips).map(([name, clip]) => [name, unpack(clip)]),
) as Record<Recording, Track>;

export const lengthOf = (name: Recording): number => tracks[name].duration;

/**
 * Adds a share of a recording to a pose, and returns where the hips are. `at` runs from 0 to 1 and
 * wraps for loops. `size` scales the movement around its average.
 */
export function addRecording(
  pose: Float32Array,
  name: Recording,
  at: number,
  share: number,
  size = 1,
  once = false,
): [side: number, up: number, ahead: number] {
  const { frames, data, middle } = tracks[name];
  const place = once ? Math.min(Math.max(at, 0), 1) * (frames - 1) : (at - Math.floor(at)) * frames;
  const a = Math.min(Math.floor(place), frames - 1);
  const b = once ? Math.min(a + 1, frames - 1) : (a + 1) % frames;
  const f = place - a;
  const value = (i: number): number => {
    const from = data[a * ROW + i];
    const v = from + (data[b * ROW + i] - from) * f;
    return middle[i] + (v - middle[i]) * size;
  };
  for (let bone = 0; bone < BONE_AT.length; bone += 1)
    for (let axis = 0; axis < 3; axis += 1)
      pose[BONE_AT[bone] + axis] += value(bone * 3 + axis) * share;
  return [value(ROW - 3), value(ROW - 2), value(ROW - 1)];
}
