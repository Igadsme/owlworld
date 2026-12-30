import { describe, expect, it } from 'vitest';
import { PICKUPS } from '../../shared/activities/pickups';
import { QUESTS } from '../../shared/activities/quests';
import { MOVEMENT } from '../../shared/core/controller';
import { getNavGrid } from '../../shared/nav/graph';
import { type NavGrid, pathLength, samplePath, type Point } from '../../shared/nav/grid';
import { findRoute, floorAt, sampleRoute, walkOutside } from '../../shared/nav/route';
import {
  buildingOf,
  CAMPUS_IDS,
  campusExit,
  campusOf,
  getCampus,
  getPlaces,
  isOutdoors,
  onPath,
  placeAt,
} from '../../shared/world/campus';
import { furnitureSpec } from '../../shared/world/furniture';
import { getInterior, INTERIOR_IDS } from '../../shared/world/interiors';
import { insideRing, ringDistance } from '../../shared/world/polygon';
import type { CampusId, ZoneId } from '../../shared/world/types';
import { createCollision, getInteractable, getZone, ZONE_IDS } from '../../shared/world/zones';
import { LIBRARY, UNION } from '../support/places';

/** Follows a route in small steps and fails if any of them would clip a solid. */
function expectClear(id: CampusId, points: Point[]): void {
  const collision = createCollision(id);
  const { height } = getCampus(id);
  const length = pathLength(points);
  for (let d = 0; d <= length; d += 0.3) {
    const { x, z } = samplePath(points, d);
    if (collision.overlaps(x, height(x, z), z, 0.2, MOVEMENT.height))
      expect.fail(`${id} is blocked at ${x},${z}`);
  }
}

/** Every cell that can be walked to. */
function flood(grid: NavGrid, from: Point): Point[] {
  const start = grid.nearest(from[0], from[1]);
  const seen = new Set([start]);
  const queue = [start];
  for (const index of queue)
    for (const next of [index - 1, index + 1, index - grid.columns, index + grid.columns])
      if (grid.cost(next) > 0 && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  return queue.map((index) => grid.center(index));
}

describe('campus geography', () => {
  it('has the buildings and grounds of both campuses under unique ids', () => {
    const named = (id: CampusId): string[] => getPlaces(id).map((place) => place.name);
    expect(named('kennesaw')).toEqual(
      expect.arrayContaining([
        'Horace W. Sturgis Library',
        'Carmichael Student Center',
        'Kennesaw Hall',
        'The Commons Dining Hall',
        'Convocation Center',
      ]),
    );
    expect(named('marietta')).toEqual(
      expect.arrayContaining([
        'Lawrence V. Johnson Library',
        'Joe Mack Wilson Student Center',
        'Atrium Building',
        'Globe',
      ]),
    );
    for (const id of CAMPUS_IDS) {
      const ids = [...getCampus(id).buildings, ...getPlaces(id)].map((item) => item.id);
      expect(new Set(ids).size, id).toBe(ids.length);
    }
  });
  it('keeps footprints in metres and close to their real place on the ground', () => {
    // Known ground distances, to catch a wrong projection or a flipped axis.
    const { buildings } = getCampus('kennesaw');
    const center = (id: string): Point => buildings.find((item) => item.id === id)!.center;
    const [libraryX, libraryZ] = center('sturgis-library');
    const [hallX, hallZ] = center('kennesaw-hall');
    // Kennesaw Hall is about 330 m east of the library.
    expect(hallX - libraryX).toBeGreaterThan(260);
    expect(hallX - libraryX).toBeLessThan(400);
    expect(Math.abs(hallZ - libraryZ)).toBeLessThan(90);
  });
  it('has real slopes under everything', () => {
    for (const id of CAMPUS_IDS) {
      const { bounds, height } = getCampus(id);
      const heights: number[] = [];
      for (let x = bounds.minX; x < bounds.maxX; x += 25)
        for (let z = bounds.minZ; z < bounds.maxZ; z += 25) heights.push(height(x, z));
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...heights) - Math.min(...heights), id).toBeGreaterThan(20);
    }
  });
  it('keeps props out of buildings', () => {
    for (const id of CAMPUS_IDS) {
      const { props, buildings } = getCampus(id);
      for (const prop of props)
        for (const { ring, bounds, style, id: name } of buildings)
          if (
            // Covered walkways have room underneath.
            style !== 'canopy' &&
            prop.x > bounds.minX &&
            prop.x < bounds.maxX &&
            prop.z > bounds.minZ &&
            prop.z < bounds.maxZ &&
            insideRing(ring, prop.x, prop.z)
          )
            expect.fail(`${prop.kind} stands inside ${name}`);
    }
  });
  it('names places for discovery', () => {
    expect(placeAt('kennesaw', 62, -8)?.id).toBe('kennesaw:campus-green');
    const { door } = buildingOf(LIBRARY)!;
    expect(placeAt('kennesaw', door.x + door.nx * 2, door.z + door.nz * 2)?.id).toBe(
      'kennesaw:sturgis-library',
    );
    expect(placeAt('kennesaw', -900, -900)).toBeNull();
  });
  it('gives every zone a free spawn and unique interactables', () => {
    for (const id of ZONE_IDS) {
      const zone = getZone(id);
      const free = !createCollision(id).overlaps(...zone.spawn, MOVEMENT.radius, MOVEMENT.height);
      expect(free, id).toBe(true);
      const ids = zone.interactables.map((item) => item.id);
      expect(new Set(ids).size, id).toBe(ids.length);
    }
  });
});

describe('interiors', () => {
  it('connect to their campus both ways', () => {
    for (const id of INTERIOR_IDS) {
      const campus = campusOf(id);
      const building = buildingOf(id)!;
      expect(getInteractable(campus, `enter:${building.id}`)?.zone).toBe(id);
      const exit = getZone(id).interactables.find((item) => item.kind === 'exit');
      expect(exit?.zone, id).toBe(campus);
      const { position } = campusExit(id);
      const free = !createCollision(campus).overlaps(...position, MOVEMENT.radius, MOVEMENT.height);
      expect(free, id).toBe(true);
    }
  });
  it('follow the outline of the real building and stay on their floors', () => {
    for (const id of INTERIOR_IDS) {
      const { ring, rooms, furniture, floors, floorHeight } = getInterior(id);
      expect(floors, id).toBeLessThanOrEqual(Math.max(1, buildingOf(id)!.floors));
      for (const room of rooms) {
        const [x, z] = room.center;
        expect(insideRing(ring, x, z) || ringDistance(ring, x, z) < 1, `${id} ${room.name}`).toBe(
          true,
        );
      }
      for (const piece of furniture)
        expect(piece.y, id).toBeGreaterThanOrEqual(piece.floor * floorHeight);
    }
  });
  it('let players walk from the entrance to what they can use on the ground floor', () => {
    let checked = 0;
    for (const id of INTERIOR_IDS) {
      const zone = getZone(id);
      const entry: Point = [zone.spawn[0], zone.spawn[2]];
      const reached = flood(getNavGrid(id, 0), entry);
      for (const item of zone.interactables) {
        // Doors nobody can open may belong to a wing that is closed off.
        if (item.y > 0.6 || item.kind === 'seat' || item.kind === 'sign') continue;
        checked += 1;
        if (!reached.some(([x, z]) => Math.hypot(x - item.x, z - item.z) < item.radius))
          expect.fail(`${id}/${item.id} is out of reach`);
      }
    }
    expect(checked).toBeGreaterThan(900);
  });
  it('do not show private rooms: those are locked and empty', () => {
    for (const id of INTERIOR_IDS) {
      const { rooms, furniture } = getInterior(id);
      for (const room of rooms.filter((candidate) => candidate.locked)) {
        const { minX, maxX, minZ, maxZ } = room.rect;
        const inside = furniture.filter(
          (piece) =>
            piece.floor === room.floor &&
            piece.x > minX &&
            piece.x < maxX &&
            piece.z > minZ &&
            piece.z < maxZ,
        );
        expect(inside, `${id} ${room.name}`).toEqual([]);
      }
    }
  });
});

describe('navigation', () => {
  it('leads from the plaza to every place without touching a wall', () => {
    for (const id of CAMPUS_IDS) {
      const { spawn } = getCampus(id).anchors;
      for (const place of getPlaces(id)) {
        const path = walkOutside(id, spawn, place.goal);
        expect(path, place.id).not.toBeNull();
        const [x, z] = path!.at(-1)!;
        const gap = Math.hypot(x - place.goal[0], z - place.goal[1]);
        // Woods and ponds are reached at their edge.
        expect(gap, place.id).toBeLessThan(place.building ? 3 : 60);
        expectClear(id, path!);
      }
    }
  });
  it('prefers walkways over cutting across grass', () => {
    const path = walkOutside('kennesaw', [31.6, -5.6], [-108, 26])!;
    const length = pathLength(path);
    let paved = 0;
    let steps = 0;
    for (let d = 0; d < length; d += 1) {
      const { x, z } = samplePath(path, d);
      steps += 1;
      if (onPath('kennesaw', x, z, 1)) paved += 1;
    }
    expect(paved / steps).toBeGreaterThan(0.6);
  });
  it('returns null when nothing is walkable', () => {
    const grid = getNavGrid('kennesaw');
    expect(grid.findPath([5000, 5000], [0, 0])).toBeNull();
    const [x, z] = buildingOf(LIBRARY)!.center;
    expect(grid.isWalkable(x, z)).toBe(false);
  });
  it('goes out of one building, across campus, and up the stairs of another', () => {
    const { core } = getInterior(LIBRARY);
    const route = findRoute(
      { zone: UNION, x: 0, z: -4, floor: 0 },
      { zone: LIBRARY, x: core!.stairs.minX - 1, z: core!.stairs.maxZ + 1.5, floor: 1 },
    )!;
    expect(route.legs.map((part) => part.zone)).toEqual([
      UNION,
      'kennesaw',
      LIBRARY,
      LIBRARY,
      LIBRARY,
    ]);
    expect(route.legs[3]).toMatchObject({ floor: 0, toFloor: 1 });
    expect(route.length).toBeCloseTo(
      route.legs.reduce((total, part) => total + part.length, 0),
      5,
    );
    const end = sampleRoute(route, route.length);
    expect(end.zone).toBe(LIBRARY);
    expect(floorAt(LIBRARY, end.y)).toBe(1);
  });
  it('knows there is no way to walk between the campuses', () => {
    const at = (zone: ZoneId) => ({ zone, x: 0, z: 0, floor: 0 });
    expect(findRoute(at('kennesaw'), at('marietta'))).toBeNull();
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
    const reaches = (zone: ZoneId, x: number, z: number, floor: number): number => {
      const { spawn } = getZone(zone);
      const start: Point =
        floor > 0
          ? (() => {
              const { stairs } = getInterior(zone).core!;
              return [stairs.maxX + 0.7, (stairs.minZ + stairs.maxZ) / 2];
            })()
          : [spawn[0], spawn[2]];
      const path = isOutdoors(zone)
        ? walkOutside(zone, start, [x, z])
        : getNavGrid(zone, floor).findPath(start, [x, z]);
      const end = path?.at(-1);
      return end ? Math.hypot(end[0] - x, end[1] - z) : Infinity;
    };
    for (const pickup of PICKUPS)
      expect(reaches(pickup.zone, pickup.x, pickup.z, pickup.floor), pickup.id).toBeLessThan(1.8);
    for (const quest of QUESTS)
      for (const step of quest.steps)
        if (step.marker)
          expect(
            reaches(step.marker.zone, step.marker.x, step.marker.z, 0),
            `${quest.id}: ${step.text}`,
          ).toBeLessThan(3);
  });
});

describe('furnished rooms', () => {
  const teaching = new Set(['classroom', 'lecture', 'science-lab', 'computer-lab', 'studio']);

  it('hangs boards, screens, and pictures on a wall, clear of every door', () => {
    const hung = new Set(['whiteboard', 'tv', 'notice-board', 'painting']);
    const wrong: string[] = [];
    for (const zone of INTERIOR_IDS) {
      const { furniture, doors } = getInterior(zone);
      for (const piece of furniture) {
        if (!hung.has(piece.kind)) continue;
        const { width } = furnitureSpec(piece.kind);
        const flat = piece.turn % 2 === 0;
        const over = doors.some((door) => {
          if (door.floor !== piece.floor) return false;
          const [along, away] = flat
            ? [door.x - piece.x, door.z - piece.z]
            : [door.z - piece.z, door.x - piece.x];
          return Math.abs(away) < 0.4 && Math.abs(along) < width / 2 + 0.5;
        });
        if (over) wrong.push(`${zone}: ${piece.kind} at ${piece.x}, ${piece.z}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('leaves no large teaching room empty, even one with a store room behind it', () => {
    const empty: string[] = [];
    for (const zone of INTERIOR_IDS) {
      const { rooms, furniture } = getInterior(zone);
      for (const { kind, name, floor, locked, rect } of rooms) {
        const [w, d] = [rect.maxX - rect.minX, rect.maxZ - rect.minZ];
        if (locked || !teaching.has(kind) || Math.min(w, d) < 7) continue;
        const inside = furniture.filter(
          (piece) =>
            piece.floor === floor &&
            piece.x > rect.minX &&
            piece.x < rect.maxX &&
            piece.z > rect.minZ &&
            piece.z < rect.maxZ,
        );
        if (inside.length < 6) empty.push(`${zone}: ${name}`);
      }
    }
    expect(empty).toEqual([]);
  });
});
