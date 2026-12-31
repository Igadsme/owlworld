import { clamp } from '../../../shared/core/math';
import { BONE } from './rig';

/**
 * What a face can do. Brows and the corners of the mouth are bones of our own that slide, placed
 * where the shapes in the people file move the skin most. The jaw and the lids came with the file.
 */
export interface Expression {
  /** -1 mouth corners down, 1 a wide smile. */
  smile: number;
  /** 0 to 1: how far the jaw drops. */
  open: number;
  /** -1 rounded lips as in "oo", 1 stretched lips as in "ee". */
  wide: number;
  /** -1 a frown, 1 raised brows. */
  brows: number;
  /** One brow higher than the other. */
  doubt: number;
  /** 0 to 1: lids drawn together, as in laughing or bright sun. */
  squint: number;
}
export const calm = (): Expression => ({
  smile: 0,
  open: 0,
  wide: 0,
  brows: 0,
  doubt: 0,
  squint: 0,
});

/** What somebody's mouth is doing right now, read from their voice. */
export interface Mouth {
  open: number;
  wide: number;
}

/** Writes an expression into the bone angles, and slides in metres for the face bones. */
export function writeFace(out: Float32Array, face: Expression): void {
  const smile = clamp(face.smile, -1, 1);
  const wide = clamp(face.wide, -1, 1);
  const open = clamp(face.open, 0, 1);
  out[BONE.jaw * 3] += open * 0.2;
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const corner = BONE[`corner${side}`] * 3;
    out[corner] += sign * (smile * 0.0045 + wide * 0.0042);
    // Corners go down with the jaw, about halfway.
    out[corner + 1] += (smile > 0 ? smile * 0.0095 : smile * 0.005) - open * 0.006;
    out[corner + 2] +=
      -Math.abs(smile) * 0.006 - Math.max(0, wide) * 0.003 + Math.max(0, -wide) * 0.005;
    const brow = BONE[`brow${side}`] * 3;
    const raise = clamp(face.brows + face.doubt * sign, -1, 1);
    out[brow] += raise < 0 ? sign * raise * 0.003 : 0;
    out[brow + 1] += raise * (raise > 0 ? 0.0065 : 0.0045);
    out[brow + 2] += raise * 0.001;
    out[BONE[`lid${side}`] * 3] +=
      clamp(face.squint - Math.max(0, face.brows) * 0.25, -0.12, 0.8) * 0.3;
  }
}
