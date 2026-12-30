import type { CharacterInput, MovementState } from '../core/controller';
import { TAU } from '../core/math';

/**
 * High-frequency traffic is packed binary; everything else is JSON.
 * Input frame:    [1][count][firstSeq u32] then count * [buttons u8][yaw u16]
 * Snapshot frame: [2][header 52 bytes] then 10 bytes per nearby person and 12 per nearby vehicle
 */
export const INPUT_FRAME = 1;
export const SNAPSHOT_FRAME = 2;
export const MAX_INPUTS_PER_FRAME = 12;
/** Reserved entity id for the soccer ball. */
export const BALL_ENTITY = 0xffff;
/** Loose balls follow from here, by their number in the zone. Players get ids below it. */
export const LOOSE_BALLS = 0xff00;

export const EMOTES = [
  'wave',
  'dance',
  'cheer',
  'clap',
  'laugh',
  'point',
  'shrug',
  'eat',
  'phone',
] as const;
export type Emote = (typeof EMOTES)[number];
/** Gestures that take two. One offers, the other accepts. */
export const DUETS = ['handshake', 'high-five', 'fist-bump', 'hug'] as const;
export type Duet = (typeof DUETS)[number];
export const isDuet = (name: string): name is Duet => (DUETS as readonly string[]).includes(name);

export const ANIMATIONS = [
  'idle',
  'walking',
  'running',
  'jumping',
  'falling',
  'sitting',
  ...EMOTES,
  'sit-eat',
  'sit-wave',
  'sit-phone',
  'driving',
  'cycling',
  'scooting',
  ...DUETS,
] as const;
export type AnimationName = (typeof ANIMATIONS)[number];

const animationCodes = new Map<string, number>(ANIMATIONS.map((name, code) => [name, code]));
export const encodeAnimation = (name: AnimationName): number => animationCodes.get(name) ?? 0;
export const decodeAnimation = (code: number): AnimationName => ANIMATIONS[code] ?? 'idle';

export const packYaw = (yaw: number): number =>
  Math.round((((yaw % TAU) + TAU) % TAU) * (65536 / TAU)) & 0xffff;
export const unpackYaw = (value: number): number => (value * TAU) / 65536;

/** Clients must simulate with the same quantised yaw they transmit. */
export const quantizeYaw = (yaw: number): number => unpackYaw(packYaw(yaw));

export interface InputFrame {
  firstSeq: number;
  inputs: CharacterInput[];
}

export function encodeInputs(firstSeq: number, inputs: readonly CharacterInput[]): ArrayBuffer {
  const buffer = new ArrayBuffer(6 + inputs.length * 3);
  const view = new DataView(buffer);
  view.setUint8(0, INPUT_FRAME);
  view.setUint8(1, inputs.length);
  view.setUint32(2, firstSeq);
  inputs.forEach((input, i) => {
    view.setUint8(
      6 + i * 3,
      (input.x + 1) | ((input.z + 1) << 2) | (input.sprint ? 16 : 0) | (input.jump ? 32 : 0),
    );
    view.setUint16(7 + i * 3, packYaw(input.yaw));
  });
  return buffer;
}

/** Strictly validates an input frame. Anything malformed yields null. */
export function decodeInputs(data: ArrayBufferView | ArrayBuffer): InputFrame | null {
  const view = toView(data);
  if (view.byteLength < 9 || view.getUint8(0) !== INPUT_FRAME) return null;
  const count = view.getUint8(1);
  if (count < 1 || count > MAX_INPUTS_PER_FRAME || view.byteLength !== 6 + count * 3) return null;
  const inputs: CharacterInput[] = [];
  for (let i = 0; i < count; i += 1) {
    const bits = view.getUint8(6 + i * 3);
    const x = (bits & 3) - 1;
    const z = ((bits >> 2) & 3) - 1;
    if (x > 1 || z > 1 || bits > 63) return null;
    inputs.push({
      x,
      z,
      sprint: (bits & 16) !== 0,
      jump: (bits & 32) !== 0,
      yaw: unpackYaw(view.getUint16(7 + i * 3)),
    });
  }
  return { firstSeq: view.getUint32(2), inputs };
}

export interface EntitySnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  facing: number;
  animation: AnimationName;
}

export interface VehicleSnapshot {
  /** Place in the fleet of the campus. */
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  /** Doors, brakes, and indicators, as in `STATE` of the traffic. */
  state: number;
}

/** What the player is riding: which vehicle, which seat, and how fast its driver may go. */
export interface Ride {
  vehicle: number;
  seat: number;
  cap: number;
}

export interface Snapshot {
  serverTime: number;
  /** Last input sequence applied to the receiving player. */
  ack: number;
  self: {
    position: [number, number, number];
    velocity: [number, number, number];
    facing: number;
    grounded: boolean;
    jumpWasDown: boolean;
    movement: MovementState;
    animation: AnimationName;
    /** Changes whenever the server moves the player for a reason other than their input. */
    epoch: number;
    ride: Ride | null;
  };
  entities: EntitySnapshot[];
  vehicles: VehicleSnapshot[];
}

const MOVEMENTS: MovementState[] = ['idle', 'walking', 'running', 'jumping', 'falling'];
const HEADER = 52;
const NOBODY = 255;
/** Map positions are sent in 1/32 m, which reaches 1,023 m either side of a campus origin. */
const MAP_SCALE = 32;
const ENTITY = 10;
const VEHICLE = 12;

export function encodeSnapshot(snapshot: Snapshot): ArrayBuffer {
  const { self, entities, vehicles } = snapshot;
  const people = HEADER + entities.length * ENTITY;
  const buffer = new ArrayBuffer(people + vehicles.length * VEHICLE);
  const view = new DataView(buffer);
  view.setUint8(0, SNAPSHOT_FRAME);
  view.setUint8(1, (self.grounded ? 1 : 0) | (self.jumpWasDown ? 2 : 0));
  view.setUint8(2, MOVEMENTS.indexOf(self.movement));
  view.setUint8(3, encodeAnimation(self.animation));
  view.setFloat64(4, snapshot.serverTime);
  view.setUint32(12, snapshot.ack);
  for (let i = 0; i < 3; i += 1) {
    view.setFloat32(16 + i * 4, self.position[i]);
    view.setFloat32(28 + i * 4, self.velocity[i]);
  }
  view.setFloat32(40, self.facing);
  view.setUint8(44, self.epoch & 0xff);
  view.setUint8(45, vehicles.length);
  view.setUint16(46, entities.length);
  view.setUint8(48, self.ride?.vehicle ?? NOBODY);
  view.setUint8(49, self.ride?.seat ?? 0);
  view.setUint8(50, Math.min(255, Math.floor((self.ride?.cap ?? Infinity) * 10)));
  entities.forEach((entity, i) => {
    const at = HEADER + i * ENTITY;
    view.setUint16(at, entity.id);
    view.setInt16(at + 2, Math.round(entity.x * MAP_SCALE));
    view.setInt16(at + 4, Math.round(entity.y * 100));
    view.setInt16(at + 6, Math.round(entity.z * MAP_SCALE));
    view.setUint8(at + 8, packYaw(entity.facing) >> 8);
    view.setUint8(at + 9, encodeAnimation(entity.animation));
  });
  vehicles.forEach((vehicle, i) => {
    const at = people + i * VEHICLE;
    view.setUint8(at, vehicle.index);
    view.setUint8(at + 1, vehicle.state);
    view.setInt16(at + 2, Math.round(vehicle.x * MAP_SCALE));
    view.setInt16(at + 4, Math.round(vehicle.y * 100));
    view.setInt16(at + 6, Math.round(vehicle.z * MAP_SCALE));
    view.setUint16(at + 8, packYaw(vehicle.yaw));
    view.setInt16(at + 10, Math.round(vehicle.speed * 100));
  });
  return buffer;
}

export function decodeSnapshot(data: ArrayBufferView | ArrayBuffer): Snapshot | null {
  const view = toView(data);
  if (view.byteLength < HEADER || view.getUint8(0) !== SNAPSHOT_FRAME) return null;
  const count = view.getUint16(46);
  const people = HEADER + count * ENTITY;
  const wheels = view.getUint8(45);
  if (view.byteLength !== people + wheels * VEHICLE) return null;
  const flags = view.getUint8(1);
  const entities: EntitySnapshot[] = [];
  for (let i = 0; i < count; i += 1) {
    const at = HEADER + i * ENTITY;
    entities.push({
      id: view.getUint16(at),
      x: view.getInt16(at + 2) / MAP_SCALE,
      y: view.getInt16(at + 4) / 100,
      z: view.getInt16(at + 6) / MAP_SCALE,
      facing: (view.getUint8(at + 8) * TAU) / 256,
      animation: decodeAnimation(view.getUint8(at + 9)),
    });
  }
  const vehicles: VehicleSnapshot[] = [];
  for (let i = 0; i < wheels; i += 1) {
    const at = people + i * VEHICLE;
    vehicles.push({
      index: view.getUint8(at),
      state: view.getUint8(at + 1),
      x: view.getInt16(at + 2) / MAP_SCALE,
      y: view.getInt16(at + 4) / 100,
      z: view.getInt16(at + 6) / MAP_SCALE,
      yaw: unpackYaw(view.getUint16(at + 8)),
      speed: view.getInt16(at + 10) / 100,
    });
  }
  const vehicle = view.getUint8(48);
  const cap = view.getUint8(50);
  return {
    serverTime: view.getFloat64(4),
    ack: view.getUint32(12),
    self: {
      position: [view.getFloat32(16), view.getFloat32(20), view.getFloat32(24)],
      velocity: [view.getFloat32(28), view.getFloat32(32), view.getFloat32(36)],
      facing: view.getFloat32(40),
      grounded: (flags & 1) !== 0,
      jumpWasDown: (flags & 2) !== 0,
      movement: MOVEMENTS[view.getUint8(2)] ?? 'idle',
      animation: decodeAnimation(view.getUint8(3)),
      epoch: view.getUint8(44),
      ride:
        vehicle === NOBODY
          ? null
          : { vehicle, seat: view.getUint8(49), cap: cap === 255 ? Infinity : cap / 10 },
    },
    entities,
    vehicles,
  };
}

function toView(data: ArrayBufferView | ArrayBuffer): DataView {
  return ArrayBuffer.isView(data)
    ? new DataView(data.buffer, data.byteOffset, data.byteLength)
    : new DataView(data);
}
