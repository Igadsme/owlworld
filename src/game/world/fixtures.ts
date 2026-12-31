import { hashString } from '../../../shared/core/math';
import { WALL_THICKNESS } from '../../../shared/world/interiors';
import type { Interior, Room, RoomKind } from '../../../shared/world/interiors/types';
import type { GeoBuilder } from '../render/geo';

const PROJECTED: ReadonlySet<RoomKind> = new Set([
  'classroom',
  'lecture',
  'meeting',
  'computer-lab',
]);
const CLOCKED: ReadonlySet<RoomKind> = new Set([
  'classroom',
  'lecture',
  'computer-lab',
  'science-lab',
  'reading',
  'dining',
  'workshop',
  'studio',
]);
const LAMP_STEP = 2.9;

/** The small things every public building has on its walls and ceilings. */
export function drawFixtures(
  interior: Interior,
  floor: number,
  y0: number,
  metal: GeoBuilder,
  ceiling: (room: Room) => number,
): void {
  for (const room of interior.rooms) {
    if (room.floor !== floor || room.locked) continue;
    const high = ceiling(room);
    if (high < 3.5) for (const patch of room.patches) overhead(metal, patch, y0 + high);
    const [w, d] = [room.rect.maxX - room.rect.minX, room.rect.maxZ - room.rect.minZ];
    if (PROJECTED.has(room.kind) && high < 4 && Math.min(w, d) > 4)
      projector(metal, room, y0, high);
  }
  for (const door of interior.doors) {
    if (door.floor !== floor) continue;
    const room = interior.rooms.find(({ index, floor: on }) => on === floor && index === door.room);
    if (!room || door.locked) continue;
    const along = door.axis === 'x';
    // The room lies on the side its middle is on.
    const into = Math.sign(along ? room.center[1] - door.z : room.center[0] - door.x) || 1;
    const turn = along ? (into > 0 ? 0 : Math.PI) : (into * Math.PI) / 2;
    metal.at(
      door.x + (along ? 0 : (into * WALL_THICKNESS) / 2),
      y0,
      door.z + (along ? (into * WALL_THICKNESS) / 2 : 0),
      turn,
      () => {
        metal
          .box(0.12, 0.12, 0.012, '#f3f2ee', { x: 0.86, y: 1.1, z: 0.008 })
          .box(0.035, 0.06, 0.012, '#dcdad4', { x: 0.84, y: 1.13, z: 0.014 })
          .box(0.035, 0.06, 0.012, '#dcdad4', { x: 0.885, y: 1.13, z: 0.014 });
        if (CLOCKED.has(room.kind)) clock(metal, hashString(door.id) % 2 ? 1.15 : -1.15);
      },
    );
  }
}

function overhead(metal: GeoBuilder, { minX, maxX, minZ, maxZ }: Room['rect'], top: number): void {
  const [w, d] = [maxX - minX, maxZ - minZ];
  if (w < 1.9 || d < 1.9) return;
  const columns = Math.max(1, Math.round(w / LAMP_STEP));
  const rows = Math.max(1, Math.round(d / LAMP_STEP));
  const at = (c: number, r: number): [number, number] => [
    minX + (c / columns) * w,
    minZ + (r / rows) * d,
  ];
  // Vents and sprinklers sit between the lamps.
  for (let c = 0; c < columns; c += 1)
    for (let r = 0; r + 1 < rows || r === 0; r += 1) {
      const [x, z] = rows > 1 ? at(c + 0.5, r + 1) : at(c + 0.5, 0.1);
      if ((c + r) % 3 === 0 && rows > 1) {
        metal.box(0.58, 0.012, 0.58, '#e9e9e6', { x, y: top - 0.013, z });
        for (const inset of [0.44, 0.3, 0.16])
          metal.box(inset, 0.012, inset, inset === 0.3 ? '#f4f4f1' : '#a7aaaa', {
            x,
            y: top - 0.013 - (0.6 - inset) * 0.03,
            z,
          });
      } else
        metal
          .cylinder(0.035, 0.035, 0.008, '#e8e8e4', { x, y: top - 0.01, z }, 10)
          .cylinder(0.009, 0.014, 0.05, '#b9bdbe', { x, y: top - 0.055, z }, 6);
      if (rows === 1) break;
    }
}

function projector(metal: GeoBuilder, room: Room, y0: number, high: number): void {
  const [x, z] = [
    (room.rect.minX + room.rect.maxX) / 2 + 0.75,
    (room.rect.minZ + room.rect.maxZ) / 2 + 0.75,
  ];
  metal.at(x, y0, z, (room.front * Math.PI) / 2, () => {
    metal
      .cylinder(0.02, 0.02, 0.32, '#c9cccc', { y: high - 0.33 }, 8)
      .soft(0.4, 0.13, 0.32, '#eceeed', { y: high - 0.46 }, 0.03)
      .cylinder(
        0.045,
        0.05,
        0.05,
        '#22262a',
        { x: 0.09, y: high - 0.4, z: -0.18, rx: Math.PI / 2 },
        14,
      );
  });
}

function clock(metal: GeoBuilder, x: number): void {
  const flat = { x, y: 2.42, rx: Math.PI / 2 };
  metal
    .cylinder(0.17, 0.17, 0.03, '#24282b', { ...flat, z: 0.006 }, 28)
    .cylinder(0.152, 0.152, 0.006, '#f7f6f1', { ...flat, z: 0.034 }, 28)
    .box(0.012, 0.09, 0.004, '#1b1d20', { x: x + 0.02, y: 2.42, z: 0.042, rz: -0.7 })
    .box(0.009, 0.125, 0.004, '#1b1d20', { x: x - 0.03, y: 2.415, z: 0.045, rz: 0.55 });
}
