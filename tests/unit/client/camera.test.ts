import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CollisionWorld } from '../../../shared/core/collision';
import { CameraRig } from '../../../src/game/scene/CameraRig';
import { along, PHOTO_REACH, PhotoRig } from '../../../src/game/scene/PhotoRig';
import type { Shot } from '../../../src/state/store';

/** An empty, flat world. */
const world = {
  groundHeight: () => 0,
  raycast: () => 1,
  terrain: null,
} as unknown as CollisionWorld;
const INPUT = { yaw: 0, pitch: 0.24, distance: 5 };

describe('the camera behind the player', () => {
  const drive = (
    extra = {},
    seconds = 1,
    rig = new CameraRig(),
    camera = new THREE.PerspectiveCamera(55),
  ) => {
    for (let i = 0; i < seconds * 60; i += 1)
      rig.update(camera, [0, 0, 0], INPUT, world, {
        dt: 1 / 60,
        seated: false,
        sprinting: false,
        reducedMotion: false,
        ceiling: null,
        view: 'third',
        side: 'centre',
        fov: 55,
        ...extra,
      });
    return { rig, camera };
  };

  it('moves to the shoulder for a conversation and back afterwards', () => {
    const { rig, camera } = drive();
    const before = camera.position.clone();
    drive({ partner: [0, 1.58, -1.6] }, 3, rig, camera);
    expect(rig.talking).toBeGreaterThan(0.95);
    // Behind the player's shoulder, with both the player and the other person in view.
    expect(camera.position.z).toBeGreaterThan(0.7);
    expect(camera.position.z).toBeLessThan(1.4);
    expect(Math.abs(camera.position.x)).toBeGreaterThan(0.4);
    expect(camera.fov).toBeLessThan(45);
    const face = new THREE.Vector3(0, 1.58, -1.6).project(camera);
    expect(Math.abs(face.x)).toBeLessThan(0.5);
    expect(Math.abs(face.y)).toBeLessThan(0.5);
    drive({}, 3, rig, camera);
    expect(camera.position.distanceTo(before)).toBeLessThan(0.05);
  });

  it('stays put for whoever asked for less motion', () => {
    const { rig, camera } = drive({ reducedMotion: true });
    const before = camera.position.clone();
    drive({ reducedMotion: true, partner: [0, 1.58, -1.6], speed: 4, landed: 0.1 }, 1, rig, camera);
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-6);
    expect(rig.talking).toBe(0);
  });

  it('gives at the knees after a jump, and widens with speed', () => {
    const still = drive().camera.position.y;
    expect(drive({ landed: 0.15 }).camera.position.y).toBeLessThan(still - 0.04);
    expect(drive({ landed: 2 }).camera.position.y).toBeCloseTo(still, 5);
    expect(drive({ seated: true, speed: 15 }, 3).camera.fov).toBeGreaterThan(60);
  });
});

describe('the camera of photo mode', () => {
  const marks = [
    { at: [0, 2, 0], yaw: 3, pitch: 0 },
    { at: [4, 2, 0], yaw: -3, pitch: 0.2 },
    { at: [4, 2, 4], yaw: -2.5, pitch: 0 },
  ] as const;

  it('passes through every view and back, turning the short way', () => {
    marks.forEach((mark, i) => {
      const at = along(marks, i);
      at.at.forEach((value, n) => expect(value).toBeCloseTo(mark.at[n]));
    });
    expect(along(marks, 2.6).at).toEqual(along(marks, 2).at);
    expect(along(marks, 4).at[0]).toBeCloseTo(4);
    expect(along(marks, 5).at[0]).toBeCloseTo(0);
    // From 3 to -3 radians is a small turn, not most of a circle.
    expect(Math.abs(along(marks, 0.5).yaw - 3)).toBeLessThan(0.6);
    let last = along(marks, 0).at;
    for (let t = 0.02; t < 12; t += 0.02) {
      const { at } = along(marks, t);
      expect(Math.hypot(at[0] - last[0], at[2] - last[2])).toBeLessThan(0.2);
      last = at;
    }
  });

  const film = (shot: Shot, seconds: number, extra = {}) => {
    const rig = new PhotoRig();
    const camera = new THREE.PerspectiveCamera(50);
    camera.position.set(0, 1.6, 6);
    rig.begin(camera);
    for (let i = 0; i < seconds * 30; i += 1)
      rig.update(camera, [0, 0, 0], { x: 0, y: 0, z: 0 }, { yaw: 0, pitch: 0 }, world, {
        dt: 1 / 30,
        fov: 50,
        drift: true,
        shot,
        ceiling: null,
        ...extra,
      });
    return camera;
  };

  it('moves in, rises, and leans', () => {
    expect(film('push', 8).position.z).toBeLessThan(3.2);
    expect(film('push', 16).position.z).toBeCloseTo(6, 1);
    expect(film('rise', 8).position.y).toBeCloseTo(5.2, 1);
    const level = new THREE.Vector3(1, 0, 0).applyQuaternion(film('push', 1).quaternion);
    expect(level.y).toBeCloseTo(0);
    const leaning = film('push', 1, { tilt: 0.3 });
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(leaning.quaternion).y).toBeCloseTo(
      Math.sin(0.3),
      1,
    );
  });

  it('follows the views, but never leaves the player', () => {
    const far = [...marks, { at: [90, 2, 0], yaw: 0, pitch: 0 }];
    const camera = film('marks', 11, { marks: far });
    expect(camera.position.length()).toBeLessThan(PHOTO_REACH + 2);
    // A single view is no path, so the camera stays free.
    expect(film('marks', 2, { marks: marks.slice(0, 1) }).position.z).toBeCloseTo(6);
  });
});
