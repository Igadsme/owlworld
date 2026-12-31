import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DESIGNS, designOf, lookOf, wallRun } from '../../src/game/world/designs';
import { buildExterior } from '../../src/game/world/buildings';
import { CAMPUS_IDS, buildCampusZone, GATE_COLUMNS, getCampus } from '../../shared/world/campus';

const buildings = CAMPUS_IDS.flatMap((id) => getCampus(id).buildings);
const find = (key: string) => buildings.find(({ campus, id }) => `${campus}/${id}` === key);

describe('building designs', () => {
  it('only describe buildings and walls that are on the map', () => {
    for (const [key, design] of Object.entries(DESIGNS)) {
      const building = find(key);
      expect(building, key).toBeDefined();
      expect(design.known.length, key).toBeGreaterThan(8);
      for (const [from, to] of design.walls ?? [])
        for (const edge of [from, to]) {
          expect(edge, key).toBeGreaterThanOrEqual(0);
          expect(edge, key).toBeLessThan(building!.ring.length);
        }
      for (const { ring, walls = [] } of design.masses ?? []) {
        for (const at of ring)
          if (typeof at === 'number') expect(building!.ring[at], `${key} ${at}`).toBeDefined();
        for (const edge of walls.flatMap(([from, to]) => [from, to]))
          expect(edge, key).toBeLessThan(ring.length);
      }
    }
  });

  it('give walls their own mode, also where the range passes the first corner', () => {
    const social = find('kennesaw/social-sciences-building')!;
    expect([18, 19, 0, 1].map((edge) => wallRun(social, edge)[2])).toEqual(
      Array(4).fill('curtain'),
    );
    expect(wallRun(social, 4)[2]).toBe('windows');
    expect(wallRun(find('kennesaw/zuckerman-museum')!, 12)[2]).toBe('blank');
  });

  it('build the brick of each campus, and leave the neighbours alone', () => {
    const plain = (campus: string) =>
      buildings.find(
        (b) => b.campus === campus && !b.context && b.style === 'brick' && !designOf(b),
      )!;
    expect(lookOf(plain('kennesaw')).wall).toBe('brick-tan');
    expect(lookOf(plain('marietta')).wall).toBe('brick');
    const neighbour = buildings.find((b) => b.context && b.style === 'brick');
    if (neighbour) expect(lookOf(neighbour).wall).toBe('brick');
  });

  it('draw every designed building with sound geometry, lighter from far away', () => {
    for (const key of Object.keys(DESIGNS)) {
      const building = find(key)!;
      const { height } = getCampus(building.campus);
      const [near, far] = [true, false].map((detailed) => {
        let triangles = 0;
        for (const part of buildExterior(building, height, detailed).parts.values()) {
          if (part.empty) continue;
          triangles += part.triangles;
          const geometry = part.build();
          const box = new THREE.Box3().setFromBufferAttribute(
            geometry.attributes.position as THREE.BufferAttribute,
          );
          expect([...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite), key).toBe(
            true,
          );
          // Nothing hangs far above or beyond the building it belongs to.
          expect(box.max.y, key).toBeLessThan(building.base + building.height + 12);
          expect(box.min.x, key).toBeGreaterThan(building.bounds.minX - 6);
          expect(box.max.z, key).toBeLessThan(building.bounds.maxZ + 6);
          geometry.dispose();
        }
        return triangles;
      });
      expect(far, key).toBeLessThan(near);
      expect(near, key).toBeLessThan(90_000);
    }
  });

  it('makes the gate columns solid', () => {
    const { circles } = buildCampusZone('kennesaw');
    for (const [x, z] of GATE_COLUMNS.kennesaw)
      expect(circles.some((c) => Math.hypot(c.x - x, c.z - z) <= c.radius)).toBe(true);
  });
});
