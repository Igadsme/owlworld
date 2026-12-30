import type { CollisionWorld } from '../core/collision';
import { TICK_SECONDS, type CharacterInput, type CharacterState } from '../core/controller';
import { clamp, wrapAngle } from '../core/math';
import type { CampusId } from '../world/types';
import { surfaceSpeed, VEHICLES, type VehicleKind } from './kinds';

/** Shuttles have their own driver. */
export type DrivableKind = Exclude<VehicleKind, 'shuttle'>;

/**
 * One tick behind the wheel. It works on the same state as walking, so prediction, snapshots, and
 * corrections need nothing extra: velocity is the way the vehicle rolls, `facing` is where it
 * points, and the unused vertical velocity holds the angle of the front wheels.
 *
 * `cap` is a limit in metres per second from the server, which brakes for people in the way.
 */
export function stepDrive(
  state: CharacterState,
  input: CharacterInput,
  world: CollisionWorld,
  kind: DrivableKind,
  campus: CampusId,
  cap = Infinity,
): CharacterState {
  const dt = TICK_SECONDS;
  const spec = VEHICLES[kind];
  const [x, y, z] = state.position;
  let speed = -(
    state.velocity[0] * Math.sin(state.facing) +
    state.velocity[2] * Math.cos(state.facing)
  );

  const top = Math.min(surfaceSpeed(kind, campus, x, z), cap);
  // Forward is -1, as on foot. Without a throttle it rolls to a stop.
  const throttle = -input.z;
  const cruise = input.sprint ? top : top * 0.72;
  const target = input.jump ? 0 : throttle > 0 ? cruise : throttle < 0 ? -2.4 : 0;
  const slowing =
    target === 0 || Math.sign(target) !== Math.sign(speed) || Math.abs(speed) > Math.abs(target);
  const rate =
    (throttle === 0 && !input.jump && Math.abs(speed) <= cap
      ? spec.braking * 0.3
      : slowing
        ? spec.braking
        : spec.acceleration) * dt;
  speed = speed < target ? Math.min(target, speed + rate) : Math.max(target, speed - rate);

  // Wheels turn less at speed, and take a moment to turn.
  const reach = spec.steer / (1 + (speed * speed) / 38);
  const wheel =
    state.velocity[1] + clamp(-input.x * reach - state.velocity[1], -2.6 * dt, 2.6 * dt);
  const facing = wrapAngle(state.facing + ((speed * Math.tan(wheel)) / spec.wheelbase) * dt);
  const sin = Math.sin(facing);
  const cos = Math.cos(facing);

  // Two upright cylinders, one over each axle, keep the whole body out of walls.
  const radius = spec.width / 2;
  const half = Math.max(0, spec.length / 2 - radius);
  let nx = x - sin * speed * dt;
  let nz = z - cos * speed * dt;
  let pushed = 0;
  for (const end of half > 0.1 ? [half, -half] : [0]) {
    const ex = nx - sin * end;
    const ez = nz - cos * end;
    const ground = world.groundHeight(ex, ez, y);
    const [rx, rz] = world.resolve(ex, ground, ez, radius, spec.height);
    nx += rx - ex;
    nz += rz - ez;
    pushed += Math.hypot(rx - ex, rz - ez);
  }
  if (pushed > 0.004) speed *= pushed > Math.abs(speed) * dt * 0.5 ? 0.6 : 0.94;
  return {
    position: [Math.fround(nx), Math.fround(world.groundHeight(nx, nz, y)), Math.fround(nz)],
    velocity: [Math.fround(-sin * speed), Math.fround(wheel), Math.fround(-cos * speed)],
    grounded: true,
    jumpWasDown: input.jump,
    movement: Math.abs(speed) < 0.15 ? 'idle' : 'walking',
    facing: Math.fround(facing),
  };
}

export interface Body {
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Keeps somebody on foot out of vehicles. Returns the same state when nothing is touched. */
export function besideVehicles(
  state: CharacterState,
  bodies: readonly Body[],
  world: CollisionWorld,
  radius: number,
): CharacterState {
  let [x, , z] = state.position;
  const [, y] = state.position;
  let moved = false;
  for (const body of bodies) {
    const spec = VEHICLES[body.kind];
    const dx = x - body.x;
    const dz = z - body.z;
    const far = spec.length / 2 + radius + 0.2;
    if (dx * dx + dz * dz > far * far || Math.abs(y - body.y) > spec.height) continue;
    const sin = Math.sin(body.yaw);
    const cos = Math.cos(body.yaw);
    const across = dx * cos - dz * sin;
    const along = -dx * sin - dz * cos;
    // A bicycle or scooter can be stepped around closely.
    const width = spec.width / 2 + radius;
    const length = spec.length / 2 + radius;
    const w = width - Math.abs(across);
    const l = length - Math.abs(along);
    if (w <= 0 || l <= 0) continue;
    const right = w < l ? Math.sign(across || 1) * width : across;
    const forward = w < l ? along : Math.sign(along || 1) * length;
    x = body.x + cos * right - sin * forward;
    z = body.z - sin * right - cos * forward;
    moved = true;
  }
  if (!moved) return state;
  const [rx, rz] = world.resolve(x, y, z, radius, 1.7);
  return {
    ...state,
    position: [
      Math.fround(rx),
      state.grounded ? Math.fround(world.groundHeight(rx, rz, y, radius * 0.5)) : y,
      Math.fround(rz),
    ],
  };
}
