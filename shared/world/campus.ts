import { boxAt, type BoxCollider, type CircleCollider } from '../core/collision';
import { createRng, distance2d } from '../core/math';
import type { Bounds } from '../core/movement';
import type { Area, Building, Interactable, Path, Prop, PropKind, Side, Zone } from './types';

/**
 * Campus layout. One unit is one metre, X points east, Z points south.
 *
 * The arrangement is inspired by how a large Georgia campus feels to walk: a south gate, a central
 * green, a ring road, housing to the north, recreation to the east. It is an approximation made for
 * play. No footprint was traced from survey, GIS, or satellite data.
 */
export const CAMPUS_BOUNDS: Bounds = { minX: -158, maxX: 158, minZ: -128, maxZ: 128 };
export const CAMPUS_SPAWN: [number, number, number] = [0, 0, 82];
export const FLOOR_HEIGHT = 4;

export const BUILDINGS: Building[] = [
  {
    id: 'union',
    name: 'Student Union',
    blurb: 'Lounges, club tables, and the best people-watching on campus.',
    category: 'student-life',
    style: 'modern',
    x: 64,
    z: 8,
    width: 30,
    depth: 40,
    floors: 2,
    door: 'west',
    wall: '#e9dcc3',
    trim: '#2f6f73',
    roof: '#3d5a66',
    interior: 'union',
    provenance: 'approximated',
  },
  {
    id: 'library',
    name: 'Lantern Library',
    blurb: 'Two floors of books under a glass lantern that glows after dark.',
    category: 'academic',
    style: 'collegiate',
    x: 0,
    z: -42,
    width: 40,
    depth: 22,
    floors: 3,
    door: 'south',
    wall: '#b9634a',
    trim: '#f3e6cc',
    roof: '#4b6a5d',
    interior: 'library',
    provenance: 'approximated',
  },
  {
    id: 'founders',
    name: 'Founders Hall',
    blurb: 'The oldest classrooms on campus, and the squeakiest floors.',
    category: 'academic',
    style: 'collegiate',
    x: -62,
    z: 8,
    width: 26,
    depth: 36,
    floors: 3,
    door: 'east',
    wall: '#c4735a',
    trim: '#f1e2c4',
    roof: '#59616b',
    interior: 'founders',
    provenance: 'approximated',
  },
  {
    id: 'innovation',
    name: 'Innovation Lab',
    blurb: 'Engineering and computing. Somebody is always debugging something.',
    category: 'academic',
    style: 'modern',
    x: -60,
    z: -42,
    width: 32,
    depth: 22,
    floors: 3,
    door: 'south',
    wall: '#d8dfe0',
    trim: '#e08a3c',
    roof: '#41525c',
    interior: 'innovation',
    provenance: 'approximated',
  },
  {
    id: 'science',
    name: 'Kestrel Science Hall',
    blurb: 'Teaching labs with a rooftop greenhouse.',
    category: 'academic',
    style: 'brick',
    x: -105,
    z: -38,
    width: 22,
    depth: 26,
    floors: 3,
    door: 'east',
    wall: '#a9583f',
    trim: '#e8d6b4',
    roof: '#66705f',
    provenance: 'approximated',
  },
  {
    id: 'commons',
    name: 'Learning Commons',
    blurb: 'Tutoring, writing help, and quiet corners.',
    category: 'academic',
    style: 'brick',
    x: -105,
    z: 10,
    width: 22,
    depth: 28,
    floors: 2,
    door: 'east',
    wall: '#c98a5e',
    trim: '#f4ead2',
    roof: '#3f6560',
    provenance: 'approximated',
  },
  {
    id: 'arts',
    name: 'Arts Pavilion',
    blurb: 'Studios, a gallery wall, and a rehearsal hall.',
    category: 'academic',
    style: 'pavilion',
    x: 58,
    z: -42,
    width: 28,
    depth: 20,
    floors: 2,
    door: 'south',
    wall: '#efe3d0',
    trim: '#c4527a',
    roof: '#7a4a68',
    provenance: 'fictional',
  },
  {
    id: 'recreation',
    name: 'Talon Recreation Center',
    blurb: 'Treadmills, free weights, and a climbing wall.',
    category: 'recreation',
    style: 'arena',
    x: 114,
    z: 8,
    width: 34,
    depth: 34,
    floors: 2,
    door: 'west',
    wall: '#dcd3c4',
    trim: '#c8553d',
    roof: '#4f6d8a',
    interior: 'recreation',
    provenance: 'approximated',
  },
  {
    id: 'dining',
    name: 'The Nest Dining Hall',
    blurb: 'All you care to eat, and then some.',
    category: 'dining',
    style: 'pavilion',
    x: 58,
    z: 60,
    width: 32,
    depth: 22,
    floors: 1,
    door: 'north',
    wall: '#f0dcb4',
    trim: '#4f7f52',
    roof: '#b4553a',
    interior: 'dining',
    provenance: 'approximated',
  },
  {
    id: 'bookstore',
    name: 'Campus Bookstore',
    blurb: 'Textbooks in the back, hats in the front.',
    category: 'retail',
    style: 'brick',
    x: -55,
    z: 58,
    width: 22,
    depth: 16,
    floors: 1,
    door: 'north',
    wall: '#bd6e4f',
    trim: '#f5ebd6',
    roof: '#35606b',
    interior: 'bookstore',
    provenance: 'approximated',
  },
  {
    id: 'perch',
    name: 'Perch Hall',
    blurb: 'First-year housing. Smells faintly of popcorn.',
    category: 'housing',
    style: 'residence',
    x: -44,
    z: -88,
    width: 38,
    depth: 16,
    floors: 4,
    door: 'south',
    wall: '#cf8f68',
    trim: '#f7eedb',
    roof: '#4a5b52',
    interior: 'perch',
    provenance: 'approximated',
  },
  {
    id: 'roost',
    name: 'Roost Hall',
    blurb: 'Upper-class suites with a view of the pitch.',
    category: 'housing',
    style: 'residence',
    x: 6,
    z: -88,
    width: 38,
    depth: 16,
    floors: 4,
    door: 'south',
    wall: '#b87455',
    trim: '#f3e4c8',
    roof: '#5a4d5e',
    provenance: 'approximated',
  },
  {
    id: 'arena',
    name: 'Hoot Arena',
    blurb: 'Home games, graduations, and very loud drums.',
    category: 'recreation',
    style: 'arena',
    x: -110,
    z: -88,
    width: 36,
    depth: 26,
    floors: 2,
    door: 'east',
    wall: '#d9cdb8',
    trim: '#d99a2b',
    roof: '#394b59',
    provenance: 'approximated',
  },
];

export const AREAS: Area[] = [
  {
    id: 'gate',
    name: 'Welcome Gate',
    blurb: 'Every campus story starts here.',
    kind: 'gate',
    minX: -13,
    maxX: 13,
    minZ: 76,
    maxZ: 98,
    provenance: 'approximated',
  },
  {
    id: 'green',
    name: 'Campus Green',
    blurb: 'Frisbees, naps, and the Wingspan Fountain.',
    kind: 'lawn',
    minX: -36,
    maxX: 36,
    minZ: -22,
    maxZ: 42,
    provenance: 'approximated',
  },
  {
    id: 'amphitheater',
    name: 'Echo Amphitheater',
    blurb: 'Stone tiers facing a small stage. Shows most evenings.',
    kind: 'amphitheater',
    minX: 94,
    maxX: 130,
    minZ: -60,
    maxZ: -24,
    provenance: 'approximated',
  },
  {
    id: 'pitch',
    name: 'Northside Pitch',
    blurb: 'A full-size ball and two honest goals.',
    kind: 'soccer',
    minX: 38,
    maxX: 102,
    minZ: -112,
    maxZ: -74,
    provenance: 'approximated',
  },
  {
    id: 'courts',
    name: 'Rooftide Courts',
    blurb: 'Outdoor hoops. Winner stays on.',
    kind: 'basketball',
    minX: 112,
    maxX: 134,
    minZ: -106,
    maxZ: -78,
    provenance: 'fictional',
  },
  {
    id: 'lot-west',
    name: 'West Lot',
    blurb: 'Commuter parking. Arrive early.',
    kind: 'parking',
    minX: -140,
    maxX: -92,
    minZ: 40,
    maxZ: 80,
    provenance: 'approximated',
  },
  {
    id: 'lot-east',
    name: 'East Lot',
    blurb: 'Overflow parking behind the rec center.',
    kind: 'parking',
    minX: 96,
    maxX: 140,
    minZ: 40,
    maxZ: 80,
    provenance: 'approximated',
  },
  {
    id: 'grove',
    name: 'Picnic Grove',
    blurb: 'Shaded tables that are never quite level.',
    kind: 'gathering',
    minX: -34,
    maxX: -12,
    minZ: 48,
    maxZ: 72,
    provenance: 'fictional',
  },
  {
    id: 'hammocks',
    name: 'Hammock Garden',
    blurb: 'Officially for studying.',
    kind: 'gathering',
    minX: 12,
    maxX: 36,
    minZ: 48,
    maxZ: 72,
    provenance: 'fictional',
  },
];

export const FOUNTAIN = { x: 0, z: 10, radius: 4.2 };
export const CLOCK_TOWER = { x: -24, z: -14, size: 5, height: 24 };
export const GAZEBO = { x: 22, z: 30, radius: 4 };
export const AMPHITHEATER = {
  x: 112,
  z: -42,
  tiers: 5,
  firstRadius: 7.5,
  tierDepth: 2,
  stage: { x: 98, width: 5, depth: 12, height: 0.9 },
};
export const SOCCER = { x: 70, z: -93, length: 58, width: 34, goalWidth: 7.4, goalDepth: 2.2 };
export const COURT = { x: 123, z: -92, width: 15, length: 26 };

export const ROADS: Path[] = [
  { from: [-158, 105], to: [158, 105], width: 9 },
  { from: [-148, 105], to: [-148, -120], width: 9 },
  { from: [148, 105], to: [148, -120], width: 9 },
  { from: [-148, -120], to: [148, -120], width: 9 },
  { from: [-116, 78], to: [-116, 105], width: 7 },
  { from: [118, 78], to: [118, 105], width: 7 },
];

export const PATHS: Path[] = [
  { from: [0, 98], to: [0, -31], width: 6 },
  { from: [-140, 97], to: [140, 97], width: 3 },
  { from: [-38, -24], to: [-38, 44], width: 4 },
  { from: [38, -24], to: [38, 44], width: 4 },
  { from: [-84, -24], to: [88, -24], width: 4 },
  { from: [-84, 44], to: [88, 44], width: 4 },
  { from: [-38, -24], to: [-4, 7], width: 3 },
  { from: [38, -24], to: [4, 7], width: 3 },
  { from: [-38, 44], to: [-4, 13], width: 3 },
  { from: [38, 44], to: [4, 13], width: 3 },
  { from: [-49, 8], to: [-38, 8], width: 4 },
  { from: [38, 8], to: [49, 8], width: 4 },
  { from: [-84, -88], to: [-84, 60], width: 4 },
  { from: [88, -66], to: [88, 60], width: 4 },
  { from: [-94, 10], to: [-84, 10], width: 3 },
  { from: [-94, -38], to: [-84, -38], width: 3 },
  { from: [-60, -31], to: [-60, -24], width: 4 },
  { from: [58, -32], to: [58, -24], width: 4 },
  { from: [88, 8], to: [97, 8], width: 4 },
  { from: [-55, 44], to: [-55, 50], width: 4 },
  { from: [58, 44], to: [58, 49], width: 4 },
  { from: [-92, 60], to: [-84, 60], width: 3 },
  { from: [88, 60], to: [96, 60], width: 3 },
  { from: [-84, -66], to: [122, -66], width: 4 },
  { from: [-30, -24], to: [-30, -66], width: 3 },
  { from: [32, -24], to: [32, -115], width: 3 },
  { from: [-44, -80], to: [-44, -66], width: 4 },
  { from: [6, -80], to: [6, -66], width: 4 },
  { from: [-92, -88], to: [-84, -88], width: 4 },
  { from: [70, -74], to: [70, -66], width: 4 },
  { from: [122, -78], to: [122, -66], width: 4 },
  { from: [88, -42], to: [95, -42], width: 5 },
  { from: [-23, 60], to: [23, 60], width: 2.4 },
];

export const PLAZAS = [
  { x: 0, z: 10, radius: 11 },
  { x: 0, z: 86, radius: 11 },
  { x: 22, z: 30, radius: 5.5 },
  { x: -23, z: 60, radius: 6 },
];

const DIRECTIONS: Record<Side, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
};

/** Yaw for a character facing out of a building through the given side. */
export const SIDE_FACING: Record<Side, number> = {
  north: 0,
  south: Math.PI,
  east: -Math.PI / 2,
  west: Math.PI / 2,
};

export const buildingHeight = (building: Building): number => building.floors * FLOOR_HEIGHT + 0.6;

/** Point on the outer wall where the door is, pushed outward by `offset` metres. */
export function doorPoint(building: Building, offset = 0): [number, number] {
  const [dx, dz] = DIRECTIONS[building.door];
  return [
    building.x + dx * (building.width / 2 + offset),
    building.z + dz * (building.depth / 2 + offset),
  ];
}

export function distanceToSegment(x: number, z: number, path: Path): number {
  const [ax, az] = path.from;
  const [bx, bz] = path.to;
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz)),
  );
  return distance2d(x, z, ax + dx * t, az + dz * t);
}

export const onPath = (x: number, z: number, margin = 0): boolean =>
  PATHS.some((path) => distanceToSegment(x, z, path) <= path.width / 2 + margin) ||
  PLAZAS.some((plaza) => distance2d(x, z, plaza.x, plaza.z) <= plaza.radius + margin);

export const onRoad = (x: number, z: number, margin = 0): boolean =>
  ROADS.some((road) => distanceToSegment(x, z, road) <= road.width / 2 + margin);

export function insideBuilding(x: number, z: number, margin = 0): boolean {
  return BUILDINGS.some(
    (building) =>
      Math.abs(x - building.x) < building.width / 2 + margin &&
      Math.abs(z - building.z) < building.depth / 2 + margin,
  );
}

const insideArea = (x: number, z: number, area: Bounds, margin = 0): boolean =>
  x > area.minX - margin &&
  x < area.maxX + margin &&
  z > area.minZ - margin &&
  z < area.maxZ + margin;

/** Named place at a position, used for discovery, NPC destinations, and the HUD. */
export function placeAt(x: number, z: number): { id: string; name: string } | null {
  for (const building of BUILDINGS)
    if (
      Math.abs(x - building.x) < building.width / 2 + 6 &&
      Math.abs(z - building.z) < building.depth / 2 + 6
    )
      return { id: building.id, name: building.name };
  for (const area of AREAS) if (insideArea(x, z, area)) return { id: area.id, name: area.name };
  return null;
}

function signProp(x: number, z: number, rotation = 0): Prop {
  return { kind: 'sign', x, z, rotation, scale: 1, tint: 0.5 };
}

export const CAMPUS_SIGNS: { x: number; z: number; label: string; text: string }[] = [
  {
    x: 6.5,
    z: 76,
    label: 'Welcome sign',
    text: 'Welcome to OwlWorld. Straight ahead: Campus Green and Lantern Library. West: Founders Hall and the bookstore. East: Student Union, The Nest, and the rec center.',
  },
  {
    x: 13.5,
    z: 10,
    label: 'Fountain plaque',
    text: 'Wingspan Fountain. Legend says a coin tossed over the left shoulder guarantees a parking spot. Results vary.',
  },
  {
    x: -34,
    z: -20,
    label: 'Clock tower plaque',
    text: 'The clock tower chimes on the hour. One in-game hour lasts two minutes, so plan your naps accordingly.',
  },
  {
    x: 91,
    z: -37,
    label: 'Show times',
    text: 'Echo Amphitheater. Sunset Sessions run every evening from 6 PM to 8 PM. Bring a blanket and clap on two and four.',
  },
  {
    x: 74,
    z: -71,
    label: 'Pitch rules',
    text: 'Northside Pitch. Run into the ball to kick it. Pickup games gather from 3 PM to 5 PM. No slide tackles on Tuesdays.',
  },
  {
    x: -81,
    z: 56,
    label: 'Parking notice',
    text: 'West Lot is full. It is always full. Consider the bus.',
  },
  {
    x: -27.5,
    z: -62,
    label: 'Housing sign',
    text: 'Quiet hours are 10 PM to 8 AM in Perch Hall and Roost Hall. Owls exempt.',
  },
];

const BUS_STOPS: [number, number, number][] = [
  [-26, 99.2, 0],
  [26, 99.2, 0],
  [36, -113.6, Math.PI],
];

function buildProps(): Prop[] {
  const rng = createRng(20261);
  const props: Prop[] = [];
  const add = (kind: PropKind, x: number, z: number, rotation = 0, scale = 1): void => {
    props.push({ kind, x, z, rotation, scale, tint: rng() });
  };
  const blocked = (x: number, z: number, margin: number): boolean =>
    onPath(x, z, margin) ||
    onRoad(x, z, margin + 1) ||
    insideBuilding(x, z, margin + 2) ||
    distance2d(x, z, CLOCK_TOWER.x, CLOCK_TOWER.z) < 6 + margin ||
    distance2d(x, z, AMPHITHEATER.x, AMPHITHEATER.z) < 20 + margin ||
    AREAS.some(
      (area) =>
        ['parking', 'soccer', 'basketball', 'amphitheater'].includes(area.kind) &&
        insideArea(x, z, area, margin),
    );

  // Benches and lamps line the promenades at a walkable rhythm.
  for (const x of [-30, -18, 18, 30]) {
    add('bench', x, -20.9, Math.PI);
    add('bench', x, 41, 0);
  }
  for (const z of [-12, 24, 36]) {
    add('bench', -35.2, z, Math.PI / 2);
    add('bench', 35.2, z, -Math.PI / 2);
  }
  for (const angle of [0.5, 2.64, 3.64, 5.78])
    add('bench', Math.sin(angle) * 8.4, 10 + Math.cos(angle) * 8.4, angle + Math.PI);
  for (const [x, z, r] of [
    [-81, -52, -Math.PI / 2],
    [-81, 26, -Math.PI / 2],
    [85, 26, Math.PI / 2],
    [85, -10, Math.PI / 2],
    [-10, -63, Math.PI],
    [20, -63, Math.PI],
    [54, -69, 0],
    [-20, 94.6, 0],
    [20, 94.6, 0],
  ])
    add('bench', x, z, r);

  for (const path of PATHS) {
    if (path.width < 3) continue;
    const length = distance2d(path.from[0], path.from[1], path.to[0], path.to[1]);
    if (length < 20) continue;
    const dx = (path.to[0] - path.from[0]) / length;
    const dz = (path.to[1] - path.from[1]) / length;
    for (let along = 9, side = 1; along < length - 4; along += 19, side = -side) {
      const offset = (path.width / 2 + 0.8) * side;
      const x = path.from[0] + dx * along - dz * offset;
      const z = path.from[1] + dz * along + dx * offset;
      const crowded = props.some(
        (prop) => prop.kind === 'lamp' && distance2d(prop.x, prop.z, x, z) < 11,
      );
      if (!crowded && !onPath(x, z, 0.35) && !onRoad(x, z, 0.4) && !insideBuilding(x, z, 1.4))
        add('lamp', x, z, Math.atan2(dz * side, -dx * side));
    }
  }

  for (const sign of CAMPUS_SIGNS) props.push(signProp(sign.x, sign.z));
  for (const [x, z, rotation] of BUS_STOPS) add('bus-shelter', x, z, rotation);
  add('board', -9.5, 74, 0.35);
  add('board', 45, 1, Math.PI / 2);

  for (const [x, z] of [
    [-20, 56],
    [-27, 58],
    [-20, 64.5],
    [-28, 65],
  ])
    add('picnic-table', x, z, rng() * 0.5 - 0.25);
  for (const [x, z, r] of [
    [18, 54, 0.2],
    [28, 55, 1.3],
    [20, 67, -0.4],
    [30, 66, 0.8],
  ])
    add('hammock', x, z, r);
  add('food-cart', 9.5, 24, -0.5);
  add('food-cart', 44, 20, Math.PI / 2);

  for (const building of BUILDINGS) {
    const [dx, dz] = DIRECTIONS[building.door];
    const [px, pz] = doorPoint(building, 1.4);
    for (const side of [-1, 1]) {
      add('planter', px - dz * side * 4, pz + dx * side * 4);
      add('bush', px - dz * side * 7, pz + dx * side * 7, 0, 0.9 + rng() * 0.4);
      add('bush', px - dz * side * 9, pz + dx * side * 9, 0, 0.8 + rng() * 0.4);
    }
    const [tx, tz] = doorPoint(building, 2.2);
    add('trash', tx - dz * 5.6, tz + dx * 5.6);
  }
  for (const [x, z, r] of [
    [-46.4, 18, 0],
    [46.2, 26, 0],
    [-14, -29.4, Math.PI / 2],
    [-36, -78, Math.PI / 2],
    [93.5, 18, 0],
  ])
    add('bike-rack', x, z, r);

  for (const lot of AREAS.filter((area) => area.kind === 'parking'))
    for (const row of [lot.minZ + 5, lot.minZ + 17.5, lot.maxZ - 17.5, lot.maxZ - 5])
      for (let x = lot.minX + 4; x < lot.maxX - 3; x += 3)
        if (rng() < 0.52) add('car', x, row, rng() < 0.5 ? 0 : Math.PI);

  add('goal', SOCCER.x - SOCCER.length / 2, SOCCER.z, Math.PI / 2);
  add('goal', SOCCER.x + SOCCER.length / 2, SOCCER.z, -Math.PI / 2);
  add('hoop', COURT.x, COURT.z - COURT.length / 2 - 0.6, 0);
  add('hoop', COURT.x, COURT.z + COURT.length / 2 + 0.6, Math.PI);
  add('bleacher', 54, -72.6, Math.PI);
  add('bleacher', 86, -72.6, Math.PI);
  for (const z of [92, 70, 52, 34]) {
    add('banner', -4.4, z, 0);
    add('banner', 4.4, z, 0);
  }

  // Trees: a loose natural scatter that keeps clear of anything people walk on.
  const kinds: PropKind[] = ['tree-oak', 'tree-maple', 'tree-oak', 'tree-pine'];
  let placed = 0;
  for (let attempt = 0; attempt < 6000 && placed < 330; attempt += 1) {
    const x = CAMPUS_BOUNDS.minX + 3 + rng() * (CAMPUS_BOUNDS.maxX - CAMPUS_BOUNDS.minX - 6);
    const z = CAMPUS_BOUNDS.minZ + 3 + rng() * (CAMPUS_BOUNDS.maxZ - CAMPUS_BOUNDS.minZ - 6);
    if (blocked(x, z, 1.6)) continue;
    const onGreen = insideArea(x, z, AREAS[1]);
    const spacing = onGreen ? 11 : 5.5;
    if (
      props.some((prop) => distance2d(prop.x, prop.z, x, z) < (isTree(prop.kind) ? spacing : 2.8))
    )
      continue;
    if (distance2d(x, z, GAZEBO.x, GAZEBO.z) < 9) continue;
    const kind = kinds[Math.floor(rng() * kinds.length)];
    add(kind, x, z, rng() * Math.PI * 2, 0.8 + rng() * 0.55);
    placed += 1;
  }
  for (let attempt = 0, bushes = 0; attempt < 1500 && bushes < 90; attempt += 1) {
    const x = CAMPUS_BOUNDS.minX + 3 + rng() * (CAMPUS_BOUNDS.maxX - CAMPUS_BOUNDS.minX - 6);
    const z = CAMPUS_BOUNDS.minZ + 3 + rng() * (CAMPUS_BOUNDS.maxZ - CAMPUS_BOUNDS.minZ - 6);
    if (blocked(x, z, 0.9) || insideArea(x, z, AREAS[1])) continue;
    if (props.some((prop) => distance2d(prop.x, prop.z, x, z) < 2)) continue;
    add('bush', x, z, rng() * Math.PI, 0.6 + rng() * 0.6);
    bushes += 1;
  }
  return props;
}

export const isTree = (kind: PropKind): boolean => kind.startsWith('tree-');

export const PROPS: Prop[] = buildProps();

/** Quarter-turn aware footprint for props with box colliders. */
function rotatedBox(prop: Prop, width: number, depth: number, height: number): BoxCollider {
  const cos = Math.abs(Math.cos(prop.rotation));
  const sin = Math.abs(Math.sin(prop.rotation));
  return boxAt(
    prop.x,
    prop.z,
    (width * cos + depth * sin) * prop.scale,
    (width * sin + depth * cos) * prop.scale,
    0,
    height * prop.scale,
  );
}

function propColliders(): { boxes: BoxCollider[]; circles: CircleCollider[] } {
  const boxes: BoxCollider[] = [];
  const circles: CircleCollider[] = [];
  for (const prop of PROPS) {
    const { x, z } = prop;
    if (isTree(prop.kind)) circles.push({ x, z, radius: 0.38 * prop.scale, maxY: 5 });
    else if (prop.kind === 'lamp') circles.push({ x, z, radius: 0.14, maxY: 4.5 });
    else if (prop.kind === 'banner') circles.push({ x, z, radius: 0.12, maxY: 5 });
    else if (prop.kind === 'trash') circles.push({ x, z, radius: 0.34, maxY: 1 });
    else if (prop.kind === 'planter') circles.push({ x, z, radius: 0.75, maxY: 0.8 });
    else if (prop.kind === 'bench') boxes.push(rotatedBox(prop, 1.9, 0.6, 0.5));
    else if (prop.kind === 'bike-rack') boxes.push(rotatedBox(prop, 0.8, 3.2, 0.9));
    else if (prop.kind === 'picnic-table') boxes.push(rotatedBox(prop, 1.9, 0.9, 0.78));
    else if (prop.kind === 'sign') boxes.push(rotatedBox(prop, 1.5, 0.25, 1.7));
    else if (prop.kind === 'board') boxes.push(rotatedBox(prop, 2.2, 0.4, 2.2));
    else if (prop.kind === 'car') boxes.push(rotatedBox(prop, 1.9, 4.3, 1.5));
    else if (prop.kind === 'food-cart') boxes.push(rotatedBox(prop, 2.6, 1.4, 2.4));
    else if (prop.kind === 'bleacher') boxes.push(rotatedBox(prop, 12, 1.4, 0.45));
    else if (prop.kind === 'hoop') circles.push({ x, z, radius: 0.2, maxY: 4 });
    else if (prop.kind === 'goal') {
      const side = Math.sin(prop.rotation);
      for (const end of [-1, 1])
        circles.push({ x, z: z + (end * SOCCER.goalWidth) / 2, radius: 0.12, maxY: 2.6 });
      boxes.push(boxAt(x - side * SOCCER.goalDepth, z, 0.2, SOCCER.goalWidth, 0, 2.4));
    } else if (prop.kind === 'hammock') {
      for (const end of [-1, 1])
        circles.push({
          x: x + Math.cos(prop.rotation) * 1.7 * end,
          z: z - Math.sin(prop.rotation) * 1.7 * end,
          radius: 0.12,
          maxY: 2,
        });
    } else if (prop.kind === 'bus-shelter') {
      const back = Math.cos(prop.rotation);
      boxes.push(boxAt(x, z - back * 0.9, 4.4, 0.15, 0, 2.6));
      boxes.push(boxAt(x, z - back * 0.45, 3, 0.5, 0, 0.5));
    }
  }
  return { boxes, circles };
}

/** Curved amphitheater tiers approximated by short boxes, low enough to step up one at a time. */
export function amphitheaterTiers(): { x: number; z: number; size: number; height: number }[] {
  const tiers: { x: number; z: number; size: number; height: number }[] = [];
  const { x, z, firstRadius, tierDepth } = AMPHITHEATER;
  for (let tier = 0; tier < AMPHITHEATER.tiers; tier += 1) {
    const radius = firstRadius + tier * tierDepth;
    const count = Math.round((Math.PI * radius) / 1.35);
    for (let i = 0; i <= count; i += 1) {
      const angle = -Math.PI / 2 + (Math.PI * i) / count;
      // Two aisles stay open so the upper tiers are reachable and nobody is boxed in.
      if (Math.abs(Math.abs(angle) - 0.62) < 1.1 / radius) continue;
      tiers.push({
        x: x + Math.cos(angle) * radius - 4,
        z: z + Math.sin(angle) * radius,
        size: tierDepth * 0.94,
        height: 0.42 * (tier + 1),
      });
    }
  }
  return tiers;
}

function seat(
  id: string,
  x: number,
  z: number,
  facing: number,
  label: string,
  seatHeight = 0.46,
  tag = 'seat',
): Interactable {
  return {
    id,
    kind: 'seat',
    x,
    y: 0,
    z,
    radius: 1.8,
    label,
    prompt: 'Sit',
    facing,
    seatHeight,
    tag,
  };
}

function campusInteractables(): Interactable[] {
  const list: Interactable[] = [];
  for (const building of BUILDINGS) {
    const [x, z] = doorPoint(building, 0.4);
    if (building.interior)
      list.push({
        id: `enter:${building.interior}`,
        kind: 'enter',
        x,
        y: 0,
        z,
        radius: 2.6,
        label: building.name,
        prompt: 'Enter',
        zone: building.interior,
      });
    else
      list.push({
        id: `plaque:${building.id}`,
        kind: 'sign',
        x,
        y: 0,
        z,
        radius: 2.6,
        label: building.name,
        prompt: 'Read notice',
        text: `${building.blurb} The doors are locked today, but the noticeboard says visitors are welcome to look around outside.`,
      });
  }
  let bench = 0;
  let table = 0;
  let hammock = 0;
  let shelter = 0;
  let board = 0;
  let bleacher = 0;
  for (const prop of PROPS) {
    const fx = Math.sin(prop.rotation);
    const fz = Math.cos(prop.rotation);
    // Seats face away from their backrest: local +Z rotated by the prop, converted to yaw.
    const facing = prop.rotation + Math.PI;
    if (prop.kind === 'bench') {
      for (const side of [-0.48, 0.48])
        list.push(
          seat(
            `bench:${bench}:${side < 0 ? 'a' : 'b'}`,
            prop.x + fz * side,
            prop.z - fx * side,
            facing,
            'Bench',
          ),
        );
      bench += 1;
    } else if (prop.kind === 'picnic-table') {
      for (const side of [-1, 1])
        for (const along of [-0.5, 0.5])
          list.push(
            seat(
              `picnic:${table}:${side}:${along}`,
              prop.x + fz * along + fx * side * 0.85,
              prop.z - fx * along + fz * side * 0.85,
              prop.rotation + (side > 0 ? 0 : Math.PI),
              'Picnic table',
              0.46,
              'picnic',
            ),
          );
      table += 1;
    } else if (prop.kind === 'hammock') {
      list.push(seat(`hammock:${hammock}`, prop.x, prop.z, facing, 'Hammock', 0.62, 'hammock'));
      hammock += 1;
    } else if (prop.kind === 'bus-shelter') {
      for (const side of [-0.7, 0.7])
        list.push(
          seat(
            `shelter:${shelter}:${side < 0 ? 'a' : 'b'}`,
            prop.x + side,
            prop.z - fz * 0.45,
            facing,
            'Bus stop bench',
          ),
        );
      shelter += 1;
    } else if (prop.kind === 'bleacher') {
      for (const along of [-4, -2, 0, 2, 4])
        list.push(
          seat(
            `bleacher:${bleacher}:${along}`,
            prop.x + along,
            prop.z,
            prop.rotation + Math.PI,
            'Bleachers',
          ),
        );
      bleacher += 1;
    } else if (prop.kind === 'board') {
      list.push({
        id: `board:${board}`,
        kind: 'board',
        x: prop.x,
        y: 0,
        z: prop.z,
        radius: 2.4,
        label: 'Event board',
        prompt: 'Read',
      });
      board += 1;
    }
  }
  CAMPUS_SIGNS.forEach((sign, index) =>
    list.push({
      id: `sign:${index}`,
      kind: 'sign',
      x: sign.x,
      y: 0,
      z: sign.z,
      radius: 2.4,
      label: sign.label,
      prompt: 'Read',
      text: sign.text,
    }),
  );
  amphitheaterTiers().forEach((tier, index) => {
    if (index % 3 !== 0) return;
    list.push({
      ...seat(
        `tier:${index}`,
        tier.x,
        tier.z,
        Math.atan2(-(AMPHITHEATER.stage.x - tier.x), -(AMPHITHEATER.z - tier.z)),
        'Stone tier',
        tier.height,
        'amphitheater',
      ),
      radius: 1.5,
    });
  });
  for (const angle of [0, 1.57, 3.14, 4.71])
    list.push(
      seat(
        `gazebo:${Math.round(angle * 100)}`,
        GAZEBO.x + Math.sin(angle) * 2.6,
        GAZEBO.z + Math.cos(angle) * 2.6,
        angle,
        'Gazebo bench',
      ),
    );
  list.push({
    id: 'fountain',
    kind: 'inspect',
    x: FOUNTAIN.x,
    y: 0,
    z: FOUNTAIN.z,
    radius: FOUNTAIN.radius + 1.8,
    label: 'Wingspan Fountain',
    prompt: 'Toss a coin',
    text: 'The coin lands with a plink. Somewhere, a parking spot opens up.',
    tag: 'fountain',
  });
  list.push({
    id: 'owl-statue',
    kind: 'inspect',
    x: 0,
    y: 0,
    z: 90,
    radius: 3,
    label: 'Bronze owl',
    prompt: 'Pat the owl',
    text: 'Its beak is polished gold from decades of good-luck pats before finals.',
    tag: 'statue',
  });
  const carts = PROPS.filter((prop) => prop.kind === 'food-cart');
  carts.forEach((cart, index) =>
    list.push({
      id: `cart:${index}`,
      kind: 'food',
      x: cart.x,
      y: 0,
      z: cart.z,
      radius: 2.8,
      label: index === 0 ? 'Coffee cart' : 'Pretzel cart',
      prompt: 'Grab one',
      item: index === 0 ? 'coffee' : 'pretzel',
      tag: 'cart',
    }),
  );
  return list;
}

function campusColliders(): { boxes: BoxCollider[]; circles: CircleCollider[] } {
  const { boxes, circles } = propColliders();
  for (const building of BUILDINGS)
    boxes.push(
      boxAt(
        building.x,
        building.z,
        building.width,
        building.depth,
        0,
        buildingHeight(building) + 2,
      ),
    );
  boxes.push(
    boxAt(CLOCK_TOWER.x, CLOCK_TOWER.z, CLOCK_TOWER.size, CLOCK_TOWER.size, 0, CLOCK_TOWER.height),
  );
  circles.push({ x: FOUNTAIN.x, z: FOUNTAIN.z, radius: FOUNTAIN.radius, maxY: 3 });
  circles.push({ x: 0, z: 90, radius: 1.3, maxY: 3.4 });
  for (const side of [-1, 1]) boxes.push(boxAt(side * 7.5, 93, 2.4, 2.4, 0, 9));
  boxes.push(boxAt(GAZEBO.x, GAZEBO.z, 1, 1, 0, 0.8));
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI * 2 * (i + 0.5)) / 6;
    circles.push({
      x: GAZEBO.x + Math.sin(angle) * 3.7,
      z: GAZEBO.z + Math.cos(angle) * 3.7,
      radius: 0.15,
      maxY: 3.2,
    });
  }
  const { stage } = AMPHITHEATER;
  boxes.push(boxAt(stage.x, AMPHITHEATER.z, stage.width, stage.depth, 0, stage.height));
  boxes.push(boxAt(stage.x - 2.6, AMPHITHEATER.z, 0.5, stage.depth, 0, 5));
  boxes.push(boxAt(stage.x, AMPHITHEATER.z + stage.depth / 2 + 0.6, 1.4, 1.2, 0, 0.45));
  for (const tier of amphitheaterTiers())
    boxes.push(boxAt(tier.x, tier.z, tier.size, tier.size, 0, tier.height));
  return { boxes, circles };
}

export function buildCampusZone(): Zone {
  return {
    id: 'campus',
    name: 'Campus',
    indoor: false,
    spawn: CAMPUS_SPAWN,
    spawnFacing: 0,
    bounds: CAMPUS_BOUNDS,
    ...campusColliders(),
    surfaces: [],
    interactables: campusInteractables(),
  };
}
