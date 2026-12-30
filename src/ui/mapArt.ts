import { getCampus, getPlaces, isTree } from '../../shared/world/campus';
import { furnitureSpec } from '../../shared/world/furniture';
import { getInterior } from '../../shared/world/interiors';
import type { Area, Building, CampusId, Point, Way, ZoneId } from '../../shared/world/types';

/** Ink and paper colours of the map, shared by the full map and the minimap. */
export const MAP = {
  ground: '#e6ead9',
  green: '#cfdcb4',
  wood: '#bfd0a5',
  path: '#fffdf6',
  road: '#ffffff',
  roadEdge: '#c5c3bb',
  parking: '#dcdad2',
  ink: '#232a45',
  soft: '#6a6f82',
  tree: '#a9c08c',
  water: '#9cc6d3',
  neighbour: '#d8d5cb',
};

export const CATEGORY_COLOR: Record<Building['category'], string> = {
  'student-life': '#d99a2b',
  academic: '#5b7fae',
  dining: '#c4634a',
  recreation: '#5c8a55',
  housing: '#8a6a9c',
  services: '#8c8579',
  parking: '#a5a8ab',
};
export const CATEGORY_NAME: Record<Building['category'], string> = {
  'student-life': 'Student life',
  academic: 'Academic',
  dining: 'Dining',
  recreation: 'Recreation',
  housing: 'Housing',
  services: 'Services',
  parking: 'Parking decks',
};

const AREA_FILL: Record<Area['kind'], string> = {
  lawn: MAP.green,
  plaza: '#f1ead9',
  wood: MAP.wood,
  pitch: '#b9d39a',
  water: MAP.water,
  parking: MAP.parking,
};

const outline = (points: readonly Point[], closed: boolean): Path2D => {
  const path = new Path2D();
  points.forEach(([x, z], i) => (i === 0 ? path.moveTo(x, z) : path.lineTo(x, z)));
  if (closed) path.closePath();
  return path;
};

interface Sheet {
  areas: { fill: string; path: Path2D }[];
  roads: { width: number; path: Path2D }[];
  paths: { width: number; path: Path2D }[];
  buildings: { building: Building; path: Path2D }[];
  trees: Path2D;
  stalls: Path2D;
}

const sheets = new Map<CampusId, Sheet>();

function sheetOf(id: CampusId): Sheet {
  let sheet = sheets.get(id);
  if (sheet) return sheet;
  const campus = getCampus(id);
  const ways = (list: readonly Way[]): Sheet['roads'] => {
    const byWidth = new Map<number, Path2D>();
    for (const way of list) {
      const width = Math.round(way.width * 2) / 2;
      const path = byWidth.get(width) ?? new Path2D();
      path.addPath(outline(way.points, false));
      byWidth.set(width, path);
    }
    return [...byWidth].map(([width, path]) => ({ width, path })).sort((a, b) => a.width - b.width);
  };
  const trees = new Path2D();
  for (const prop of campus.props) {
    if (!isTree(prop.kind)) continue;
    const radius = 2.1 * prop.scale;
    trees.moveTo(prop.x + radius, prop.z);
    trees.arc(prop.x, prop.z, radius, 0, Math.PI * 2);
  }
  const stalls = new Path2D();
  for (const { x, z, turn } of campus.stalls) {
    const [dx, dz] = [Math.sin(turn) * 2.4, Math.cos(turn) * 2.4];
    stalls.moveTo(x - dx, z - dz);
    stalls.lineTo(x + dx, z + dz);
  }
  sheet = {
    areas: [...campus.areas, ...campus.lots].map((area) => ({
      fill: AREA_FILL[area.kind],
      path: outline(area.ring, true),
    })),
    roads: ways(campus.roads),
    paths: ways(campus.paths),
    buildings: campus.buildings.map((building) => ({
      building,
      path: outline(building.ring, true),
    })),
    trees,
    stalls,
  };
  sheets.set(id, sheet);
  return sheet;
}

/**
 * Draws a campus in its own metres. The caller sets up the transform and says how many pixels a
 * metre covers, so that lines stay visible when zoomed out.
 */
export function paintCampusMap(ctx: CanvasRenderingContext2D, id: CampusId, scale: number): void {
  const { terrain } = getCampus(id);
  const sheet = sheetOf(id);
  const least = (metres: number, pixels: number): number => Math.max(metres, pixels / scale);
  ctx.fillStyle = MAP.ground;
  ctx.fillRect(
    terrain.minX - 2000,
    terrain.minZ - 2000,
    terrain.columns * terrain.cell + 4000,
    terrain.rows * terrain.cell + 4000,
  );
  for (const { fill, path } of sheet.areas) {
    ctx.fillStyle = fill;
    ctx.fill(path);
  }
  if (scale > 0.8) {
    ctx.fillStyle = MAP.tree;
    ctx.fill(sheet.trees);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.roadEdge;
  for (const { width, path } of sheet.roads) {
    ctx.lineWidth = least(width, 2.6) + 1.6 / scale;
    ctx.stroke(path);
  }
  ctx.strokeStyle = MAP.road;
  for (const { width, path } of sheet.roads) {
    ctx.lineWidth = least(width, 2.6);
    ctx.stroke(path);
  }
  if (scale > 1.6) {
    ctx.strokeStyle = '#f5f4ef';
    ctx.lineWidth = 0.25;
    ctx.stroke(sheet.stalls);
  }
  ctx.strokeStyle = scale > 0.7 ? MAP.path : '#f7f4ea';
  for (const { width, path } of sheet.paths) {
    ctx.lineWidth = least(width, 1.1);
    ctx.stroke(path);
  }
  for (const { building, path } of sheet.buildings) {
    ctx.fillStyle = building.context ? MAP.neighbour : CATEGORY_COLOR[building.category];
    ctx.fill(path);
    if (building.context) continue;
    ctx.strokeStyle = 'rgba(35, 42, 69, 0.75)';
    ctx.lineWidth = 0.9 / scale;
    ctx.stroke(path);
  }
  if (scale < 1.2) return;
  // A pale wedge marks the front door of buildings that can be entered.
  ctx.fillStyle = MAP.path;
  for (const { building } of sheet.buildings) {
    if (!building.interior) continue;
    const { x, z, nx, nz } = building.door;
    ctx.beginPath();
    ctx.moveTo(x - nz * 2, z + nx * 2);
    ctx.lineTo(x + nz * 2, z - nx * 2);
    ctx.lineTo(x - nx * 2.6, z - nz * 2.6);
    ctx.closePath();
    ctx.fill();
  }
}

/** Named streets with a place and a direction to letter them along. */
export function streetNames(
  id: CampusId,
): { name: string; x: number; z: number; angle: number; length: number }[] {
  const longest = new Map<string, ReturnType<typeof streetNames>[number]>();
  for (const way of getCampus(id).roads) {
    if (!way.name) continue;
    const name = way.name
      .replace(/ (Northwest|Northeast|Southeast|Southwest)$/, '')
      .replace(/Boulevard/, 'Blvd')
      .replace(/Parkway/, 'Pkwy')
      .replace(/ Road$/, ' Rd')
      .replace(/ Drive$/, ' Dr')
      .replace(/ Avenue$/, ' Ave')
      .replace(/ Street$/, ' St');
    for (let i = 0; i < way.points.length - 1; i += 1) {
      const [ax, az] = way.points[i];
      const [bx, bz] = way.points[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length <= (longest.get(name)?.length ?? 18)) continue;
      longest.set(name, {
        name,
        x: (ax + bx) / 2,
        z: (az + bz) / 2,
        angle: Math.atan2(bz - az, bx - ax),
        length,
      });
    }
  }
  return [...longest.values()];
}

export const placeOf = (id: CampusId, building: Building): string | undefined =>
  getPlaces(id).find((place) => place.building === building)?.id;

/** Floor plan of one storey, in the frame of the building. */
export function paintInteriorMap(
  ctx: CanvasRenderingContext2D,
  zone: ZoneId,
  floor: number,
  openDoors: ReadonlySet<string>,
): void {
  const interior = getInterior(zone);
  ctx.fillStyle = MAP.path;
  ctx.fill(outline(interior.ring, true));
  for (const room of interior.rooms) {
    if (room.floor !== floor) continue;
    ctx.fillStyle = room.locked
      ? '#ddd9cf'
      : room.kind === 'corridor' || room.kind === 'lobby'
        ? '#f8f3e4'
        : '#efe7d2';
    for (const { minX, maxX, minZ, maxZ } of room.patches)
      ctx.fillRect(minX, minZ, maxX - minX, maxZ - minZ);
  }
  ctx.fillStyle = '#d9cba9';
  for (const piece of interior.furniture) {
    const spec = furnitureSpec(piece.kind);
    if (!spec.solid || piece.floor !== floor) continue;
    const [w, d] = piece.turn % 2 ? [spec.depth, spec.width] : [spec.width, spec.depth];
    ctx.fillRect(piece.x - w / 2, piece.z - d / 2, w, d);
  }
  const { core } = interior;
  if (core) {
    const { stairs, axis, lift } = core;
    ctx.fillStyle = '#b9c7d6';
    ctx.fillRect(stairs.minX, stairs.minZ, stairs.maxX - stairs.minX, stairs.maxZ - stairs.minZ);
    ctx.strokeStyle = MAP.ink;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    for (let i = 0; i <= 16; i += 1) {
      const t = i / 16;
      if (axis === 'x') {
        const x = stairs.minX + (stairs.maxX - stairs.minX) * t;
        ctx.moveTo(x, stairs.minZ);
        ctx.lineTo(x, stairs.maxZ);
      } else {
        const z = stairs.minZ + (stairs.maxZ - stairs.minZ) * t;
        ctx.moveTo(stairs.minX, z);
        ctx.lineTo(stairs.maxX, z);
      }
    }
    ctx.stroke();
    if (lift) {
      ctx.fillStyle = '#7f93a9';
      ctx.fillRect(lift.minX, lift.minZ, lift.maxX - lift.minX, lift.maxZ - lift.minZ);
    }
  }
  ctx.fillStyle = MAP.ink;
  for (const wall of interior.walls)
    if (wall.floor === floor)
      ctx.fillRect(
        Math.min(wall.x1, wall.x2) - 0.1,
        Math.min(wall.z1, wall.z2) - 0.1,
        Math.abs(wall.x2 - wall.x1) + 0.2,
        Math.abs(wall.z2 - wall.z1) + 0.2,
      );
  ctx.lineWidth = 0.18;
  for (const door of interior.doors) {
    if (door.floor !== floor) continue;
    ctx.strokeStyle = door.locked
      ? MAP.soft
      : openDoors.has(door.id)
        ? CATEGORY_COLOR.recreation
        : CATEGORY_COLOR.dining;
    ctx.beginPath();
    if (door.axis === 'x') {
      ctx.moveTo(door.x - 0.7, door.z);
      ctx.lineTo(door.x + 0.7, door.z);
    } else {
      ctx.moveTo(door.x, door.z - 0.7);
      ctx.lineTo(door.x, door.z + 0.7);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = MAP.ink;
  ctx.lineWidth = 0.35;
  ctx.stroke(outline(interior.ring, true));
  if (floor > 0) return;
  ctx.fillStyle = CATEGORY_COLOR['student-life'];
  ctx.fillRect(-1.2, -0.25, 2.4, 0.5);
}
