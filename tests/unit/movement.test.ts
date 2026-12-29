import { describe, expect, it } from 'vitest';
import {
  cameraRelativeMovement,
  clampPitch,
  moveDistance,
  normalizeInput,
  respawnPosition,
  withinBounds,
} from '../../shared/core/movement';
import { createRng, damp, lerpAngle, wrapAngle } from '../../shared/core/math';

describe('movement math', () => {
  it('normalizes diagonal input', () => {
    const result = normalizeInput({ x: 1, z: 1 });
    expect(Math.hypot(result.x, result.z)).toBeCloseTo(1);
  });
  it('always moves away from the camera when pressing forward', () => {
    for (const yaw of [0, 0.4, Math.PI / 2, 2.5, -1.2]) {
      const camera = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const forward = cameraRelativeMovement({ x: 0, z: -1 }, yaw);
      expect(forward.x).toBeCloseTo(-camera.x);
      expect(forward.z).toBeCloseTo(-camera.z);
      const right = cameraRelativeMovement({ x: 1, z: 0 }, yaw);
      expect(right.x * forward.x + right.z * forward.z).toBeCloseTo(0);
      // Right-handed: forward x right points up.
      expect(forward.z * right.x - forward.x * right.z).toBeCloseTo(-1);
    }
  });
  it('is frame-rate independent', () => {
    expect(moveDistance(5, 1 / 60) * 60).toBeCloseTo(moveDistance(5, 1 / 30) * 30);
    const oneStep = damp(6, 0.1);
    const twoSteps = 1 - (1 - damp(6, 0.05)) ** 2;
    expect(oneStep).toBeCloseTo(twoSteps);
  });
  it('clamps camera pitch', () => {
    expect(clampPitch(3)).toBe(1.25);
    expect(clampPitch(-3)).toBe(-0.35);
  });
  it('recovers invalid positions', () => {
    expect(respawnPosition([1, 2, 3], [NaN, 2, 3])).toEqual([1, 2, 3]);
    expect(respawnPosition([1, 2, 3], [0, -50, 0])).toEqual([1, 2, 3]);
    expect(respawnPosition([1, 2, 3], [4, 5, 6])).toEqual([4, 5, 6]);
    const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
    expect(withinBounds([0, 1, 0], bounds)).toBe(true);
    expect(withinBounds([6, 1, 0], bounds)).toBe(false);
  });
  it('interpolates angles along the short way round', () => {
    expect(Math.abs(wrapAngle(lerpAngle(3.1, -3.1, 0.5)))).toBeCloseTo(Math.PI);
  });
  it('produces a stable seeded sequence', () => {
    const a = createRng(7);
    const b = createRng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
