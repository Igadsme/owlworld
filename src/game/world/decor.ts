import * as THREE from 'three';
import { hashString } from '../../../shared/core/math';
import { furnitureSpec, type FurnitureKind } from '../../../shared/world/furniture';
import { DOOR_WIDTH, WALL_THICKNESS } from '../../../shared/world/interiors';
import type { Interior, InteriorDoor, RoomKind } from '../../../shared/world/interiors/types';

interface Prop {
  model: string;
  x: number;
  y: number;
  z: number;
  turn?: number;
  scale?: number;
}

const BAKED: readonly Prop[] = [0.534, 0.794, 1.044].flatMap((y, shelf) =>
  [0, 1, 2, 3].map((i) => ({
    model: (i + shelf) % 3 === 0 ? 'cake' : 'croissant',
    x: -0.63 + (i * 2 + (shelf % 2 ? 0 : 1)) * 0.18,
    y,
    z: [0, -0.06, -0.1][shelf],
    turn: i * 0.7,
    scale: (i + shelf) % 3 === 0 ? 0.75 : 0.85,
  })),
);

/** Scanned things that stand on a piece of furniture. `seed` is different for every copy. */
function onTop(kind: FurnitureKind, variant: number, seed: number): readonly Prop[] {
  switch (kind) {
    case 'microscope-bench':
      return [-1.15, -0.25, 0.55].map((x) => ({
        model: 'microscope',
        x,
        y: 0.92,
        z: 0.27,
        turn: ((seed % 7) - 3) * 0.05,
        scale: 0.85,
      }));
    case 'lab-bench':
      return variant === 2
        ? [
            { model: 'glassware', x: -0.55, y: 0.92, z: 0.3 },
            { model: 'glassware', x: 0.1, y: 0.92, z: -0.32, turn: Math.PI },
            { model: 'burner', x: 0.45, y: 0.92, z: 0.3 },
          ]
        : [];
    case 'workbench':
      return [
        { model: 'vice', x: -0.88, y: 0.92, z: 0.24 },
        ...(variant === 0 ? [{ model: 'drill-press', x: 0.72, y: 0.92, z: -0.08 }] : []),
        ...(variant === 2 ? [{ model: 'tool-chest', x: 0.66, y: 0.92, z: -0.1, scale: 0.8 }] : []),
      ];
    case 'pastry-case':
      return BAKED;
    case 'desk':
      return seed % 2 ? [{ model: 'succulent', x: 0.55, y: 0.76, z: 0.16, turn: seed % 6 }] : [];
    case 'info-desk':
      return [{ model: 'succulent', x: -1.4, y: 1.1, z: 0.2, turn: seed % 6 }];
    default:
      return [];
  }
}

const LIVED_IN: ReadonlySet<RoomKind> = new Set(['restroom', 'servery', 'laundry']);

/** Everything small that comes from the model pack, gathered by model. */
export function decorate(
  interior: Interior,
  floor: number,
  variantOf: (kind: FurnitureKind, x: number, z: number) => number,
): Map<string, THREE.Matrix4[]> {
  const found = new Map<string, THREE.Matrix4[]>();
  const put = (model: string, matrix: THREE.Matrix4): void => {
    const list = found.get(model) ?? [];
    list.push(matrix);
    found.set(model, list);
  };
  for (const { kind, x, y, z, turn, floor: on } of interior.furniture) {
    if (on !== floor) continue;
    const props = onTop(kind, variantOf(kind, x, z), hashString(`${z}:${x}`));
    if (props.length === 0) continue;
    const base = new THREE.Matrix4().makeRotationY((turn * Math.PI) / 2).setPosition(x, y, z);
    for (const prop of props)
      put(
        prop.model,
        new THREE.Matrix4()
          .makeRotationY(prop.turn ?? 0)
          .scale(new THREE.Vector3().setScalar(prop.scale ?? 1))
          .setPosition(prop.x, prop.y, prop.z)
          .premultiply(base),
      );
  }
  const y0 = floor * interior.floorHeight;
  for (const door of interior.doors) {
    if (door.floor !== floor) continue;
    const seed = hashString(door.id);
    const room = interior.rooms.find(({ index, floor: on }) => on === floor && index === door.room);
    if (!room) continue;
    const along = door.axis === 'x';
    // The corridor side is the one the room is not on.
    const out = -Math.sign(along ? room.center[1] - door.z : room.center[0] - door.x) || 1;
    const ry = along ? (out > 0 ? 0 : Math.PI) : (out * Math.PI) / 2;
    const at = (s: number, up: number, d: number): THREE.Matrix4 =>
      new THREE.Matrix4()
        .makeRotationY(ry)
        .setPosition(door.x + (along ? s : out * d), y0 + up, door.z + (along ? out * d : s));
    if (LIVED_IN.has(room.kind) && seed % 3 === 0) put('wet-floor', at(1.25, 0, 0.75));
    if (seed % 4 !== 1) continue;
    const s = [1, -1]
      .map((side) => side * (DOOR_WIDTH / 2 + 0.42))
      .find((offset) => bareWall(interior, door, offset, out));
    if (s === undefined) continue;
    put('extinguisher', at(s, 0.72, WALL_THICKNESS / 2 + 0.13));
    put('fire-alarm', at(s, 1.36, WALL_THICKNESS / 2 + 0.012));
  }
  return found;
}

/** True when the wall beside a door goes on, and nothing hangs or stands there. */
function bareWall(interior: Interior, door: InteriorDoor, s: number, out: number): boolean {
  const along = door.axis === 'x';
  const [x, z] = [door.x + (along ? s : 0), door.z + (along ? 0 : s)];
  const [px, pz] = [x + (along ? 0 : out * 0.2), z + (along ? out * 0.2 : 0)];
  const reach = 0.22;
  return (
    interior.walls.some(
      (wall) =>
        wall.floor === door.floor &&
        (along
          ? Math.abs(wall.z1 - door.z) < 0.05 &&
            Math.min(wall.x1, wall.x2) < x - reach &&
            Math.max(wall.x1, wall.x2) > x + reach
          : Math.abs(wall.x1 - door.x) < 0.05 &&
            Math.min(wall.z1, wall.z2) < z - reach &&
            Math.max(wall.z1, wall.z2) > z + reach),
    ) &&
    !interior.furniture.some((piece) => {
      if (piece.floor !== door.floor) return false;
      const { width, depth } = furnitureSpec(piece.kind);
      const [w, d] = piece.turn % 2 === 0 ? [width, depth] : [depth, width];
      return Math.abs(piece.x - px) < w / 2 + 0.3 && Math.abs(piece.z - pz) < d / 2 + 0.3;
    }) &&
    !interior.doors.some(
      (other) =>
        other !== door && other.floor === door.floor && Math.hypot(other.x - x, other.z - z) < 1,
    )
  );
}
