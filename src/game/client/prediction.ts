import type { CollisionWorld } from '../../../shared/core/collision';
import {
  createCharacterState,
  recoverCharacter,
  stepCharacter,
  TICK_SECONDS,
  type CharacterInput,
  type CharacterState,
  MOVEMENT,
} from '../../../shared/core/controller';
import { damp, lerp, lerpAngle } from '../../../shared/core/math';
import type {
  AnimationName,
  EntitySnapshot,
  Snapshot,
  VehicleSnapshot,
} from '../../../shared/protocol/binary';
import {
  besideVehicles,
  stepDrive,
  type Body,
  type DrivableKind,
} from '../../../shared/traffic/drive';
import type { CampusId } from '../../../shared/world/types';

const MAX_PENDING = 90;

/**
 * Moves the local player immediately, then corrects against the server. Client and server run the
 * same deterministic step, so corrections only happen when they disagree about the world.
 */
export class Predictor {
  state: CharacterState;
  private previous: CharacterState;
  private pending: { seq: number; input: CharacterInput }[] = [];
  private readonly offset: [number, number, number] = [0, 0, 0];
  private epoch = -1;
  seq = 0;
  corrections = 0;
  /** Set while the player is at the wheel. */
  wheel: { kind: DrivableKind; campus: CampusId; cap: number } | null = null;
  /** Vehicles nearby, which nobody on foot can walk through. */
  bodies: Body[] = [];

  constructor(
    public world: CollisionWorld,
    private spawn: readonly number[],
  ) {
    this.state = createCharacterState(spawn);
    this.previous = this.state;
  }

  /** Forgets history, for a new connection or zone. */
  reset(world: CollisionWorld, spawn: readonly number[]): void {
    this.world = world;
    this.spawn = spawn;
    this.pending = [];
    this.epoch = -1;
  }

  restartSequence(): void {
    this.seq = 0;
    this.pending = [];
    this.epoch = -1;
  }

  private advance(state: CharacterState, input: CharacterInput): CharacterState {
    const { wheel, world } = this;
    if (wheel) return stepDrive(state, input, world, wheel.kind, wheel.campus, wheel.cap);
    const next = stepCharacter(state, input, world);
    return recoverCharacter(
      this.bodies.length > 0 ? besideVehicles(next, this.bodies, world, MOVEMENT.radius) : next,
      this.spawn,
    );
  }

  /** Follows the server without a say in it, for passengers. */
  follow(snapshot: Snapshot): void {
    const { self } = snapshot;
    this.epoch = self.epoch;
    this.pending = [];
    this.state = createCharacterState(self.position, self.facing);
    this.previous = this.state;
    this.offset.fill(0);
  }

  /** Applies one tick of input and returns its sequence number. */
  step(input: CharacterInput): number {
    this.previous = this.state;
    this.state = this.advance(this.state, input);
    this.seq += 1;
    this.pending.push({ seq: this.seq, input });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    return this.seq;
  }

  /** Keeps interpolation still on ticks without input. */
  hold(): void {
    this.previous = this.state;
  }

  reconcile(snapshot: Snapshot): 'teleport' | 'corrected' | 'agreed' {
    const { self, ack } = snapshot;
    const server: CharacterState = {
      position: [...self.position],
      velocity: [...self.velocity],
      grounded: self.grounded,
      jumpWasDown: self.jumpWasDown,
      movement: self.movement,
      facing: self.facing,
    };
    if (self.epoch !== this.epoch) {
      this.epoch = self.epoch;
      this.pending = [];
      this.state = server;
      this.previous = server;
      this.offset.fill(0);
      return 'teleport';
    }
    this.pending = this.pending.filter((entry) => entry.seq > ack);
    let replayed = server;
    for (const entry of this.pending) replayed = this.advance(replayed, entry.input);
    const before = this.state.position;
    const error = [0, 1, 2].map((axis) => before[axis] - replayed.position[axis]);
    const size = Math.hypot(error[0], error[1], error[2]);
    if (size < 0.002) return 'agreed';
    // Glide out small errors; a big one means something real happened, so snap.
    for (let axis = 0; axis < 3; axis += 1)
      this.offset[axis] = size > 3 ? 0 : this.offset[axis] + error[axis];
    this.state = replayed;
    this.previous = replayed;
    this.corrections += 1;
    return 'corrected';
  }

  /** Position to draw, `alpha` of the way through the current tick. */
  sample(alpha: number, dt: number, out: [number, number, number]): number {
    const fade = 1 - damp(10, dt);
    for (let axis = 0; axis < 3; axis += 1) {
      this.offset[axis] *= fade;
      out[axis] =
        lerp(this.previous.position[axis], this.state.position[axis], alpha) + this.offset[axis];
    }
    return lerpAngle(this.previous.facing, this.state.facing, alpha);
  }
}

/** Where a vehicle was drawn from, a moment ago, so that it rolls smoothly between snapshots. */
export class VehicleTrack {
  private readonly buffer: { time: number; at: VehicleSnapshot }[] = [];

  push(time: number, at: VehicleSnapshot): void {
    const last = this.buffer[this.buffer.length - 1];
    if (last && time <= last.time) return;
    if (last && Math.hypot(at.x - last.at.x, at.z - last.at.z) > 9) this.buffer.length = 0;
    this.buffer.push({ time, at });
    if (this.buffer.length > 24) this.buffer.shift();
  }

  get latest(): number {
    return this.buffer[this.buffer.length - 1]?.time ?? 0;
  }

  get newest(): VehicleSnapshot | null {
    return this.buffer[this.buffer.length - 1]?.at ?? null;
  }

  sample(time: number): VehicleSnapshot | null {
    const { buffer } = this;
    if (buffer.length === 0) return null;
    let i = buffer.length - 1;
    while (i > 0 && buffer[i].time > time) i -= 1;
    const a = buffer[i];
    const b = buffer[Math.min(i + 1, buffer.length - 1)];
    const span = b.time - a.time;
    const t = span > 0 ? Math.max(0, Math.min(1, (time - a.time) / span)) : 1;
    return {
      index: b.at.index,
      state: b.at.state,
      x: lerp(a.at.x, b.at.x, t),
      y: lerp(a.at.y, b.at.y, t),
      z: lerp(a.at.z, b.at.z, t),
      yaw: lerpAngle(a.at.yaw, b.at.yaw, t),
      speed: lerp(a.at.speed, b.at.speed, t),
    };
  }
}

export interface RemoteSample {
  x: number;
  y: number;
  z: number;
  facing: number;
  animation: AnimationName;
  speed: number;
}

/** Holds recent snapshots of one entity and plays them back slightly late, so motion is smooth. */
export class Interpolator {
  private readonly buffer: { time: number; entity: EntitySnapshot }[] = [];

  push(time: number, entity: EntitySnapshot): void {
    const last = this.buffer[this.buffer.length - 1];
    if (last && time <= last.time) return;
    if (last && Math.hypot(entity.x - last.entity.x, entity.z - last.entity.z) > 6)
      this.buffer.length = 0;
    this.buffer.push({ time, entity });
    if (this.buffer.length > 24) this.buffer.shift();
  }

  get latest(): number {
    return this.buffer[this.buffer.length - 1]?.time ?? 0;
  }

  sample(time: number): RemoteSample | null {
    const { buffer } = this;
    if (buffer.length === 0) return null;
    let i = buffer.length - 1;
    while (i > 0 && buffer[i].time > time) i -= 1;
    const a = buffer[i];
    const b = buffer[Math.min(i + 1, buffer.length - 1)];
    const span = b.time - a.time;
    const t = span > 0 ? Math.max(0, Math.min(1, (time - a.time) / span)) : 1;
    const distance = Math.hypot(b.entity.x - a.entity.x, b.entity.z - a.entity.z);
    return {
      x: lerp(a.entity.x, b.entity.x, t),
      y: lerp(a.entity.y, b.entity.y, t),
      z: lerp(a.entity.z, b.entity.z, t),
      facing: lerpAngle(a.entity.facing, b.entity.facing, t),
      animation: (t > 0.5 ? b : a).entity.animation,
      speed: span > 0 ? distance / (span / 1000) : 0,
    };
  }
}

/** Estimates the server clock from pings, trusting the fastest round trips most. */
export class ServerClock {
  private offset = 0;
  private bestRtt = Infinity;
  rtt = 0;

  observe(sentAt: number, serverTime: number, receivedAt: number): void {
    const rtt = Math.max(0, receivedAt - sentAt);
    this.rtt = this.rtt === 0 ? rtt : lerp(this.rtt, rtt, 0.25);
    const measured = serverTime + rtt / 2 - receivedAt;
    if (rtt <= this.bestRtt * 1.4 + 4) {
      this.offset = this.bestRtt === Infinity ? measured : lerp(this.offset, measured, 0.3);
      this.bestRtt = Math.min(this.bestRtt * 1.05, rtt);
    } else this.bestRtt *= 1.05;
  }

  seed(serverTime: number, receivedAt: number): void {
    if (this.bestRtt === Infinity) this.offset = serverTime - receivedAt;
  }

  reset(): void {
    this.bestRtt = Infinity;
  }

  now(at = Date.now()): number {
    return at + this.offset;
  }
}

export const TICK = TICK_SECONDS;
