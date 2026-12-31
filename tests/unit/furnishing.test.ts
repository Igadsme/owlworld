import fs from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FURNITURE, type FurnitureKind } from '../../shared/world/furniture';
import { getInterior, INTERIOR_IDS } from '../../shared/world/interiors';
import { decorate } from '../../src/game/world/decor';
import { drawPiece, modelFor } from '../../src/game/world/furnishings';
import { roomAt } from '../../src/game/world/interior';
import { SCREENS, ScreenWall } from '../../src/game/world/screens';

const { files } = JSON.parse(fs.readFileSync('assets/registry.json', 'utf8')) as {
  files: { models?: { id: string }[] }[];
};
const shipped = new Set(files.flatMap(({ models }) => (models ?? []).map(({ id }) => id)));
/** Every eighth building is enough: they share the code and differ in shape. */
const SAMPLE = INTERIOR_IDS.filter((_, i) => i % 8 === 0);

describe('furnished rooms', () => {
  it('use one kind of chair in each room, and only models that ship', () => {
    const kinds = new Set<string>();
    const drawn = new Set<string>();
    for (const zone of SAMPLE) {
      const interior = getInterior(zone);
      const rooms = new Map<string, string>();
      for (const piece of interior.furniture) {
        const room = roomAt(interior, piece.floor, piece.x, piece.z);
        const look = modelFor(piece, room, interior.building);
        const name = 'model' in look ? look.model : look.drawn;
        if ('model' in look) expect(shipped.has(name), name).toBe(true);
        else if (!drawn.has(name)) {
          drawn.add(name);
          expect(drawPiece(look.drawn, '#46596b', 0), name).not.toBeNull();
        }
        if (piece.kind !== 'chair') continue;
        kinds.add(name);
        const key = `${piece.floor}:${room?.index}`;
        expect(rooms.get(key) ?? name, `${zone} ${room?.name}`).toBe(name);
        rooms.set(key, name);
      }
    }
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it('carry small things on their tables and safety gear on their walls', () => {
    const found = new Set<string>();
    for (const zone of [
      ...SAMPLE,
      'kennesaw/science-building',
      'marietta/engineering-technology-center',
    ]) {
      const interior = getInterior(zone as (typeof SAMPLE)[number]);
      for (let floor = 0; floor < interior.floors; floor += 1)
        for (const [model, matrices] of decorate(interior, floor, () => 2)) {
          expect(shipped.has(model), model).toBe(true);
          found.add(model);
          const y0 = floor * interior.floorHeight;
          for (const { elements } of matrices) {
            expect(elements[13], model).toBeGreaterThanOrEqual(y0);
            expect(elements[13], model).toBeLessThan(y0 + 3);
          }
        }
    }
    for (const model of ['extinguisher', 'fire-alarm', 'microscope', 'glassware', 'vice'])
      expect(found.has(model), model).toBe(true);
  });

  it('show every screen in front of the piece it belongs to', () => {
    for (const [kind, screens] of Object.entries(SCREENS) as [
      FurnitureKind,
      NonNullable<(typeof SCREENS)[FurnitureKind]>,
    ][])
      for (const screen of screens) {
        const wall = new ScreenWall();
        expect(wall.empty).toBe(true);
        wall.add(screen, new THREE.Matrix4(), kind);
        const geometry = wall.build();
        const { position, uv, index } = geometry.attributes as Record<
          string,
          THREE.BufferAttribute
        > & { index?: undefined };
        expect(index).toBeUndefined();
        expect(position.count).toBe(4);
        for (let i = 0; i < 4; i += 1) {
          expect(Math.abs(position.getX(i)), kind).toBeLessThan(FURNITURE[kind].width / 2 + 0.05);
          expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
          expect(uv.getX(i)).toBeLessThanOrEqual(1);
          expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
          expect(uv.getY(i)).toBeLessThanOrEqual(1);
        }
        geometry.computeVertexNormals();
        expect(Math.sign(geometry.attributes.normal.getZ(0)), kind).toBe(screen.back ? -1 : 1);
      }
  });
});
