import { describe, expect, it } from 'vitest';
import { getItem } from '../../shared/activities/items';
import { FURNITURE, type FurnitureKind } from '../../shared/world/furniture';
import { getInterior, INTERIOR_IDS, type RoomKind } from '../../shared/world/interiors';
import type { ZoneId } from '../../shared/world/types';
import { drawPiece, MODELLED } from '../../src/game/world/furnishings';

/** Kinds of furniture standing in the rooms of one kind. */
function kindsIn(zone: ZoneId, kind: RoomKind): Set<FurnitureKind> {
  const { rooms, furniture } = getInterior(zone);
  const found = new Set<FurnitureKind>();
  for (const { rect, floor } of rooms.filter((room) => room.kind === kind))
    for (const piece of furniture)
      if (
        piece.floor === floor &&
        piece.x > rect.minX &&
        piece.x < rect.maxX &&
        piece.z > rect.minZ &&
        piece.z < rect.maxZ
      )
        found.add(piece.kind);
  return found;
}

describe('rooms', () => {
  it('are equipped for what happens in them', () => {
    const wanted: [ZoneId, RoomKind, FurnitureKind[]][] = [
      ['kennesaw/the-commons', 'servery', ['pizza-oven', 'grill', 'salad-bar', 'till']],
      ['marietta/johnson-library', 'cafe', ['espresso-bar', 'menu-board']],
      ['kennesaw/prillaman-health-sciences', 'science-lab', ['exam-bed', 'skeleton']],
      ['kennesaw/science-building', 'science-lab', ['microscope-bench', 'lab-bench', 'fume-hood']],
      ['marietta/architecture-building', 'studio', ['drafting-table', 'model-table']],
      ['marietta/engineering-technology-center', 'workshop', ['robot-cell', 'workbench']],
      ['marietta/recreation-wellness-center', 'fitness', ['squat-rack', 'rower', 'gym-mirror']],
      ['kennesaw/burruss-building', 'classroom', ['projector-screen', 'whiteboard']],
    ];
    for (const [zone, kind, pieces] of wanted)
      expect([...kindsIn(zone, kind)], `${zone} ${kind}`).toEqual(expect.arrayContaining(pieces));
  });

  it('have somewhere to drink on the way, in most buildings', () => {
    const with_ = INTERIOR_IDS.filter((zone) =>
      getInterior(zone).furniture.some(({ kind }) => kind === 'water-fountain'),
    );
    expect(with_.length).toBeGreaterThan(INTERIOR_IDS.length * 0.65);
  });

  it('hand out only things that exist, and always say something when looked at', () => {
    for (const zone of INTERIOR_IDS)
      for (const { interact, kind } of getInterior(zone).furniture) {
        if (interact?.item) expect(getItem(interact.item), `${kind} in ${zone}`).toBeDefined();
        if (interact?.kind === 'inspect') expect(interact.text, kind).toBeTruthy();
      }
  });

  it('draws every piece inside its own space', () => {
    for (const [kind, spec] of Object.entries(FURNITURE) as [
      FurnitureKind,
      (typeof FURNITURE)[FurnitureKind],
    ][]) {
      if (MODELLED[kind]) continue;
      const drawn = drawPiece(kind, '#46596b', 0);
      expect(drawn, kind).not.toBeNull();
      for (const geometry of drawn!.values()) {
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        expect(min.y, kind).toBeGreaterThan(-0.12);
        // Backboards and barbells reach out over the floor on purpose.
        if (kind === 'hoop' || kind === 'weight-bench' || kind === 'squat-rack') continue;
        expect(max.x, kind).toBeLessThan(spec.width / 2 + 0.16);
        expect(min.x, kind).toBeGreaterThan(-spec.width / 2 - 0.16);
        expect(max.z, kind).toBeLessThan(spec.depth / 2 + 0.21);
        expect(min.z, kind).toBeGreaterThan(-spec.depth / 2 - 0.21);
        geometry.dispose();
      }
    }
  });
});
