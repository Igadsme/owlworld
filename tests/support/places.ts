import { MOVEMENT } from '../../shared/core/controller';
import type { Vec3 } from '../../shared/core/movement';
import { getCampus, isOutdoors } from '../../shared/world/campus';
import type { CampusId, Interactable, ZoneId } from '../../shared/world/types';
import { createCollision, getZone } from '../../shared/world/zones';

export const LIBRARY = 'kennesaw/sturgis-library';
export const UNION = 'kennesaw/carmichael-student-center';
export const COMMONS = 'kennesaw/the-commons';
export const CLASSROOMS = 'kennesaw/kennesaw-hall';
export const LAB = 'marietta/atrium-building';
export const GYM = 'marietta/recreation-wellness-center';
export const HALL = 'marietta/norton-hall';

/** A position standing on the ground. */
export const onGround = (id: CampusId, x: number, z: number): Vec3 => [
  x,
  getCampus(id).height(x, z),
  z,
];

export function find(zone: ZoneId, wanted: (item: Interactable) => boolean): Interactable {
  const item = getZone(zone).interactables.find(wanted);
  if (!item) throw new Error(`Nothing like that in ${zone}.`);
  return item;
}

/** The closest free place to stand within reach of something. */
export function beside(zone: ZoneId, item: Pick<Interactable, 'x' | 'y' | 'z' | 'radius'>): Vec3 {
  const collision = createCollision(zone);
  for (let distance = 0; distance < item.radius; distance += 0.1)
    for (let turn = 0; turn < 16; turn += 1) {
      const angle = (turn * Math.PI) / 8;
      const x = item.x + Math.sin(angle) * distance;
      const z = item.z + Math.cos(angle) * distance;
      const y = isOutdoors(zone) ? getCampus(zone).height(x, z) : item.y;
      if (!collision.overlaps(x, y, z, MOVEMENT.radius + 0.02, MOVEMENT.height)) return [x, y, z];
    }
  throw new Error(`Nowhere to stand in ${zone}.`);
}
