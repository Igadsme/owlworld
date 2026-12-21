import { describe, expect, it } from 'vitest';
import {
  cameraRelativeMovement,
  clampPitch,
  moveDistance,
  normalizeInput,
  respawnPosition,
  withinWorld,
} from '../src/game/math/movement';

describe('movement math', () => {
  it('normalizes diagonal input', () => {
    const result = normalizeInput({ x: 1, z: 1 });
    expect(Math.hypot(result.x, result.z)).toBeCloseTo(1);
  });
  it('rotates movement relative to camera yaw', () => {
    const result = cameraRelativeMovement({ x: 0, z: -1 }, Math.PI / 2);
    expect(result.x).toBeCloseTo(1);
    expect(result.z).toBeCloseTo(0);
  });
  it('is frame-rate independent', () => {
    expect(moveDistance(5, 1 / 60) * 60).toBeCloseTo(moveDistance(5, 1 / 30) * 30);
  });
  it('clamps camera pitch', () => {
    expect(clampPitch(3)).toBe(0.55);
    expect(clampPitch(-3)).toBe(-0.9);
  });
  it('recovers invalid positions', () => {
    expect(respawnPosition([1, 2, 3], [NaN, 2, 3])).toEqual([1, 2, 3]);
    expect(withinWorld([0, 1, 0], 10, 10)).toBe(true);
    expect(withinWorld([6, 1, 0], 10, 10)).toBe(false);
  });
});
