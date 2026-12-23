import { cameraRelativeMovement, clampPitch, moveDistance } from './movement';
import type { MovementState } from '../../types/game';

export interface ObstacleRect {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}
export interface ControllerState {
  position: [number, number, number];
  velocityY: number;
  grounded: boolean;
  jumpWasDown: boolean;
  movementState: MovementState;
  yaw: number;
  pitch: number;
}
export interface ControllerInput {
  x: number;
  z: number;
  sprint: boolean;
  jump: boolean;
  reset: boolean;
}
export interface ControllerConfig {
  spawn: readonly [number, number, number];
  gravity: number;
  walkSpeed: number;
  sprintSpeed: number;
  jumpVelocity: number;
  playerRadius: number;
  width: number;
  depth: number;
}

export function collides(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly ObstacleRect[],
): boolean {
  return obstacles.some((obstacle) => {
    const closestX = Math.max(
      obstacle.x - obstacle.halfX,
      Math.min(x, obstacle.x + obstacle.halfX),
    );
    const closestZ = Math.max(
      obstacle.z - obstacle.halfZ,
      Math.min(z, obstacle.z + obstacle.halfZ),
    );
    return Math.hypot(x - closestX, z - closestZ) < radius;
  });
}

function moveWithCollision(
  position: readonly [number, number, number],
  displacement: { x: number; z: number },
  radius: number,
  obstacles: readonly ObstacleRect[],
): [number, number] {
  let x = position[0];
  let z = position[2];
  const nextX = x + displacement.x;
  const nextZ = z + displacement.z;
  if (!collides(nextX, nextZ, radius, obstacles)) return [nextX, nextZ];
  if (!collides(nextX, z, radius, obstacles)) x = nextX;
  if (!collides(x, nextZ, radius, obstacles)) z = nextZ;
  return [x, z];
}

export function stepPlayer(
  state: ControllerState,
  input: ControllerInput,
  delta: number,
  config: ControllerConfig,
  obstacles: readonly ObstacleRect[],
): ControllerState {
  const dt = Math.min(Math.max(delta, 0), 0.05);
  if (input.reset)
    return {
      ...state,
      position: [...config.spawn],
      velocityY: 0,
      grounded: true,
      movementState: 'idle',
      jumpWasDown: input.jump,
    };
  const direction = cameraRelativeMovement({ x: input.x, z: input.z }, state.yaw);
  const moving = Math.hypot(direction.x, direction.z) > 0.01;
  const speed = input.sprint ? config.sprintSpeed : config.walkSpeed;
  const [x, z] = moveWithCollision(
    state.position,
    { x: direction.x * moveDistance(speed, dt), z: direction.z * moveDistance(speed, dt) },
    config.playerRadius,
    obstacles,
  );
  let velocityY = state.velocityY;
  let grounded = state.grounded;
  if (grounded && input.jump && !state.jumpWasDown) {
    velocityY = config.jumpVelocity;
    grounded = false;
  }
  velocityY += config.gravity * dt;
  let y = state.position[1] + velocityY * dt;
  if (y <= config.spawn[1]) {
    y = config.spawn[1];
    velocityY = 0;
    grounded = true;
  } else grounded = false;
  const clampedX = Math.max(-config.width / 2 + 1, Math.min(config.width / 2 - 1, x));
  const clampedZ = Math.max(-config.depth / 2 + 1, Math.min(config.depth / 2 - 1, z));
  const movementState: MovementState = !grounded
    ? velocityY > 0
      ? 'jumping'
      : 'falling'
    : moving
      ? input.sprint
        ? 'running'
        : 'walking'
      : 'idle';
  return {
    ...state,
    position: [clampedX, y, clampedZ],
    velocityY,
    grounded,
    jumpWasDown: input.jump,
    movementState,
    pitch: clampPitch(state.pitch),
  };
}

export function createControllerState(spawn: readonly [number, number, number]): ControllerState {
  return {
    position: [...spawn],
    velocityY: 0,
    grounded: true,
    jumpWasDown: false,
    movementState: 'idle',
    yaw: 0,
    pitch: -0.15,
  };
}
