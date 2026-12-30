import type { BoxCollider, CircleCollider, SolidRing } from '../core/collision';
import { createRng, distance2d, hashString } from '../core/math';
import type { Bounds } from '../core/movement';
import { ANCHORS, type CampusAnchors } from './anchors';
import kennesaw from './data/kennesaw.json' with { type: 'json' };
import marietta from './data/marietta.json' with { type: 'json' };
import type { Geographic } from './geo';
import { getPosts } from '../traffic/fleet';
import type { BuildingProgram, BuildingStyle, CampusData } from './manifest';
import {
  insideRing,
  pairs,
  ringBounds,
  ringCenter,
  ringDistance,
  segmentDistance,
} from './polygon';
import { decodeHeights, sampleHeights, type HeightGrid } from './terrain';
import type {
  Area,
  Building,
  BuildingCategory,
  CampusId,
  Interactable,
  Landmark,
  Point,
  Prop,
  PropKind,
  Way,
  Zone,
  ZoneId,
} from './types';

/**
 * Both campuses, read from the files that `npm run geo` builds from map data. One unit is one metre,
 * x points east, z points south, and height 0 is the lowest ground on that campus.
 */
export const CAMPUS_IDS: readonly CampusId[] = ['kennesaw', 'marietta'];
export const isCampusId = (value: unknown): value is CampusId =>
  value === 'kennesaw' || value === 'marietta';
export const campusOf = (zone: ZoneId): CampusId => zone.split('/')[0] as CampusId;
export const isOutdoors = (zone: ZoneId): zone is CampusId => !zone.includes('/');

export interface Campus {
  id: CampusId;
  name: string;
  origin: Geographic;
  bounds: Bounds;
  elevation: number;
  terrain: HeightGrid;
  boundary: Point[];
  buildings: Building[];
  roads: Way[];
  paths: Way[];
  areas: Area[];
  lots: Area[];
  stalls: { x: number; z: number; turn: number }[];
  walls: Point[][];
  landmarks: Landmark[];
  props: Prop[];
  anchors: CampusAnchors;
  height: (x: number, z: number) => number;
}

const DATA = { kennesaw, marietta } as unknown as Record<CampusId, CampusData>;

const CATEGORY: Record<BuildingProgram, BuildingCategory> = {
  library: 'academic',
  'student-center': 'student-life',
  dining: 'dining',
  academic: 'academic',
  computing: 'academic',
  science: 'academic',
  engineering: 'academic',
  studio: 'academic',
  performance: 'student-life',
  gallery: 'student-life',
  recreation: 'recreation',
  gym: 'recreation',
  arena: 'recreation',
  residence: 'housing',
  office: 'services',
  none: 'services',
};

const LANDMARK_NAMES: Record<string, string> = {
  'kennesaw:fountain:0': 'University Village Fountain',
  'kennesaw:fountain:1': 'Gateway Fountain',
  'marietta:fountain:0': 'Courtyard Fountain',
};

function load(id: CampusId): Campus {
  const data = DATA[id];
  const { terrain: raw } = data;
  const terrain: HeightGrid = {
    cell: raw.cell,
    minX: raw.minX,
    minZ: raw.minZ,
    columns: raw.columns,
    rows: raw.rows,
    heights: decodeHeights(raw.data, raw.columns, raw.rows),
  };
  const height = (x: number, z: number): number => sampleHeights(terrain, x, z);
  const buildings = data.buildings.map((entry): Building => {
    const ring = pairs(entry.ring);
    const program = entry.program as BuildingProgram;
    const style = entry.style as BuildingStyle;
    const [x, z, nx, nz] = entry.door;
    // Buildings past the edge of the playable ground have no door.
    const open = x !== 0 || z !== 0;
    return {
      id: entry.id,
      campus: id,
      ...(entry.name ? { name: entry.name } : {}),
      ...(entry.number ? { number: entry.number } : {}),
      ...(entry.code ? { code: entry.code } : {}),
      ...(entry.closed ? { closed: entry.closed } : {}),
      context: entry.context ?? false,
      adjusted: entry.adjusted ?? false,
      category: style === 'deck' ? 'parking' : CATEGORY[program],
      style,
      program,
      ring,
      bounds: ringBounds(ring),
      center: ringCenter(ring),
      floors: entry.floors,
      height: entry.height,
      base: entry.base,
      door: { x, z, nx, nz },
      ...(entry.sign ? { sign: [entry.sign[0], entry.sign[1]] as Point } : {}),
      ...(program === 'none' || !open ? {} : { interior: `${id}/${entry.id}` as const }),
    };
  });
  const area = (entry: {
    kind: string;
    id?: string;
    name?: string;
    sport?: string;
    ring: number[];
  }): Area => {
    const ring = pairs(entry.ring);
    return {
      ...(entry.id ? { id: entry.id } : {}),
      ...(entry.name ? { name: entry.name } : {}),
      kind: entry.kind as Area['kind'],
      ...(entry.sport ? { sport: entry.sport as Area['sport'] } : {}),
      ring,
      bounds: ringBounds(ring),
      center: ringCenter(ring),
    };
  };
  const anchors = ANCHORS[id];
  const rng = createRng(hashString(`props:${id}`));
  const props = Object.entries(data.props).flatMap(([kind, rows]) =>
    rows
      .filter(
        ([x, z]) => !anchors.clear.some((spot) => distance2d(x, z, spot.x, spot.z) < spot.radius),
      )
      .map(([x, z, rotation, scale]): Prop => ({
        kind: kind as PropKind,
        x,
        y: height(x, z),
        z,
        rotation,
        scale,
        tint: rng(),
      })),
  );
  for (const { kind, x, z, rotation } of anchors.props)
    props.push({ kind, x, y: height(x, z), z, rotation, scale: 1, tint: rng() });
  const counts: Record<string, number> = {};
  return {
    id,
    name: data.name,
    origin: data.origin,
    bounds: data.bounds,
    elevation: data.elevation,
    terrain,
    boundary: pairs(data.boundary),
    buildings,
    roads: data.roads.map((road) => ({ ...road, points: pairs(road.points), road: true })),
    paths: data.paths.map((path) => ({ ...path, points: pairs(path.points), road: false })),
    areas: data.areas.map(area),
    lots: data.lots.map((lot) => area({ kind: 'parking', ...lot })),
    stalls: Array.from({ length: data.stalls.length / 3 }, (_, i) => ({
      x: data.stalls[i * 3],
      z: data.stalls[i * 3 + 1],
      turn: data.stalls[i * 3 + 2],
    })),
    walls: data.walls.map(pairs),
    landmarks: data.landmarks.map((mark) => {
      const index = (counts[mark.kind] ??= 0);
      counts[mark.kind] += 1;
      return {
        id: `${mark.kind}-${index}`,
        kind: mark.kind as Landmark['kind'],
        name: mark.name ?? LANDMARK_NAMES[`${id}:${mark.kind}:${index}`] ?? 'Campus sculpture',
        x: mark.x,
        z: mark.z,
        radius: mark.radius,
      };
    }),
    props,
    anchors,
    height,
  };
}

const campuses = new Map<CampusId, Campus>();

/** Campus data never changes, so it is unpacked on first use and shared. */
export function getCampus(id: CampusId): Campus {
  let campus = campuses.get(id);
  if (!campus) {
    campus = load(id);
    campuses.set(id, campus);
  }
  return campus;
}

export function buildingOf(zone: ZoneId): Building | undefined {
  if (isOutdoors(zone)) return undefined;
  return getCampus(campusOf(zone)).buildings.find((building) => building.interior === zone);
}

/** Yaw of someone walking out of a door. */
export const doorFacing = ({ door }: Building): number => Math.atan2(-door.nx, -door.nz);

/** Point in front of the main door, `offset` metres out. */
export const doorPoint = ({ door }: Building, offset = 0): Point => [
  door.x + door.nx * offset,
  door.z + door.nz * offset,
];

// Finding what is underfoot ----------------------------------------------------------------------

const CELL = 16;
interface WayIndex {
  cells: Map<number, { way: Way; index: number }[]>;
}
const indexes = new Map<string, WayIndex>();
/** Paved circle where the shuttle stops, in metres. */
export const SHUTTLE_STOP_RADIUS = 2.6;

const cellKey = (x: number, z: number): number =>
  (Math.floor(x / CELL) + 256) * 512 + Math.floor(z / CELL) + 256;

function wayIndex(id: CampusId, kind: 'roads' | 'paths'): WayIndex {
  const key = `${id}:${kind}`;
  let index = indexes.get(key);
  if (index) return index;
  index = { cells: new Map() };
  for (const way of getCampus(id)[kind])
    for (let i = 1; i < way.points.length; i += 1) {
      const [a, b] = [way.points[i - 1], way.points[i]];
      const pad = way.width / 2 + 3;
      for (let x = Math.min(a[0], b[0]) - pad; x < Math.max(a[0], b[0]) + pad + CELL; x += CELL)
        for (let z = Math.min(a[1], b[1]) - pad; z < Math.max(a[1], b[1]) + pad + CELL; z += CELL) {
          const cell = cellKey(x, z);
          const list = index.cells.get(cell);
          if (list) list.push({ way, index: i });
          else index.cells.set(cell, [{ way, index: i }]);
        }
    }
  indexes.set(key, index);
  return index;
}

/** The nearest way whose edge is within `margin` metres, up to three metres. */
export function wayAt(
  id: CampusId,
  kind: 'roads' | 'paths',
  x: number,
  z: number,
  margin = 0,
): Way | null {
  let best: Way | null = null;
  let nearest = margin;
  for (const { way, index } of wayIndex(id, kind).cells.get(cellKey(x, z)) ?? []) {
    const a = way.points[index - 1];
    const b = way.points[index];
    const edge = segmentDistance(x, z, a[0], a[1], b[0], b[1]) - way.width / 2;
    if (edge > nearest) continue;
    nearest = edge;
    best = way;
  }
  return best;
}

/** True on anything paved for walking: paths, squares, the arrival plaza, and the shuttle stop. */
export function onPath(id: CampusId, x: number, z: number, margin = 0): boolean {
  if (wayAt(id, 'paths', x, z, margin)) return true;
  const { anchors, areas } = getCampus(id);
  const { plaza, shuttle } = anchors;
  return (
    Math.hypot(x - plaza.x, z - plaza.z) < plaza.radius ||
    Math.hypot(x - shuttle.x, z - shuttle.z) < SHUTTLE_STOP_RADIUS ||
    areas.some(
      (area) =>
        area.kind === 'plaza' && within(area.bounds, x, z, 0) && insideRing(area.ring, x, z),
    )
  );
}
export const onRoad = (id: CampusId, x: number, z: number, margin = 0): boolean =>
  wayAt(id, 'roads', x, z, margin) !== null ||
  getCampus(id).lots.some((lot) => within(lot.bounds, x, z, 0) && insideRing(lot.ring, x, z));

const within = (bounds: Bounds, x: number, z: number, margin: number): boolean =>
  x > bounds.minX - margin &&
  x < bounds.maxX + margin &&
  z > bounds.minZ - margin &&
  z < bounds.maxZ + margin;

export interface Place {
  id: string;
  campus: CampusId;
  name: string;
  category: BuildingCategory | 'outdoors';
  x: number;
  z: number;
  /** Where to walk to. */
  goal: Point;
  building?: Building;
}

const places = new Map<CampusId, Place[]>();

/** Everything with a name that a player can walk up to. */
export function getPlaces(id: CampusId): Place[] {
  let list = places.get(id);
  if (list) return list;
  const campus = getCampus(id);
  list = [
    ...campus.buildings
      .filter((building) => building.name && !building.context)
      .map((building) => ({
        id: `${id}:${building.id}`,
        campus: id,
        name: building.name ?? '',
        category: building.category,
        x: building.center[0],
        z: building.center[1],
        goal: doorPoint(building, 1.8),
        building,
      })),
    ...campus.areas
      .filter((area) => area.name && within(campus.bounds, ...area.center, -4))
      .map((area) => ({
        id: `${id}:${area.id}`,
        campus: id,
        name: area.name ?? '',
        category: 'outdoors' as const,
        x: area.center[0],
        z: area.center[1],
        goal: area.center,
      })),
    ...campus.landmarks
      .filter((mark) => mark.name !== 'Campus sculpture')
      .map((mark) => ({
        id: `${id}:${mark.id}`,
        campus: id,
        name: mark.name,
        category: 'outdoors' as const,
        x: mark.x,
        z: mark.z,
        goal: [mark.x, mark.z + mark.radius + 1.6] as Point,
      })),
  ];
  places.set(id, list);
  return list;
}

/** Named place at a position, used for discovery, the HUD, and pins. */
export function placeAt(id: CampusId, x: number, z: number): { id: string; name: string } | null {
  const campus = getCampus(id);
  for (const mark of campus.landmarks)
    if (mark.name !== 'Campus sculpture' && distance2d(x, z, mark.x, mark.z) < mark.radius + 5)
      return { id: `${id}:${mark.id}`, name: mark.name };
  let best: Building | null = null;
  let nearest = 9;
  for (const building of campus.buildings) {
    if (!building.name || building.context || !within(building.bounds, x, z, 9)) continue;
    const distance = insideRing(building.ring, x, z) ? 0 : ringDistance(building.ring, x, z);
    if (distance >= nearest) continue;
    nearest = distance;
    best = building;
  }
  if (best) return { id: `${id}:${best.id}`, name: best.name ?? '' };
  for (const area of campus.areas)
    if (area.name && within(area.bounds, x, z, 0) && insideRing(area.ring, x, z))
      return { id: `${id}:${area.id}`, name: area.name };
  return null;
}

// Turning a campus into something to walk on -----------------------------------------------------

export const isTree = (kind: PropKind): boolean => kind.startsWith('tree-');

const ROUND: Partial<Record<PropKind, [radius: number, height: number]>> = {
  lamp: [0.14, 4.5],
  trash: [0.34, 1],
  planter: [0.6, 0.8],
};
/** Width across, depth front to back, height. */
const SQUARE: Partial<Record<PropKind, [number, number, number]>> = {
  bench: [1.8, 0.55, 0.5],
  'bike-rack': [2.6, 0.7, 0.9],
  sign: [1.7, 0.22, 1.7],
  car: [1.9, 4.5, 1.45],
  'food-cart': [2.6, 1.4, 2.4],
  board: [2.2, 0.4, 2.2],
};

export function propColliders(props: readonly Prop[]): {
  circles: CircleCollider[];
  rings: SolidRing[];
} {
  const circles: CircleCollider[] = [];
  const rings: SolidRing[] = [];
  const block = (prop: Prop, x: number, z: number, w: number, d: number, h: number): void => {
    const cos = Math.cos(prop.rotation);
    const sin = Math.sin(prop.rotation);
    const ring = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ].map(([a, b]): Point => [
      prop.x + (x + a) * cos + (z + b) * sin,
      prop.z - (x + a) * sin + (z + b) * cos,
    ]);
    rings.push({ ring, bounds: ringBounds(ring), minY: prop.y - 1, maxY: prop.y + h });
  };
  for (const prop of props) {
    const { kind, x, y, z, scale } = prop;
    const round = isTree(kind) ? ([0.3 * scale, 5] as const) : ROUND[kind];
    const square = SQUARE[kind];
    if (round) circles.push({ x, z, radius: round[0], maxY: y + round[1] });
    else if (square) block(prop, 0, 0, square[0], square[1], square[2]);
    else if (kind === 'bus-shelter') {
      block(prop, 0, -0.9, 4.4, 0.15, 2.6);
      block(prop, 0, -0.5, 3, 0.5, 0.5);
    } else if (kind === 'goal') {
      for (const side of [-1, 1])
        circles.push({
          x: x + Math.cos(prop.rotation) * side * 3.66,
          z: z - Math.sin(prop.rotation) * side * 3.66,
          radius: 0.1,
          maxY: y + 2.5,
        });
      block(prop, 0, -2, 7.4, 0.2, 2.2);
    }
  }
  return { circles, rings };
}

function seat(
  id: string,
  x: number,
  y: number,
  z: number,
  facing: number,
  label: string,
  tag = 'bench',
): Interactable {
  return {
    id,
    kind: 'seat',
    x,
    y,
    z,
    radius: 1.8,
    label,
    prompt: 'Sit',
    facing,
    seatHeight: 0.46,
    tag,
  };
}

/** One seat every 1.6 metres along the stone terraces that face the stage. */
export function terraceSeats(
  campus: Campus,
): { x: number; y: number; z: number; facing: number }[] {
  const { terrace } = campus.anchors;
  if (!terrace) return [];
  const { area, stage } = terrace;
  const seats: { x: number; y: number; z: number; facing: number }[] = [];
  for (const wall of campus.walls) {
    let carry = 0.8;
    for (let i = 1; i < wall.length; i += 1) {
      const [ax, az] = wall[i - 1];
      const [bx, bz] = wall[i];
      const length = distance2d(ax, az, bx, bz);
      for (; carry < length; carry += 1.6) {
        const x = ax + ((bx - ax) * carry) / length;
        const z = az + ((bz - az) * carry) / length;
        if (!within(area, x, z, 0)) continue;
        const facing = Math.atan2(-(stage[0] - x), -(stage[1] - z));
        seats.push({ x, y: campus.height(x, z), z, facing });
      }
      carry -= length;
    }
  }
  return seats;
}

function campusInteractables(campus: Campus): Interactable[] {
  const { id, height, anchors } = campus;
  const list: Interactable[] = [];
  const at = (x: number, z: number): { x: number; y: number; z: number } => ({
    x,
    y: height(x, z),
    z,
  });
  for (const building of campus.buildings) {
    if (!building.name || building.context) continue;
    const [x, z] = doorPoint(building, 0.5);
    if (building.interior)
      list.push({
        id: `enter:${building.id}`,
        kind: 'enter',
        x,
        y: building.base,
        z,
        radius: 2.8,
        label: building.name,
        prompt: 'Enter',
        zone: building.interior,
      });
    if (building.sign)
      list.push({
        id: `sign:${building.id}`,
        kind: 'sign',
        ...at(...building.sign),
        radius: 2.2,
        label: building.name,
        prompt: 'Read',
        text: describe(building),
      });
  }
  const counts: Partial<Record<PropKind, number>> = {};
  for (const prop of campus.props) {
    const index = (counts[prop.kind] ??= 0);
    const right: Point = [Math.cos(prop.rotation), -Math.sin(prop.rotation)];
    const front: Point = [Math.sin(prop.rotation), Math.cos(prop.rotation)];
    const facing = prop.rotation + Math.PI;
    const spot = (across: number, out: number): Point => [
      prop.x + right[0] * across + front[0] * out,
      prop.z + right[1] * across + front[1] * out,
    ];
    if (prop.kind === 'bench')
      for (const side of [-0.45, 0.45]) {
        const [x, z] = spot(side, 0.05);
        list.push(seat(`bench:${index}:${side < 0 ? 'a' : 'b'}`, x, prop.y, z, facing, 'Bench'));
      }
    else if (prop.kind === 'bus-shelter')
      for (const side of [-0.8, 0.8]) {
        const [x, z] = spot(side, -0.45);
        list.push(
          seat(
            `shelter:${index}:${side < 0 ? 'a' : 'b'}`,
            x,
            prop.y,
            z,
            facing,
            'Bus stop bench',
            'shelter',
          ),
        );
      }
    else if (prop.kind === 'board')
      list.push({
        id: `board:${index}`,
        kind: 'board',
        x: prop.x,
        y: prop.y,
        z: prop.z,
        radius: 2.4,
        label: 'Event board',
        prompt: 'Read',
        tag: 'board',
      });
    else if (prop.kind === 'food-cart')
      list.push({
        id: `cart:${index}`,
        kind: 'food',
        x: prop.x,
        y: prop.y,
        z: prop.z,
        radius: 2.8,
        label: index === 0 ? 'Coffee cart' : 'Pretzel cart',
        prompt: 'Grab one',
        item: index === 0 ? 'coffee' : 'pretzel',
        tag: 'cart',
      });
    counts[prop.kind] = index + 1;
  }
  for (const mark of campus.landmarks)
    list.push(
      mark.kind === 'fountain'
        ? {
            id: mark.id,
            kind: 'inspect',
            ...at(mark.x, mark.z),
            radius: mark.radius + 2,
            label: mark.name,
            prompt: 'Toss a coin',
            text: 'The coin lands with a plink. Somewhere, a parking spot opens up.',
            tag: 'fountain',
          }
        : {
            id: mark.id,
            kind: 'inspect',
            ...at(mark.x, mark.z),
            radius: mark.radius + 1.8,
            label: mark.name,
            prompt: 'Look closer',
            text: `${mark.name}. This stands where the campus map shows a public artwork. The shape is our own.`,
            tag: 'artwork',
          },
    );
  terraceSeats(campus).forEach(({ x, y, z, facing }, index) =>
    list.push(
      seat(`terrace:${index}`, x, y, z, facing, anchors.terrace?.label ?? 'Seat', 'amphitheater'),
    ),
  );
  const { shuttle } = anchors;
  list.push({
    id: 'shuttle',
    kind: 'shuttle',
    ...at(shuttle.x, shuttle.z),
    radius: 4,
    label: `Shuttle to ${id === 'kennesaw' ? 'Marietta' : 'Kennesaw'} Campus`,
    prompt: 'Board',
    zone: id === 'kennesaw' ? 'marietta' : 'kennesaw',
  });
  return list;
}

const PROGRAM_TEXT: Record<BuildingProgram, string> = {
  library: 'Library. Stacks, study rooms, and quiet floors above.',
  'student-center': 'Student centre. Food, lounges, the bookstore, and places to meet.',
  dining: 'Dining hall. Come in hungry.',
  academic: 'Classrooms and faculty offices.',
  computing: 'Computer labs, classrooms, and study space.',
  science: 'Teaching and research laboratories.',
  engineering: 'Engineering labs, workshops, and classrooms.',
  studio: 'Studios and critique space.',
  performance: 'Performance hall and rehearsal rooms.',
  gallery: 'Gallery. Please do not touch the art.',
  recreation: 'Recreation centre. Courts, weights, and studios.',
  gym: 'Gym and athletic training.',
  arena: 'Arena. Games, ceremonies, and concerts.',
  residence: 'Student housing. Shared rooms on the ground floor are open to visitors.',
  office: 'Offices and reception.',
  none: '',
};
const CLOSED_TEXT: Record<string, string> = {
  parking: 'Parking deck.',
  sensitive: 'This building is not open to visitors in OwlWorld.',
  operations: 'Operations building. Not open to visitors.',
  private: 'A separate organisation runs this building, so it stays closed here.',
};

function describe(building: Building): string {
  const number = building.number ? ` Building ${building.number}.` : '';
  const text =
    PROGRAM_TEXT[building.program] || CLOSED_TEXT[building.closed ?? ''] || 'Closed today.';
  return `${text}${number}`;
}

/** Columns that stand clear of a building's outline. The gate of the student centre has two. */
export const GATE_COLUMNS: Record<CampusId, readonly Point[]> = {
  kennesaw: [
    [-5.2, -42.2],
    [-5.2, -29.7],
  ],
  marietta: [],
};

export function buildCampusZone(id: CampusId): Zone {
  const campus = getCampus(id);
  const { circles, rings } = propColliders(campus.props);
  const boxes: BoxCollider[] = [];
  for (const building of campus.buildings) {
    if (building.style === 'canopy') continue;
    if (building.style === 'gazebo') {
      for (let i = 0; i < 8; i += 1) {
        const angle = (Math.PI * (i + 0.5)) / 4;
        const x = building.center[0] + Math.sin(angle) * 3.9;
        const z = building.center[1] + Math.cos(angle) * 3.9;
        circles.push({ x, z, radius: 0.16, maxY: building.base + 4 });
      }
      continue;
    }
    rings.push({
      ring: building.ring,
      bounds: building.bounds,
      minY: building.base - 25,
      maxY: building.base + building.height + 0.5,
    });
  }
  for (const [x, z] of GATE_COLUMNS[id])
    for (const side of [-0.6, 0.6])
      circles.push({ x: x + side, z, radius: 0.8, maxY: campus.height(x, z) + 14 });
  for (const mark of campus.landmarks)
    circles.push({
      x: mark.x,
      z: mark.z,
      radius: mark.radius,
      maxY: campus.height(mark.x, mark.z) + 3,
    });
  for (const post of getPosts(id))
    circles.push({ x: post.x, z: post.z, radius: 0.09, maxY: campus.height(post.x, post.z) + 3 });
  const [x, z] = campus.anchors.spawn;
  return {
    id,
    campus: id,
    name: campus.name,
    indoor: false,
    spawn: [x, campus.height(x, z), z],
    spawnFacing: campus.anchors.spawnFacing,
    bounds: campus.bounds,
    boxes,
    circles,
    surfaces: [],
    segments: [],
    rings,
    terrain: campus.terrain,
    interactables: campusInteractables(campus),
  };
}

/** Where a player reappears outdoors after leaving a building. */
export function campusExit(zone: ZoneId): { position: [number, number, number]; facing: number } {
  const campus = getCampus(campusOf(zone));
  const building = buildingOf(zone);
  if (!building) {
    const [x, z] = campus.anchors.spawn;
    return { position: [x, campus.height(x, z), z], facing: campus.anchors.spawnFacing };
  }
  const [x, z] = doorPoint(building, 1.8);
  return { position: [x, campus.height(x, z), z], facing: doorFacing(building) };
}
