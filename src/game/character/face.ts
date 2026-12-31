import { clamp, smoothstep } from '../../../shared/core/math';
import type { PeopleLibrary } from './library';
import { BONE, BONES, FIRST_SLIDING } from './rig';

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

/** Hands part of the skin's grip over to the sliding bones. Changes the library it is given. */
export function articulate(library: PeopleLibrary): PeopleLibrary {
  const { rest, shapes, boneIndex, boneWeight } = library;
  const claim = (shape: string, bone: 'brow' | 'corner', most: number): void => {
    const { at, by } = shapes.get(shape)!;
    const size = Float32Array.from(at, (_, i) =>
      Math.hypot(by[i * 3], by[i * 3 + 1], by[i * 3 + 2]),
    );
    const top = size.reduce((a, b) => Math.max(a, b), 0);
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const to = BONE[`${bone}${side}`];
      let anchor = 0;
      let best = -1;
      at.forEach((offset, i) => {
        // The middle of the face follows both sides a little, so nothing tears there.
        const x = rest[offset] * sign;
        const share = (size[i] / top) * smoothstep(-0.12, 0.12, x) * most;
        if (x > 0.1 && share > best) {
          best = share;
          anchor = offset / 3;
        }
        give(boneIndex, boneWeight, (offset / 3) * 4, to, Math.round(share * 255));
      });
      library.bones[to] = { name: BONES[to], parent: BONE.head, joint: [anchor] };
    }
  };
  if (library.bones.length === FIRST_SLIDING) {
    claim('eyebrows-trans-down', 'brow', 0.95);
    claim('grin', 'corner', 0.9);
    // Hair swings about the middle of the head, between the eyes and the top of the neck.
    const about = [BONE.eyeL, BONE.eyeR, BONE.head].map((bone) => library.bones[bone].joint);
    const most = Math.max(...about.map((joint) => joint.length));
    library.bones[BONE.mane] = {
      name: 'mane',
      parent: BONE.head,
      joint: about.flatMap((joint, i) =>
        Array.from({ length: i === 2 ? most * 2 : most }, (_, v) => joint[v % joint.length]),
      ),
    };
  }
  return library;
}

/** Gives one bone a share of a vertex and takes it from the others in proportion. */
function give(
  index: Uint8Array,
  weight: Uint8Array,
  at: number,
  bone: number,
  share: number,
): void {
  if (share < 3) return;
  let least = 0;
  for (let k = 1; k < 4; k += 1) if (weight[at + k] < weight[at + least]) least = k;
  const others = 255 - weight[at + least];
  let left = 255 - share;
  let main = -1;
  for (let k = 0; k < 4; k += 1) {
    if (k === least) continue;
    weight[at + k] = Math.floor((weight[at + k] / others) * (255 - share));
    left -= weight[at + k];
    if (main < 0 || weight[at + k] > weight[at + main]) main = k;
  }
  weight[at + main] += left;
  index[at + least] = bone;
  weight[at + least] = share;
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
