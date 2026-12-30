import * as THREE from 'three';
import { articulate } from './face';

/** One reusable piece of a person: skin, a garment, or hair. */
export interface PartData {
  tile: string;
  uv: Uint16Array;
  /** For each render vertex, the source vertex it shows. */
  vert: Uint16Array;
  lods: Uint16Array[];
  /** Fitting data. Absent for parts of the body itself, whose vertices are body vertices. */
  refs?: Uint16Array;
  mix?: Int16Array;
  off?: Int16Array;
  scale?: ([number, number, number] | null)[];
  hides?: Uint16Array;
}

export interface BoneData {
  name: string;
  parent: number;
  joint: number[];
}

export interface PeopleLibrary {
  /** Body vertices in decimetres, three numbers each. */
  rest: Float32Array;
  bones: BoneData[];
  boneIndex: Uint8Array;
  boneWeight: Uint8Array;
  shapes: Map<string, { at: Uint32Array; by: Float32Array }>;
  parts: Map<string, PartData>;
  tiles: Record<string, [number, number, number, number]>;
  /** Average linear colour of each skin photograph's face, so any tone can be reached from it. */
  skins: Record<string, [number, number, number]>;
}

interface Meta {
  bones: BoneData[];
  tiles: PeopleLibrary['tiles'];
  parts: Record<string, { tile: string; lods: number[]; scale?: PartData['scale'] }>;
  shapes: string[];
  skins: PeopleLibrary['skins'];
}

const KINDS = { uint8: Uint8Array, uint16: Uint16Array, int16: Int16Array };
type Kind = keyof typeof KINDS;

async function inflate(data: ArrayBuffer): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(data);
  // Some servers unpack .gz content on the way out.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return data;
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  void writer.write(bytes);
  void writer.close();
  return new Response(stream.readable).arrayBuffer();
}

/** Reads the file that scripts/assets/people.py writes. */
export async function readPeople(packed: ArrayBuffer): Promise<PeopleLibrary> {
  const data = await inflate(packed);
  const view = new DataView(data);
  if (view.getUint32(0) !== 0x4f574c50) throw new Error('This is not a people file.');
  const headLength = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, headLength))) as {
    meta: Meta;
    arrays: Record<string, [Kind, number, number]>;
  };
  const has = (name: string): boolean => name in head.arrays;
  const read = <K extends Kind>(name: string, kind: K): InstanceType<(typeof KINDS)[K]> => {
    const entry = head.arrays[name];
    if (entry?.[0] !== kind) throw new Error(`People file: ${name} is missing or not ${kind}.`);
    const Kind = KINDS[kind] as unknown as new (
      buffer: ArrayBuffer,
      offset: number,
      length: number,
    ) => InstanceType<(typeof KINDS)[K]>;
    return new Kind(data, 8 + headLength + entry[1], entry[2]);
  };
  const { meta } = head;
  const shapes: PeopleLibrary['shapes'] = new Map();
  for (const name of meta.shapes) {
    const steps = read(`shape:${name}:at`, 'uint16');
    const deltas = read(`shape:${name}:by`, 'int16');
    const count = steps.length;
    const at = new Uint32Array(count);
    const by = new Float32Array(count * 3);
    let vertex = 0;
    const sum = [0, 0, 0];
    for (let i = 0; i < count; i += 1) {
      vertex += steps[i];
      at[i] = vertex * 3;
      for (let axis = 0; axis < 3; axis += 1) {
        sum[axis] += deltas[axis * count + i];
        by[i * 3 + axis] = sum[axis] / 1000;
      }
    }
    shapes.set(name, { at, by });
  }
  const parts: PeopleLibrary['parts'] = new Map();
  for (const [name, info] of Object.entries(meta.parts))
    parts.set(name, {
      tile: info.tile,
      uv: read(`${name}:uv`, 'uint16'),
      vert: read(`${name}:vert`, 'uint16'),
      lods: info.lods.map((_, i) => read(`${name}:lod${i}`, 'uint16')),
      ...(has(`${name}:refs`)
        ? {
            refs: read(`${name}:refs`, 'uint16'),
            mix: read(`${name}:mix`, 'int16'),
            off: read(`${name}:off`, 'int16'),
          }
        : {}),
      ...(info.scale ? { scale: info.scale } : {}),
      ...(has(`${name}:hides`) ? { hides: read(`${name}:hides`, 'uint16') } : {}),
    });
  return articulate({
    rest: Float32Array.from(read('rest', 'int16'), (v) => v / 2000),
    bones: meta.bones,
    boneIndex: read('bones', 'uint8').slice(),
    boneWeight: read('weights', 'uint8').slice(),
    shapes,
    parts,
    tiles: meta.tiles,
    skins: meta.skins,
  });
}

let loading: Promise<PeopleLibrary> | null = null;

/** Downloads the people file once and shares it between the game and the character editor. */
export function loadPeople(): Promise<PeopleLibrary> {
  loading ??= new THREE.FileLoader()
    .setResponseType('arraybuffer')
    .loadAsync('/assets/people.bin')
    .then((data) => readPeople(data as ArrayBuffer))
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}
