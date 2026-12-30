import { clamp } from '../../../shared/core/math';
import { floorAt } from '../../../shared/nav/route';
import { isOutdoors } from '../../../shared/world/campus';
import { getInterior } from '../../../shared/world/interiors';
import type { FloorFinish, RoomKind } from '../../../shared/world/interiors/types';
import type { ZoneId } from '../../../shared/world/types';
import { ceilingAt, roomAt } from '../world/interior';

/** How a place answers to sound. */
export interface Space {
  /** Seconds until an echo has died away. */
  seconds: number;
  /** How much of the echo is heard next to the sound itself, 0 to 1. */
  wet: number;
}

export const OPEN_AIR: Space = { seconds: 0.4, wet: 0 };

/** Share of a sound that a floor swallows. */
const FLOOR: Record<FloorFinish, number> = {
  carpet: 0.42,
  rubber: 0.12,
  wood: 0.1,
  court: 0.08,
  tile: 0.03,
  concrete: 0.03,
};
/** What stands in a room swallows sound too: books, beds, and rows of seats most of all. */
const FURNISHING: Partial<Record<RoomKind, number>> = {
  stacks: 0.45,
  reading: 0.25,
  bedroom: 0.4,
  lounge: 0.3,
  theatre: 0.45,
  lecture: 0.3,
  rehearsal: 0.4,
  classroom: 0.2,
  office: 0.25,
  arena: 0.12,
  court: 0.02,
  core: 0.01,
  restroom: 0.02,
  corridor: 0.02,
};
/** Halls have a bare ceiling, other rooms acoustic tiles. */
const BARE = new Set<RoomKind>(['court', 'arena', 'core', 'restroom', 'climbing', 'workshop']);

/** Sabine's formula, from the real size and finish of the room somebody stands in. */
export function spaceAt(zone: ZoneId, x: number, y: number, z: number): Space {
  if (isOutdoors(zone)) return OPEN_AIR;
  const interior = getInterior(zone);
  const floor = floorAt(zone, y);
  const room = roomAt(interior, floor, x, z);
  if (!room) return { seconds: 0.7, wet: 0.2 };
  let area = 0;
  let edge = 0;
  for (const { minX, maxX, minZ, maxZ } of room.patches) {
    area += (maxX - minX) * (maxZ - minZ);
    edge += 2 * (maxX - minX + maxZ - minZ);
  }
  const height = Math.max(2.6, ceilingAt(zone, x, y, z) - floor * interior.floorHeight);
  const swallowed =
    area *
      (FLOOR[room.finish] + (FURNISHING[room.kind] ?? 0.12) + (BARE.has(room.kind) ? 0.08 : 0.5)) +
    // Plaster, glass, and doors.
    Math.min(edge, Math.sqrt(area) * 6) * height * 0.07;
  const seconds = clamp((0.161 * area * height) / swallowed, 0.25, 3);
  return { seconds, wet: clamp(0.08 + seconds * 0.16, 0.1, 0.42) };
}

/** What a wall or a long way does to a sound: how loud it stays, and the highest note left. */
export interface Path {
  gain: number;
  cutoff: number;
}

export const CLEAR = 18_000;

/** Air takes the high notes first; walls take most of everything but the low ones. */
export function pathOf(distance: number, blocked: boolean): Path {
  const air = Math.max(1200, CLEAR * Math.exp(-distance / 45));
  return blocked ? { gain: 0.5, cutoff: Math.min(air, 750) } : { gain: 1, cutoff: air };
}

/** One of a few echoes, made once and kept, since rooms are entered again and again. */
const LENGTHS = [0.35, 0.7, 1.3, 2.4];

/** An echo that changes with the room. Two rooms fade into each other instead of clicking. */
export class Reverb {
  readonly input: GainNode;
  private readonly rooms: { seconds: number; send: GainNode }[] = [];
  private space: Space | null = null;

  constructor(
    private readonly context: AudioContext,
    private readonly output: AudioNode,
  ) {
    this.input = context.createGain();
  }

  set(space: Space): void {
    if (this.space && Math.abs(space.seconds - this.space.seconds) < 0.02) return;
    this.space = space;
    const wanted = LENGTHS.reduce((best, length) =>
      Math.abs(Math.log(length / space.seconds)) < Math.abs(Math.log(best / space.seconds))
        ? length
        : best,
    );
    if (space.wet > 0 && !this.rooms.some(({ seconds }) => seconds === wanted)) this.add(wanted);
    for (const { seconds, send } of this.rooms)
      send.gain.setTargetAtTime(seconds === wanted ? space.wet : 0, this.context.currentTime, 0.15);
  }

  private add(seconds: number): void {
    const { context } = this;
    const echo = context.createConvolver();
    echo.buffer = impulse(context, seconds);
    const send = context.createGain();
    send.gain.value = 0;
    this.input.connect(send).connect(echo).connect(this.output);
    this.rooms.push({ seconds, send });
  }
}

/** Noise that dies away to a thousandth in the given time, duller towards its end. */
function impulse(context: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  // The first echoes come back from walls a few metres away.
  const wait = Math.min(0.012 + seconds * 0.008, seconds / 4) * context.sampleRate;
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let held = 0;
    for (let i = Math.floor(wait); i < length; i += 1) {
      const t = i / length;
      held += (Math.random() * 2 - 1 - held) * (0.75 - 0.55 * t);
      data[i] = held * 10 ** (-3 * t);
    }
  }
  return buffer;
}

/**
 * An offset in the world (metres east, up, south) as the ear has it: right, up, and behind, for a
 * listener who looks along `yaw`. Within an arm's length a direction means nothing, so it is ahead.
 */
export function around(
  dx: number,
  dy: number,
  dz: number,
  yaw: number,
): readonly [number, number, number] {
  if (Math.hypot(dx, dy, dz) < 0.4) return [0, 0, -1];
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return [dx * cos - dz * sin, dy, dx * sin + dz * cos];
}

/**
 * The way ears filter a sound tells its direction well on headphones, but moves low notes hardly at
 * all between two speakers. This share of plain left and right is added so both can tell.
 */
const SIDE = 0.9;

const sideOf = ([x, y, z]: readonly [number, number, number]): number =>
  (SIDE * x) / Math.hypot(x, y, z);

/** A point in space around the listener's head. Loudness is up to whoever feeds it. */
export class Spot {
  readonly input: BiquadFilterNode;
  private readonly panner: PannerNode;
  private readonly side: StereoPannerNode;

  constructor(
    private readonly context: AudioContext,
    output: AudioNode,
    echo?: AudioNode,
  ) {
    this.input = context.createBiquadFilter();
    this.input.type = 'lowpass';
    this.input.frequency.value = CLEAR;
    this.panner = context.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.rolloffFactor = 0;
    this.side = context.createStereoPanner();
    this.input.connect(this.panner).connect(this.side).connect(output);
    if (echo) this.input.connect(echo);
  }

  /** Glides there, for a sound that lasts. */
  move(dx: number, dy: number, dz: number, yaw: number, cutoff = CLEAR, ease = 0.05): void {
    const at = this.context.currentTime;
    const spot = around(dx, dy, dz, yaw);
    const [x, y, z] = spot;
    this.side.pan.setTargetAtTime(sideOf(spot), at, ease);
    this.panner.positionX.setTargetAtTime(x, at, ease);
    this.panner.positionY.setTargetAtTime(y, at, ease);
    this.panner.positionZ.setTargetAtTime(z, at, ease);
    this.input.frequency.setTargetAtTime(cutoff, at, ease);
  }

  /** Puts it somewhere at once, for a sound that is over before anyone could turn. */
  place(dx: number, dy: number, dz: number, yaw: number, cutoff = CLEAR): this {
    const spot = around(dx, dy, dz, yaw);
    const [x, y, z] = spot;
    this.side.pan.value = sideOf(spot);
    this.panner.positionX.value = x;
    this.panner.positionY.value = y;
    this.panner.positionZ.value = z;
    this.input.frequency.value = cutoff;
    return this;
  }

  free(): void {
    this.input.disconnect();
    this.panner.disconnect();
    this.side.disconnect();
  }
}
