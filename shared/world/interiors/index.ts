import type { BoxCollider, SegmentCollider, Surface } from '../../core/collision';
import { boxAt } from '../../core/collision';
import type { Bounds } from '../../core/movement';
import { buildingOf, campusOf, CAMPUS_IDS, getCampus } from '../campus';
import { furnitureSpec, usingRadius, type FurnitureKind } from '../furniture';
import type { Interactable, Zone, ZoneId } from '../types';
import { furnish, turnOffset } from './furnish';
import { DOOR_WIDTH, layOut, WALL_THICKNESS } from './layout';
import { sealUnreachable } from './reach';
import type { Furniture, Interior, WallSegment } from './types';

export * from './types';
export { DOOR_WIDTH, FLOOR_HEIGHT, WALL_THICKNESS } from './layout';
export { TIER, turnOffset } from './furnish';

export const INTERIOR_IDS: readonly ZoneId[] = CAMPUS_IDS.flatMap((id) =>
  getCampus(id).buildings.flatMap((building) => (building.interior ? [building.interior] : [])),
);

const interiors = new Map<ZoneId, Interior>();

/** Floor plans are worked out from the outline the first time anyone needs them. */
export function getInterior(zone: ZoneId): Interior {
  let interior = interiors.get(zone);
  if (!interior) {
    const building = buildingOf(zone);
    if (!building) throw new Error(`No building for ${zone}`);
    const layout = layOut(building);
    const furniture = sealUnreachable(layout, furnish(layout));
    interior = { ...layout, furniture };
    interiors.set(zone, interior);
  }
  return interior;
}

/** Height of the raised seating at a spot, or 0 on the flat floor. */
export function riserHeight({ risers }: Interior, floor: number, x: number, z: number): number {
  for (const riser of risers)
    if (
      riser.floor === floor &&
      x >= riser.minX &&
      x <= riser.maxX &&
      z >= riser.minZ &&
      z <= riser.maxZ
    )
      return riser.height;
  return 0;
}

function wallBox(wall: WallSegment, minY: number, maxY: number): BoxCollider {
  const t = WALL_THICKNESS / 2;
  const alongX = wall.z1 === wall.z2;
  return {
    minX: Math.min(wall.x1, wall.x2) - (alongX ? 0 : t),
    maxX: Math.max(wall.x1, wall.x2) + (alongX ? 0 : t),
    minZ: Math.min(wall.z1, wall.z2) - (alongX ? t : 0),
    maxZ: Math.max(wall.z1, wall.z2) + (alongX ? t : 0),
    minY,
    maxY,
  };
}

/** The floor above ground, in up to four pieces around the stairwell. */
export function slabs(bounds: Bounds, hole: Bounds): Bounds[] {
  return [
    { ...bounds, maxZ: hole.minZ },
    { ...bounds, minZ: hole.maxZ },
    { ...bounds, minZ: hole.minZ, maxZ: hole.maxZ, maxX: hole.minX },
    { ...bounds, minZ: hole.minZ, maxZ: hole.maxZ, minX: hole.maxX },
  ].filter((piece) => piece.maxX > piece.minX && piece.maxZ > piece.minZ);
}

function coreColliders({ core, floors, floorHeight: height, bounds }: Interior): {
  boxes: BoxCollider[];
  surfaces: Surface[];
} {
  const boxes: BoxCollider[] = [];
  const surfaces: Surface[] = [];
  if (!core) return { boxes, surfaces };
  const { stairs, axis, lift } = core;
  const rail = 0.08;
  for (let floor = 0; floor < floors; floor += 1) {
    const y = floor * height;
    if (floor > 0)
      for (const piece of slabs(bounds, stairs))
        surfaces.push({ ...piece, y0: y, y1: y, axis: 'x' });
    const climbs = floor < floors - 1;
    if (climbs) surfaces.push({ ...stairs, y0: y, y1: y + height, axis });
    // Rails run up both long sides. The top floor also closes the end above the drop.
    const maxY = y + (climbs ? height + 0.2 : 1.1);
    const sides =
      axis === 'x'
        ? [
            { ...stairs, maxZ: stairs.minZ + rail },
            { ...stairs, minZ: stairs.maxZ - rail },
          ]
        : [
            { ...stairs, maxX: stairs.minX + rail },
            { ...stairs, minX: stairs.maxX - rail },
          ];
    for (const side of sides) boxes.push({ ...side, minY: y, maxY, seeThrough: true });
    if (!climbs)
      boxes.push({
        ...stairs,
        ...(axis === 'x' ? { maxX: stairs.minX + rail } : { maxZ: stairs.minZ + rail }),
        minY: y,
        maxY,
        seeThrough: true,
      });
    // The far end of the ground flight is hollow underneath and closed off.
    if (floor === 0)
      boxes.push({
        ...stairs,
        ...(axis === 'x' ? { minX: stairs.maxX - rail } : { minZ: stairs.maxZ - rail }),
        minY: 0,
        maxY: height - 0.3,
      });
    if (lift) boxes.push({ ...lift, minY: y, maxY: y + height });
  }
  return { boxes, surfaces };
}

export function buildInteriorZone(id: ZoneId): Zone {
  const interior = getInterior(id);
  const campus = campusOf(id);
  const { floorHeight: height, floors, ring, bounds, core } = interior;
  const top = floors * height;
  const segments: SegmentCollider[] = ring.map(([x1, z1], i) => {
    const [x2, z2] = ring[(i + 1) % ring.length];
    return { x1, z1, x2, z2, minY: 0, maxY: top };
  });
  const { boxes, surfaces } = coreColliders(interior);
  const interactables: Interactable[] = [];
  for (const wall of interior.walls)
    boxes.push(wallBox(wall, wall.floor * height, (wall.floor + 1) * height));
  for (const door of interior.doors) {
    const y = door.floor * height;
    const leaf = boxAt(
      door.x,
      door.z,
      door.axis === 'x' ? DOOR_WIDTH : 0.12,
      door.axis === 'x' ? 0.12 : DOOR_WIDTH,
      y,
      y + 2.4,
      door.locked ? undefined : door.id,
    );
    boxes.push(leaf, { ...leaf, minY: y + 2.4, maxY: y + height });
    interactables.push({
      id: door.id,
      kind: door.locked ? 'sign' : 'door',
      x: door.x,
      y,
      z: door.z,
      radius: 1.7,
      label: door.label,
      prompt: door.locked ? 'Knock' : 'Open',
      ...(door.locked ? { text: 'It is locked. This room is private.' } : {}),
    });
  }
  for (const { floor, height: rise, ...area } of interior.risers) {
    const y = floor * height;
    boxes.push({ ...area, minY: y, maxY: y + rise, seeThrough: true });
  }
  interior.furniture.forEach((piece, index) => {
    const spec = furnitureSpec(piece.kind);
    const sideways = piece.turn % 2 !== 0;
    if (spec.solid)
      boxes.push(
        boxAt(
          piece.x,
          piece.z,
          sideways ? spec.depth : spec.width,
          sideways ? spec.width : spec.depth,
          piece.y,
          piece.y + spec.height,
        ),
      );
    const interact = piece.interact ?? EVERYDAY[piece.kind];
    if (interact)
      interactables.push({
        id: `${piece.kind}:${index}`,
        x: piece.x,
        y: piece.y,
        z: piece.z,
        radius: usingRadius(piece.kind),
        ...interact,
      });
    spec.seats?.forEach((seat, seatIndex) => {
      const [ox, oz] = turnOffset(seat.x, seat.z, piece.turn);
      interactables.push({
        id: `seat:${index}:${seatIndex}`,
        kind: 'seat',
        x: piece.x + ox,
        y: piece.y,
        z: piece.z + oz,
        radius: 1.5,
        label: SEAT_LABELS[piece.kind] ?? 'Seat',
        prompt: piece.kind === 'bed' ? 'Rest' : 'Sit',
        facing: (piece.turn * Math.PI) / 2 + Math.PI,
        seatHeight: seat.height,
        tag: piece.seatTag ?? 'seat',
      });
    });
  });
  const front = core?.liftFront;
  if (front)
    for (let floor = 0; floor < floors; floor += 1)
      interactables.push({
        id: `lift:${floor}`,
        kind: 'lift',
        x: front[0],
        y: floor * height,
        z: front[1],
        radius: 1.6,
        label: `Lift, floor ${floor + 1} of ${floors}`,
        prompt: 'Choose a floor',
        facing: (core.liftFacing ?? 0) + Math.PI,
      });
  interactables.push({
    id: 'exit',
    kind: 'exit',
    x: 0,
    y: 0,
    z: -0.2,
    radius: 2.2,
    label: getCampus(campus).name,
    prompt: 'Go outside',
    zone: campus,
  });
  return {
    id,
    campus,
    name: interior.name,
    indoor: true,
    spawn: [interior.entry[0], 0, interior.entry[1]],
    spawnFacing: 0,
    bounds,
    boxes,
    circles: [],
    surfaces,
    segments,
    rings: [],
    interactables,
  };
}

/** What the ordinary things in a building do, unless the room gives them a job of their own. */
const EVERYDAY: Partial<Record<FurnitureKind, NonNullable<Furniture['interact']>>> = {
  recycling: {
    kind: 'station',
    label: 'Recycling bins',
    prompt: 'Sort your rubbish',
    tag: 'recycle',
    text: 'Bottle left, paper middle, the rest right. The lid closes softly.',
  },
  trash: {
    kind: 'station',
    label: 'Bin',
    prompt: 'Throw something away',
    tag: 'recycle',
    text: 'A receipt from last week. Your pocket feels lighter.',
  },
  'water-fountain': {
    kind: 'station',
    label: 'Water fountain',
    prompt: 'Fill your bottle',
    tag: 'water',
    text: 'Cold and quick. The counter says 48,213 bottles saved.',
  },
  tv: {
    kind: 'inspect',
    label: 'Information screen',
    prompt: 'Read',
    // It hangs behind the sofas, and is made to be read from there.
    radius: 5,
    tag: 'screen',
    text: 'The front desk keeps lost things until Friday. Quiet hours end at 6 pm. All of it is made up for the game.',
  },
};

const SEAT_LABELS: Partial<Record<FurnitureKind, string>> = {
  sofa: 'Sofa',
  armchair: 'Armchair',
  beanbag: 'Beanbag',
  bench: 'Bench',
  chair: 'Chair',
  stool: 'Stool',
  bed: 'Bed',
  'weight-bench': 'Weight bench',
  'theatre-row': 'Theatre seat',
  bleachers: 'Bleachers',
};
