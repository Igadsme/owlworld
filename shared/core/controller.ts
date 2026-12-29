import type { CollisionWorld } from './collision';
import { cameraRelativeMovement, isFinitePosition, type Vec3 } from './movement';

/** Simulation runs at a fixed rate everywhere: client prediction, server authority, and tests. */
export const TICK_RATE = 30;
export const TICK_SECONDS = 1 / TICK_RATE;

export type MovementState = 'idle' | 'walking' | 'running' | 'jumping' | 'falling';

export const MOVEMENT = {
  walkSpeed: 3.4,
  sprintSpeed: 7.4,
  groundAcceleration: 38,
  airAcceleration: 12,
  gravity: -22,
  jumpVelocity: 7.6,
  maxFallSpeed: -30,
  radius: 0.34,
  height: 1.7,
  /** Ground closer than this below the feet keeps a walking character glued to stairs. */
  snapDistance: 0.5,
} as const;

export interface CharacterState {
  /** Feet position. */
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  jumpWasDown: boolean;
  movement: MovementState;
  /** Direction the body faces; yaw 0 faces -Z. */
  facing: number;
}

export interface CharacterInput {
  x: number;
  z: number;
  sprint: boolean;
  jump: boolean;
  /** Camera yaw that movement is relative to. */
  yaw: number;
}

export const IDLE_INPUT: CharacterInput = { x: 0, z: 0, sprint: false, jump: false, yaw: 0 };

export function createCharacterState(position: readonly number[], facing = 0): CharacterState {
  return {
    position: [position[0], position[1], position[2]],
    velocity: [0, 0, 0],
    grounded: true,
    jumpWasDown: false,
    movement: 'idle',
    facing,
  };
}

function approach(current: number, target: number, amount: number): number {
  if (current < target) return Math.min(target, current + amount);
  return Math.max(target, current - amount);
}

/**
 * Advances one character by one fixed tick. Pure and allocation-light. Results are rounded to
 * float32 so that a client replaying inputs from a network snapshot lands on identical values.
 */
export function stepCharacter(
  state: CharacterState,
  input: CharacterInput,
  world: CollisionWorld,
): CharacterState {
  const dt = TICK_SECONDS;
  const direction = cameraRelativeMovement(input, input.yaw);
  const moving = direction.x !== 0 || direction.z !== 0;
  const speed = moving ? (input.sprint ? MOVEMENT.sprintSpeed : MOVEMENT.walkSpeed) : 0;
  const acceleration =
    (state.grounded ? MOVEMENT.groundAcceleration : MOVEMENT.airAcceleration) * dt;
  const vx = approach(state.velocity[0], direction.x * speed, acceleration);
  const vz = approach(state.velocity[2], direction.z * speed, acceleration);

  let vy = state.velocity[1];
  let grounded = state.grounded;
  if (grounded && input.jump && !state.jumpWasDown) {
    vy = MOVEMENT.jumpVelocity;
    grounded = false;
  }

  const [startX, startY, startZ] = state.position;
  const [x, z] = world.resolve(
    startX + vx * dt,
    startY,
    startZ + vz * dt,
    MOVEMENT.radius,
    MOVEMENT.height,
  );

  let y = startY;
  if (grounded) {
    const ground = world.groundHeight(x, z, startY, MOVEMENT.radius * 0.5);
    if (startY - ground <= MOVEMENT.snapDistance) {
      y = ground;
      vy = 0;
    } else grounded = false;
  }
  if (!grounded) {
    vy = Math.max(MOVEMENT.maxFallSpeed, vy + MOVEMENT.gravity * dt);
    y = startY + vy * dt;
    // Step reach is excluded while airborne so characters cannot pop up onto ledges mid-jump.
    const ground = world.groundHeight(x, z, startY - 0.3, MOVEMENT.radius * 0.5);
    if (vy <= 0 && y <= ground) {
      y = ground;
      vy = 0;
      grounded = true;
    }
  }

  // Report real displacement so walking into a wall settles to idle instead of running in place.
  const actualX = (x - startX) / dt;
  const actualZ = (z - startZ) / dt;
  const actualSpeed = Math.sqrt(actualX * actualX + actualZ * actualZ);
  const movement: MovementState = !grounded
    ? vy > 0
      ? 'jumping'
      : 'falling'
    : moving && actualSpeed > 0.4
      ? input.sprint
        ? 'running'
        : 'walking'
      : 'idle';

  return {
    position: [Math.fround(x), Math.fround(y), Math.fround(z)],
    velocity: [
      Math.fround(clampTo(actualX, vx)),
      Math.fround(vy),
      Math.fround(clampTo(actualZ, vz)),
    ],
    grounded,
    jumpWasDown: input.jump,
    movement,
    facing: moving ? Math.fround(Math.atan2(-direction.x, -direction.z)) : state.facing,
  };
}

/** Velocity never exceeds what was requested, so a push-out cannot fling a character. */
function clampTo(actual: number, requested: number): number {
  return Math.abs(actual) < Math.abs(requested) ? actual : requested;
}

export function recoverCharacter(state: CharacterState, spawn: readonly number[]): CharacterState {
  if (isFinitePosition(state.position) && state.position[1] > -10) return state;
  return createCharacterState(spawn);
}
