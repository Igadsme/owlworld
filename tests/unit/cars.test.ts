// @vitest-environment node
import fs from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { VEHICLES } from '../../shared/traffic/kinds';
import { carsFrom, type Cars } from '../../src/game/world/cars';

const triangles = (parts: Iterable<THREE.BufferGeometry>): number =>
  [...parts].reduce((sum, part) => sum + part.index!.count / 3, 0);
const boxOf = (parts: Iterable<THREE.BufferGeometry>): THREE.Box3 => {
  const box = new THREE.Box3();
  for (const part of parts) {
    part.computeBoundingBox();
    box.union(part.boundingBox!);
  }
  return box;
};

let cars: Cars;
beforeAll(async () => {
  const file = fs.readFileSync('public/assets/cars.glb');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  cars = carsFrom((await loader.parseAsync(data as ArrayBuffer, '')).scene);
});

describe.each(['sedan', 'suv', 'pickup'] as const)('the %s', (kind) => {
  it('is as large as the rules say and stands on its wheels', () => {
    const { body, wheel, wheels, radius } = cars.model(kind, '#7a1f24', 0);
    const box = boxOf(body.values());
    const size = box.getSize(new THREE.Vector3());
    expect(Math.abs(size.z - VEHICLES[kind].length)).toBeLessThan(0.3);
    // Mirrors reach past the body.
    expect(size.x).toBeGreaterThan(VEHICLES[kind].width - 0.1);
    expect(size.x).toBeLessThan(VEHICLES[kind].width + 0.45);
    expect(box.min.y).toBeGreaterThan(0.1);
    expect(boxOf([wheel]).max.y).toBeCloseTo(radius, 1);
    expect(wheels.map(({ at }) => at[1])).toEqual([radius, radius, radius, radius]);
    expect(wheels.filter(({ steers }) => steers)).toHaveLength(2);
  });
  it('wears its paint and has every lamp', () => {
    const { body } = cars.model(kind, '#ff0000', 0);
    expect([...body.keys()].sort()).toEqual(['amber', 'glass', 'paint', 'red', 'trim', 'white']);
    const { color } = body.get('paint')!.attributes;
    expect([color.getX(0), color.getY(0), color.getZ(0)]).toEqual([1, 0, 0]);
    // It drives towards -Z, with white lamps ahead and red ones behind.
    expect(boxOf([body.get('white')!]).max.z).toBeLessThan(-1);
    expect(boxOf([body.get('red')!]).min.z).toBeGreaterThan(1);
  });
  it('has four doors that hang at their front edge', () => {
    const { doors } = cars.model(kind, '#ffffff', 0);
    expect(doors.map(({ hinge }) => [hinge!.side, hinge!.back])).toEqual([
      [-1, false],
      [1, false],
      [-1, true],
      [1, true],
    ]);
    for (const { body, hinge } of doors) {
      expect(body.has('glass')).toBe(true);
      const box = boxOf(body.values());
      const size = box.getSize(new THREE.Vector3());
      expect(size.y).toBeGreaterThan(0.9);
      expect(size.z).toBeGreaterThan(0.75);
      expect(size.z).toBeLessThan(1.5);
      expect(box.min.z).toBeGreaterThan(-0.15);
      expect(Math.sign(hinge!.at[0])).toBe(hinge!.side);
    }
    expect(cars.model(kind, '#ffffff', 1).doors).toEqual([]);
  });
  it('has a cabin and a steering wheel that only the car to drive carries', () => {
    const near = cars.model(kind, '#ffffff', 0);
    expect(near.steering!.at[0]).toBeCloseTo(VEHICLES[kind].seats[0].right, 1);
    // Within reach of the driver's hands.
    const ahead = -near.steering!.at[2] - VEHICLES[kind].seats[0].forward;
    expect(ahead).toBeGreaterThan(0.25);
    expect(ahead).toBeLessThan(0.5);
    expect(cars.model(kind, '#ffffff', 1).steering).toBeUndefined();
    const whole = triangles(near.body.values());
    const doors = near.doors.reduce((sum, { body }) => sum + triangles(body.values()), 0);
    expect(whole + doors).toBeGreaterThan(
      triangles(cars.model(kind, '#ffffff', 0, false).body.values()),
    );
  });
  it('is lighter further away, and turned round when it is parked', () => {
    const near = cars.parked(kind, 0);
    const far = cars.parked(kind, 1);
    expect([...near.keys()]).toEqual(['tint', 'main', 'glass', 'shade']);
    expect(triangles(near.values())).toBeLessThan(27_000);
    expect(triangles(far.values())).toBeLessThan(triangles(near.values()) / 3);
    expect(boxOf([near.get('main')!]).min.y).toBeCloseTo(0, 1);
  });
});

describe('the shuttle', () => {
  it('is as large as the rules say, with two doors on the kerb side', () => {
    const { body, doors, wheels } = cars.shuttle();
    const size = boxOf(body.values()).getSize(new THREE.Vector3());
    expect(Math.abs(size.z - VEHICLES.shuttle.length)).toBeLessThan(0.4);
    expect(size.y).toBeLessThan(VEHICLES.shuttle.height);
    expect([...body.keys()].sort()).toEqual([
      'amber',
      'glass',
      'lamp',
      'paint',
      'red',
      'sign',
      'trim',
      'white',
    ]);
    expect(doors).toHaveLength(4);
    for (const door of doors) {
      expect(door.slide).not.toBe(0);
      expect(boxOf(door.body.values()).min.x).toBeGreaterThan(1);
    }
    expect(wheels).toHaveLength(4);
    expect(triangles(body.values())).toBeLessThan(42_000);
  });
});
