import { CollisionWorld } from '../core/collision';
import { buildCampusZone, CAMPUS_IDS, isCampusId } from './campus';
import { buildInteriorZone, INTERIOR_IDS } from './interiors';
import type { Interactable, Zone, ZoneId } from './types';

export const ZONE_IDS: readonly ZoneId[] = [...CAMPUS_IDS, ...INTERIOR_IDS];
const known = new Set<unknown>(ZONE_IDS);

export const isZoneId = (value: unknown): value is ZoneId => known.has(value);

const zones = new Map<ZoneId, Zone>();
const interactableIndex = new Map<ZoneId, Map<string, Interactable>>();

/** Zone data is static, so it is built on first use and shared. */
export function getZone(id: ZoneId): Zone {
  let zone = zones.get(id);
  if (!zone) {
    zone = isCampusId(id) ? buildCampusZone(id) : buildInteriorZone(id);
    zones.set(id, zone);
  }
  return zone;
}

export function getInteractable(zoneId: ZoneId, id: string): Interactable | undefined {
  let index = interactableIndex.get(zoneId);
  if (!index) {
    index = new Map(getZone(zoneId).interactables.map((item) => [item.id, item]));
    interactableIndex.set(zoneId, index);
  }
  return index.get(id);
}

/** Each caller gets its own collision world because the open-door set is mutable. */
export function createCollision(id: ZoneId): CollisionWorld {
  const zone = getZone(id);
  return new CollisionWorld(zone.bounds, zone.boxes, zone);
}
