import { describe, expect, it } from 'vitest';
import { MOVEMENT } from '../../shared/core/controller';
import { PICKUPS } from '../../shared/activities/pickups';
import { QUESTS } from '../../shared/activities/quests';
import { getNavGrid, pathLength, samplePath, type Point } from '../../shared/nav/grid';
import {
  AREAS,
  BUILDINGS,
  CAMPUS_SPAWN,
  doorPoint,
  insideBuilding,
  placeAt,
  PROPS,
} from '../../shared/world/campus';
import { campusExit, INTERIORS, type InteriorId } from '../../shared/world/interiors';
import { createCollision, getInteractable, getZone, ZONE_IDS } from '../../shared/world/zones';

const interiors = Object.keys(INTERIORS) as InteriorId[];

/** Follows a route in small steps and fails if any of them would clip a solid. */
function expectClear(zone: (typeof ZONE_IDS)[number], points: Point[]): void {
  const collision = createCollision(zone);
  for (const box of getZone(zone).boxes) if (box.id) collision.openDoors.add(box.id);
  const length = pathLength(points);
  for (let d = 0; d <= length; d += 0.25) {
    const { x, z } = samplePath(points, d);
    expect(collision.overlaps(x, 0, z, 0.2, MOVEMENT.height), `${zone} ${x},${z}`).toBe(false);
  }
}

describe('campus layout', () => {
  it('has every requested kind of place and unique ids', () => {
    const ids = [...BUILDINGS.map((b) => b.id), ...AREAS.map((a) => a.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(BUILDINGS.length).toBeGreaterThanOrEqual(12);
    for (const place of [...BUILDINGS, ...AREAS])
      expect(['approximated', 'fictional']).toContain(place.provenance);
  });
  it('keeps buildings apart and props out of buildings', () => {
    for (const a of BUILDINGS)
      for (const b of BUILDINGS) {
        if (a === b) continue;
        const apart =
          Math.abs(a.x - b.x) > (a.width + b.width) / 2 + 3 ||
          Math.abs(a.z - b.z) > (a.depth + b.depth) / 2 + 3;
        expect(apart, `${a.id} vs ${b.id}`).toBe(true);
      }
    for (const prop of PROPS)
      expect(insideBuilding(prop.x, prop.z, 0), `${prop.kind} ${prop.x},${prop.z}`).toBe(false);
  });
  it('names places for discovery', () => {
    expect(placeAt(0, 24)?.id).toBe('green');
    const library = BUILDINGS.find((b) => b.id === 'library')!;
    expect(placeAt(library.x, library.z + library.depth / 2 + 2)?.id).toBe('library');
    expect(placeAt(-150, -100)).toBeNull();
  });
  it('gives every zone a free spawn and unique interactables', () => {
    for (const id of ZONE_IDS) {
      const zone = getZone(id);
      expect(
        createCollision(id).overlaps(...zone.spawn, MOVEMENT.radius, MOVEMENT.height),
        id,
      ).toBe(false);
      const ids = zone.interactables.map((item) => item.id);
      expect(new Set(ids).size, id).toBe(ids.length);
    }
  });
});

describe('interiors', () => {
  it('connect to campus both ways', () => {
    for (const id of interiors) {
      expect(getInteractable('campus', `enter:${id}`)?.zone).toBe(id);
      expect(getInteractable(id, `exit:${id}`)?.zone).toBe('campus');
      const { position } = campusExit(id);
      expect(
        createCollision('campus').overlaps(...position, MOVEMENT.radius, MOVEMENT.height),
        id,
      ).toBe(false);
    }
  });
  it('let players walk from the entrance to every reachable interactable', () => {
    for (const id of interiors) {
      const zone = getZone(id);
      const grid = getNavGrid(id);
      const entry: Point = [zone.spawn[0], zone.spawn[2]];
      for (const item of zone.interactables) {
        if (item.y > 0.5) continue;
        const path = grid.findPath(entry, [item.x, item.z]);
        expect(path, `${id}/${item.id}`).not.toBeNull();
        const end = path![path!.length - 1];
        const gap = Math.hypot(end[0] - item.x, end[1] - item.z);
        expect(gap, `${id}/${item.id} is out of reach`).toBeLessThan(item.radius);
      }
    }
  });
});

describe('navigation', () => {
  it('routes between all building entrances without touching a wall', () => {
    const grid = getNavGrid('campus');
    const spawn: Point = [CAMPUS_SPAWN[0], CAMPUS_SPAWN[2]];
    for (const building of BUILDINGS) {
      const path = grid.findPath(spawn, doorPoint(building, 1.8));
      expect(path, building.id).not.toBeNull();
      expectClear('campus', path!);
    }
  });
  it('prefers walkways over cutting across grass', () => {
    const grid = getNavGrid('campus');
    const path = grid.findPath([-38, -24], [-38, 44])!;
    for (const [x] of path) expect(Math.abs(x + 38)).toBeLessThan(3);
  });
  it('returns null when nothing is walkable', () => {
    const grid = getNavGrid('campus');
    expect(grid.findPath([5000, 5000], [0, 0])).toBeNull();
    expect(grid.isWalkable(BUILDINGS[0].x, BUILDINGS[0].z)).toBe(false);
  });
  it('samples positions and headings along a path', () => {
    const path: Point[] = [
      [0, 0],
      [0, -10],
      [10, -10],
    ];
    expect(samplePath(path, 5)).toMatchObject({ x: 0, z: -5 });
    expect(samplePath(path, 5).facing).toBeCloseTo(0);
    expect(samplePath(path, 15)).toMatchObject({ x: 5, z: -10 });
    expect(samplePath(path, 99)).toMatchObject({ x: 10, z: -10 });
  });
  it('places every pickup and quest marker somewhere reachable', () => {
    for (const pickup of PICKUPS) {
      const zone = getZone(pickup.zone);
      const path = getNavGrid(pickup.zone).findPath(
        [zone.spawn[0], zone.spawn[2]],
        [pickup.x, pickup.z],
      );
      expect(path, pickup.id).not.toBeNull();
      const [x, z] = path![path!.length - 1];
      expect(Math.hypot(x - pickup.x, z - pickup.z), pickup.id).toBeLessThan(1.8);
    }
    for (const quest of QUESTS)
      for (const step of quest.steps)
        if (step.marker?.zone === 'campus')
          expect(
            getNavGrid('campus').findPath([0, 82], [step.marker.x, step.marker.z]),
            quest.id,
          ).not.toBeNull();
  });
});
