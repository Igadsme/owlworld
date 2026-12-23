export interface Vector2 {
  x: number;
  z: number;
}

export function normalizeInput(input: Vector2): Vector2 {
  const length = Math.hypot(input.x, input.z);
  return length > 0 ? { x: input.x / length, z: input.z / length } : { x: 0, z: 0 };
}

export function cameraRelativeMovement(input: Vector2, yaw: number): Vector2 {
  const normalized = normalizeInput(input);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { x: normalized.x * cos - normalized.z * sin, z: normalized.x * sin + normalized.z * cos };
}

export function moveDistance(speed: number, deltaSeconds: number): number {
  return Math.max(0, speed) * Math.max(0, deltaSeconds);
}

export function clampPitch(pitch: number): number {
  return Math.max(-0.9, Math.min(0.55, pitch));
}

export function respawnPosition(
  spawn: readonly [number, number, number],
  position: readonly [number, number, number],
): [number, number, number] {
  return position.some((value) => !Number.isFinite(value)) || position[1] < -10
    ? [...spawn]
    : [...position];
}

export function withinWorld(
  position: readonly [number, number, number],
  width: number,
  depth: number,
): boolean {
  return (
    Math.abs(position[0]) <= width / 2 && Math.abs(position[2]) <= depth / 2 && position[1] > -5
  );
}
