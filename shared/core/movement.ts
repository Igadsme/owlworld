export interface Vector2 {
  x: number;
  z: number;
}

export type Vec3 = [number, number, number];

export function normalizeInput(input: Vector2): Vector2 {
  const length = Math.sqrt(input.x * input.x + input.z * input.z);
  return length > 0 ? { x: input.x / length, z: input.z / length } : { x: 0, z: 0 };
}

/**
 * Rotates stick/keyboard input into world space. Yaw 0 looks toward -Z and positive yaw orbits
 * counter-clockwise, so "forward" is always (-sin yaw, -cos yaw): directly away from the camera.
 */
export function cameraRelativeMovement(input: Vector2, yaw: number): Vector2 {
  const normalized = normalizeInput(input);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: normalized.x * cos + normalized.z * sin,
    z: -normalized.x * sin + normalized.z * cos,
  };
}

export function moveDistance(speed: number, deltaSeconds: number): number {
  return Math.max(0, speed) * Math.max(0, deltaSeconds);
}

export function clampPitch(pitch: number): number {
  return Math.max(-0.35, Math.min(1.25, pitch));
}

export function isFinitePosition(position: readonly number[]): boolean {
  return position.length === 3 && position.every((value) => Number.isFinite(value));
}

export function respawnPosition(
  spawn: readonly [number, number, number],
  position: readonly [number, number, number],
): Vec3 {
  return !isFinitePosition(position) || position[1] < -10 ? [...spawn] : [...position];
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function withinBounds(position: readonly [number, number, number], bounds: Bounds): boolean {
  return (
    position[0] >= bounds.minX &&
    position[0] <= bounds.maxX &&
    position[2] >= bounds.minZ &&
    position[2] <= bounds.maxZ &&
    position[1] > -5
  );
}
