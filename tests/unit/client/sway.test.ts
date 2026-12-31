import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Sway } from '../../../src/game/character/sway';

/** A head 1.6 m up with the bone that hair hangs from. */
function hang(): { head: THREE.Object3D; bone: THREE.Object3D; sway: Sway } {
  const head = new THREE.Object3D();
  const bone = new THREE.Object3D();
  head.add(bone);
  head.position.y = 1.6;
  bone.position.y = 0.05;
  head.updateMatrixWorld(true);
  return { head, bone, sway: new Sway() };
}
/** Where the end of the hair points, seen from the head. */
const end = (bone: THREE.Object3D): THREE.Vector3 =>
  new THREE.Vector3(0, -1, 0).applyQuaternion(bone.quaternion);
const FRAME = 1 / 60;

describe('long hair', () => {
  it('hangs still on somebody who stands still', () => {
    const { bone, sway } = hang();
    for (let i = 0; i < 120; i += 1) sway.update(bone, FRAME);
    expect(end(bone).y).toBeCloseTo(-1, 6);
  });

  it('streams behind a runner, swings past when they stop, and settles', () => {
    const { head, bone, sway } = hang();
    const run = (seconds: number, speed: number): number[] => {
      const seen: number[] = [];
      for (let i = 0; i < seconds * 60; i += 1) {
        head.position.z += speed * FRAME;
        head.updateMatrixWorld(true);
        sway.update(bone, FRAME);
        seen.push(end(bone).z);
      }
      return seen;
    };
    run(0.2, 0);
    const away = run(1.5, 5);
    expect(Math.min(...away)).toBeLessThan(-0.15);
    expect(away.at(-1)).toBeLessThan(-0.05);
    const after = run(4, 0);
    expect(Math.max(...after)).toBeGreaterThan(0.03);
    expect(Math.abs(after.at(-1)!)).toBeLessThan(0.005);
  });

  it('never swings through the neck, whatever the frame rate', () => {
    for (const dt of [1 / 144, 1 / 30, 0.2]) {
      const { head, bone, sway } = hang();
      for (let t = 0; t < 6; t += dt) {
        head.position.set(Math.sin(t * 5) * 0.6, 1.6, Math.cos(t * 7) * 0.6);
        head.rotation.y = Math.sin(t * 6) * 1.2;
        head.updateMatrixWorld(true);
        sway.update(bone, dt);
        const { x, y, z } = end(bone);
        expect(Number.isFinite(x)).toBe(true);
        expect(y).toBeLessThan(-Math.cos(0.345));
        expect(z).toBeLessThan(0.12);
      }
    }
  });

  it('starts afresh after somebody is moved to another place', () => {
    const { head, bone, sway } = hang();
    sway.update(bone, FRAME);
    head.position.x = 80;
    head.updateMatrixWorld(true);
    sway.update(bone, FRAME);
    expect(end(bone).y).toBeCloseTo(-1, 6);
  });
});
