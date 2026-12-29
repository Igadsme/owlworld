import {
  AREAS,
  BUILDINGS,
  CAMPUS_BOUNDS,
  FOUNTAIN,
  PATHS,
  PROPS,
  ROADS,
  SIDE_FACING,
  doorPoint,
  isTree,
} from '../../shared/world/campus';
import { furnitureSpec } from '../../shared/world/furniture';
import { INTERIORS, type InteriorId } from '../../shared/world/interiors';
import type { Building } from '../../shared/world/types';

/** Ink and paper colours of the fold-out map, shared by the full map and the minimap. */
export const MAP = {
  ground: '#dfe6c6',
  green: '#c9d8a6',
  path: '#fbf6ea',
  road: '#c6c3b8',
  ink: '#232a45',
  soft: '#6a6f82',
  tree: '#9db67c',
  water: '#8cbfca',
};

export const CATEGORY_COLOR: Record<Building['category'], string> = {
  'student-life': '#e9a72f',
  academic: '#4f7db0',
  dining: '#d2583f',
  recreation: '#4c7a45',
  housing: '#8a5f9e',
  retail: '#c77a3a',
};
export const CATEGORY_NAME: Record<Building['category'], string> = {
  'student-life': 'Student life',
  academic: 'Academic',
  dining: 'Dining',
  recreation: 'Recreation',
  housing: 'Housing',
  retail: 'Shops',
};

const AREA_FILL: Record<(typeof AREAS)[number]['kind'], string> = {
  lawn: MAP.green,
  plaza: '#eee3c9',
  parking: '#cfccc2',
  soccer: '#b5cf8e',
  basketball: '#dba27d',
  amphitheater: '#e2d5bb',
  gathering: MAP.green,
  gate: '#eee3c9',
};

/** Draws the whole campus in world metres. The caller sets up the transform. */
export function paintCampusMap(ctx: CanvasRenderingContext2D): void {
  const { minX, maxX, minZ, maxZ } = CAMPUS_BOUNDS;
  ctx.fillStyle = MAP.ground;
  ctx.fillRect(minX - 40, minZ - 40, maxX - minX + 80, maxZ - minZ + 80);
  for (const area of AREAS) {
    ctx.fillStyle = AREA_FILL[area.kind];
    ctx.beginPath();
    ctx.roundRect(
      area.minX,
      area.minZ,
      area.maxX - area.minX,
      area.maxZ - area.minZ,
      area.kind === 'lawn' || area.kind === 'gathering' ? 6 : 2,
    );
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (const [list, color] of [
    [ROADS, MAP.road],
    [PATHS, MAP.path],
  ] as const) {
    ctx.strokeStyle = color;
    for (const path of list) {
      ctx.lineWidth = path.width;
      ctx.beginPath();
      ctx.moveTo(path.from[0], path.from[1]);
      ctx.lineTo(path.to[0], path.to[1]);
      ctx.stroke();
    }
  }
  ctx.fillStyle = MAP.tree;
  for (const prop of PROPS) {
    if (!isTree(prop.kind)) continue;
    ctx.beginPath();
    ctx.arc(prop.x, prop.z, 1.7 * prop.scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = MAP.water;
  ctx.beginPath();
  ctx.arc(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.radius, 0, Math.PI * 2);
  ctx.fill();
  for (const building of BUILDINGS) {
    const x = building.x - building.width / 2;
    const z = building.z - building.depth / 2;
    ctx.fillStyle = 'rgba(35, 42, 69, 0.18)';
    ctx.fillRect(x + 1.2, z + 1.2, building.width, building.depth);
    ctx.fillStyle = CATEGORY_COLOR[building.category];
    ctx.fillRect(x, z, building.width, building.depth);
    ctx.strokeStyle = MAP.ink;
    ctx.lineWidth = 0.7;
    ctx.strokeRect(x, z, building.width, building.depth);
    // A notch marks the front door; hollow when the building cannot be entered.
    const [dx, dz] = doorPoint(building, 0);
    const facing = SIDE_FACING[building.door];
    ctx.save();
    ctx.translate(dx, dz);
    ctx.rotate(-facing);
    ctx.fillStyle = building.interior ? MAP.path : CATEGORY_COLOR[building.category];
    ctx.beginPath();
    ctx.moveTo(-2.4, 0.6);
    ctx.lineTo(2.4, 0.6);
    ctx.lineTo(0, -2.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function paintInteriorMap(
  ctx: CanvasRenderingContext2D,
  id: InteriorId,
  openDoors: ReadonlySet<string>,
): void {
  const interior = INTERIORS[id];
  const { width, depth } = interior;
  ctx.fillStyle = MAP.path;
  ctx.fillRect(-width / 2, -depth / 2, width, depth);
  ctx.fillStyle = '#e6d9bd';
  for (const piece of interior.furniture) {
    const spec = furnitureSpec(piece.kind);
    if (!spec.solid || piece.y > 0) continue;
    const [w, d] = piece.turn % 2 ? [spec.depth, spec.width] : [spec.width, spec.depth];
    ctx.fillRect(piece.x - w / 2, piece.z - d / 2, w, d);
  }
  ctx.fillStyle = MAP.ink;
  for (const wall of interior.walls)
    ctx.fillRect(
      Math.min(wall.x1, wall.x2) - 0.1,
      Math.min(wall.z1, wall.z2) - 0.1,
      Math.abs(wall.x2 - wall.x1) + 0.2,
      Math.abs(wall.z2 - wall.z1) + 0.2,
    );
  ctx.lineWidth = 0.18;
  for (const door of interior.doors) {
    ctx.strokeStyle = openDoors.has(door.id) ? CATEGORY_COLOR.recreation : CATEGORY_COLOR.dining;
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
  ctx.strokeRect(-width / 2, -depth / 2, width, depth);
  ctx.fillStyle = CATEGORY_COLOR['student-life'];
  ctx.fillRect(-1.2, depth / 2 - 0.25, 2.4, 0.5);
}
