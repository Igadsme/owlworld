import * as THREE from 'three';
import type { Sex } from './motion';
import { BONE, type BoneName } from './rig';

/**
 * Everything people do on the spot, recorded from real people: standing about, talking, listening,
 * waving, sitting. scripts/assets/motion.ts writes the file. It arrives a moment after the game
 * has started; until then the drawn poses in `poses.ts` stand in for it.
 */
export type ActKind =
  | 'idle'
  | 'talk'
  | 'listen'
  | 'phone'
  | 'call'
  | 'wave'
  | 'cheer'
  | 'clap'
  | 'laugh'
  | 'shrug'
  | 'dance'
  | 'stretch'
  | 'think'
  | 'sit';

export interface Act {
  act: ActKind;
  sex: Sex;
  frames: number;
  seconds: number;
  /** Where its numbers start. */
  at: number;
}
interface Header {
  bones: BoneName[];
  curls: BoneName[];
  clips: Act[];
}

const TURN = 1 / 32767;
const PLACE = 1 / 10000;

/** Which part of a body an act moves. */
export type Part = 'all' | 'upper' | 'lower';
const LOWER = /^(hips|spine|thigh|shin|foot)/;

const a = new THREE.Quaternion();
const b = new THREE.Quaternion();
const e = new THREE.Euler();

/** The angles with the least turning and tilting that make up this turn. */
export function writeTurn(pose: Float32Array, bone: number, q: THREE.Quaternion): void {
  e.setFromQuaternion(q, 'YXZ');
  let { x, y, z } = e;
  if (Math.abs(y) + Math.abs(z) > Math.PI) {
    x = (x > 0 ? Math.PI : -Math.PI) - x;
    y -= Math.sign(y) * Math.PI;
    z -= Math.sign(z) * Math.PI;
  }
  pose[bone * 3] = x;
  pose[bone * 3 + 1] = y;
  pose[bone * 3 + 2] = z;
}

export class Repertoire {
  private readonly bones: number[];
  private readonly lower: boolean[];
  private readonly curls: number[];
  private readonly row: number;
  private readonly clips = new Map<string, Act[]>();
  private readonly data: Int16Array;

  constructor(file: ArrayBuffer) {
    const length = new DataView(file).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as Header;
    this.data = new Int16Array(file, 4 + length);
    this.bones = header.bones.map((name) => BONE[name]);
    this.lower = header.bones.map((name) => LOWER.test(name));
    this.curls = header.curls.map((name) => BONE[name]);
    this.row = this.bones.length * 3 + 3 + this.curls.length;
    for (const clip of header.clips) {
      const key = `${clip.sex}/${clip.act}`;
      this.clips.set(key, [...(this.clips.get(key) ?? []), clip]);
    }
  }

  of(act: ActKind, sex: Sex): readonly Act[] {
    return this.clips.get(`${sex}/${act}`) ?? [];
  }

  /**
   * Writes one moment into a pose. Returns how far the hips are from where they are when
   * somebody stands straight, as a share of their height above the ground.
   */
  write(
    pose: Float32Array,
    clip: Act,
    second: number,
    part: Part = 'all',
  ): [side: number, up: number, ahead: number] {
    const { data, row } = this;
    const place = Math.min(Math.max(second / clip.seconds, 0), 1) * (clip.frames - 1);
    const frame = Math.min(Math.floor(place), clip.frames - 2);
    const f = place - frame;
    const from = clip.at + frame * row;
    const to = from + row;
    const read = (q: THREE.Quaternion, at: number): THREE.Quaternion => {
      const x = data[at] * TURN;
      const y = data[at + 1] * TURN;
      const z = data[at + 2] * TURN;
      return q.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)));
    };
    for (let n = 0; n < this.bones.length; n += 1) {
      if (part !== 'all' && this.lower[n] !== (part === 'lower')) continue;
      writeTurn(pose, this.bones[n], read(a, from + n * 3).slerp(read(b, to + n * 3), f));
    }
    const value = (n: number): number =>
      (data[from + n] + (data[to + n] - data[from + n]) * f) * PLACE;
    const rest = this.bones.length * 3;
    if (part !== 'lower')
      for (let n = 0; n < this.curls.length; n += 1)
        pose[this.curls[n] * 3 + 2] = value(rest + 3 + n);
    return [value(rest), value(rest + 1), value(rest + 2)];
  }
}

let known: Repertoire | null = null;
export const repertoire = (): Repertoire | null => known;

/** Fetches the recordings once. Without them people still move, only less like people. */
export async function learnActs(): Promise<void> {
  if (known) return;
  const loader = new THREE.FileLoader().setResponseType('arraybuffer');
  known = new Repertoire((await loader.loadAsync('/assets/motion.bin')) as ArrayBuffer);
}
export function teachActs(file: ArrayBuffer | null): void {
  known = file ? new Repertoire(file) : null;
}
