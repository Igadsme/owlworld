import * as THREE from 'three';
import { hashString } from '../../../shared/core/math';
import type { GraphicsQuality } from '../../../shared/core/settings';
import type { Bounds } from '../../../shared/core/movement';
import {
  DOOR_WIDTH,
  getInterior,
  slabs,
  WALL_THICKNESS,
  type FloorFinish,
  type Furniture,
  type Interior,
  type Riser,
  type Room,
  type RoomKind,
} from '../../../shared/world/interiors';
import { furnitureSpec } from '../../../shared/world/furniture';
import type { Point, ZoneId } from '../../../shared/world/types';
import { roomUniforms } from '../render/indoors';
import { GeoBuilder } from '../render/geo';
import type { WorldMaterials } from '../render/materials';
import { MesherSet, type Mesher, type V3 } from '../render/mesher';
import type { SurfaceName } from '../render/textures';
import { decorate } from './decor';
import { drawPiece, modelFor, type DrawnKind, type PieceChannel } from './furnishings';
import type { PropMeshes } from './instances';
import { drawFixtures } from './fixtures';
import { finishOf, schemeOf, seatsOf, type WallFinish } from './finishes';
import {
  leaveRooms,
  lightTexture,
  mapLight,
  lightRooms,
  type Daylight,
  type Lamp,
} from './roomlight';
import { signedArea } from './shape';
import { LAPTOP, SCREENS, screenMaterial, ScreenWall } from './screens';
import { scatter, drawThing } from './things';

/** Height of the hung ceiling in ordinary rooms. Halls go all the way up. */
export const CEILING = 3.2;
const HALLS: ReadonlySet<RoomKind> = new Set(['court', 'arena', 'theatre', 'climbing', 'fitness']);
const DETAIL_RANGE: Record<GraphicsQuality, number> = { low: 3, medium: 7, high: 11, ultra: 18 };
const DOOR_HEIGHT = 2.36;
const SWING = 1.5;

const tone = (hex: string): THREE.Color => new THREE.Color(hex);
const WHITE = tone('#ffffff');
const PAINT = tone('#ece9e2');
const BASE = tone('#3f4246');
const FRAME = tone('#5b6065');
const ALUMINIUM = tone('#a9aeb1');
const PANEL_LIGHT = tone('#fff4e4').multiplyScalar(1.35);
/** Field and accent colours of carpet tiles, one pair per building. */
const CARPETS = [
  ['#7d858c', '#4c6a80'],
  ['#77787a', '#a58a58'],
  ['#8a8279', '#5e5148'],
  ['#737d7b', '#4f7a70'],
  ['#80828a', '#59607a'],
  ['#86807c', '#97604c'],
].map((pair) => pair.map(tone));
const LINEAR: ReadonlySet<RoomKind> = new Set([
  'corridor',
  'lobby',
  'reading',
  'stacks',
  'gallery',
]);
const BAFFLED: ReadonlySet<RoomKind> = new Set(['reading', 'lounge', 'lobby']);
/** Rooms that show what goes on inside, where a corridor passes them. */
const SHOWN: ReadonlySet<RoomKind> = new Set([
  'meeting',
  'study-room',
  'computer-lab',
  'reading',
  'lounge',
  'cafe',
  'exercise',
  'fitness',
  'games',
  'workshop',
  'classroom',
]);
const PASSED: ReadonlySet<RoomKind> = new Set(['corridor', 'lobby']);
const GLASS_TOP = 2.5;

const FLOORS: Record<FloorFinish, { surface: SurfaceName; tint: string }> = {
  carpet: { surface: 'carpet', tint: '#a9b0b6' },
  tile: { surface: 'terrazzo', tint: '#cfcac0' },
  wood: { surface: 'oak', tint: '#d6cdc2' },
  concrete: { surface: 'floor-concrete', tint: '#e6e6e4' },
  rubber: { surface: 'floor-concrete', tint: '#5c6064' },
  court: { surface: 'oak', tint: '#ffe9c8' },
};
/** Muted colours that upholstery and trim are drawn from, one per building. */
const ACCENTS = ['#46596b', '#6e5143', '#56624f', '#7b6d55', '#5d626b', '#4a5f63'];

type Channel = SurfaceName | 'main' | 'bright' | 'view' | 'pane';

/** Room whose floor covers a spot. */
export function roomAt(interior: Interior, floor: number, x: number, z: number): Room | null {
  for (const room of interior.rooms) {
    if (room.floor !== floor) continue;
    for (const { minX, maxX, minZ, maxZ } of room.patches)
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return room;
  }
  return null;
}

/** Rooms without a hung ceiling: the concrete, the ducts, and the lamps are there to see. */
const BARE: ReadonlySet<RoomKind> = new Set([
  'servery',
  'dining',
  'cafe',
  'studio',
  'workshop',
  'games',
]);
const BARE_CEILING = 3.88;

const isBare = (interior: Interior, room: Room | null): boolean =>
  room !== null && BARE.has(room.kind) && interior.floorHeight <= 4;

const ceilingOf = (interior: Interior, room: Room | null): number =>
  room && HALLS.has(room.kind) && interior.floorHeight > 4
    ? interior.floorHeight
    : isBare(interior, room)
      ? BARE_CEILING
      : CEILING;

/** Height the camera has to stay under. */
export function ceilingAt(zone: ZoneId, x: number, y: number, z: number): number {
  const interior = getInterior(zone);
  const floor = Math.max(
    0,
    Math.min(interior.floors - 1, Math.floor(y / interior.floorHeight + 0.1)),
  );
  const stairs = interior.core?.stairs;
  const onStairs =
    stairs && x > stairs.minX && x < stairs.maxX && z > stairs.minZ && z < stairs.maxZ;
  if (onStairs) return y + 3.4;
  return floor * interior.floorHeight + ceilingOf(interior, roomAt(interior, floor, x, z));
}

interface FurnitureSet {
  pieces: { x: number; z: number; matrix: THREE.Matrix4 }[];
  levels: THREE.InstancedMesh[][];
}

interface LiftDoors {
  leaves: [THREE.Mesh, THREE.Mesh];
  /** Where the doors meet, on the floor. */
  base: THREE.Matrix4;
  /** 0 when shut, 1 when open. */
  open: number;
}

interface FloorView {
  group: THREE.Group;
  doors: { id: string; index: number; angle: number; base: THREE.Matrix4 }[];
  leaves: THREE.InstancedMesh | null;
  models: FurnitureSet[];
  lift: LiftDoors | null;
  /** Turns this floor's lamps on for everything that is drawn. */
  light: () => void;
  dispose: () => void;
}

export interface InteriorAssets {
  materials: WorldMaterials;
  furniture: PropMeshes;
  /** Shows what lies outside through the windows. */
  view: THREE.Material;
}

/** One building from the inside. Floors are built when first seen and hidden when out of sight. */
export class InteriorScene {
  readonly group = new THREE.Group();
  readonly interior: Interior;
  private readonly floors = new Map<number, FloorView>();
  private readonly accent: string;
  private readonly bright = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly pane = new THREE.MeshStandardMaterial({
    color: '#dce8ea',
    transparent: true,
    opacity: 0.14,
    roughness: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  /** Seconds that the lift stays open for somebody who has just come up or down. */
  private arrived = 0;
  private readonly pieces = new Map<string, Map<PieceChannel, THREE.BufferGeometry> | null>();
  private readonly leaf: THREE.BufferGeometry;
  private readonly at = new THREE.Vector3(Infinity, 0, 0);
  private lowest = 0;
  private highest = 0;

  constructor(
    readonly zone: ZoneId,
    private readonly assets: InteriorAssets,
    private readonly options: { graphicsQuality: GraphicsQuality; shadows: boolean },
  ) {
    this.interior = getInterior(zone);
    this.accent = ACCENTS[hashString(zone) % ACCENTS.length];
    this.leaf = doorLeaf();
    roomUniforms.uSeats.value.set(seatsOf(this.interior));
    this.group.name = zone;
  }

  /** True when somebody at this height could be in view. */
  shows(y: number): boolean {
    const floor = Math.floor(y / this.interior.floorHeight + 0.1);
    return floor >= this.lowest && floor <= this.highest;
  }

  update(
    x: number,
    y: number,
    z: number,
    openDoors: ReadonlySet<string>,
    dt: number,
    called = false,
  ): void {
    const { floorHeight, floors, core } = this.interior;
    const level = y / floorHeight;
    const floor = Math.max(0, Math.min(floors - 1, Math.floor(level + 0.05)));
    // Around the stairwell the floors above and below can be seen through the opening.
    const near =
      core &&
      x > core.bounds.minX - 6 &&
      x < core.bounds.maxX + 6 &&
      z > core.bounds.minZ - 6 &&
      z < core.bounds.maxZ + 6;
    this.lowest = near ? Math.max(0, floor - 1) : floor;
    this.highest = near ? Math.min(floors - 1, floor + 1) : floor;
    for (let i = this.lowest; i <= this.highest; i += 1)
      if (!this.floors.has(i)) {
        const view = this.build(i);
        this.floors.set(i, view);
        this.group.add(view.group);
        this.at.x = Infinity;
      }
    this.floors.get(floor)!.light();
    this.arrived =
      called || Math.abs(y - this.at.y) > 2 ? LIFT_WAIT : Math.max(0, this.arrived - dt);
    const moved = Math.hypot(x - this.at.x, y - this.at.y, z - this.at.z) > 0.8;
    if (moved) this.at.set(x, y, z);
    for (const [i, view] of this.floors) {
      view.group.visible = i >= this.lowest && i <= this.highest;
      if (!view.group.visible) continue;
      if (moved) this.arrange(view, i === floor);
      this.swing(view, openDoors, dt);
      if (view.lift) slide(view.lift, i === floor && this.arrived > 0, dt);
    }
  }

  private arrange(view: FloorView, here: boolean): void {
    const range = here ? DETAIL_RANGE[this.options.graphicsQuality] : 0;
    for (const { pieces, levels } of view.models) {
      const counts = [0, 0];
      for (const piece of pieces) {
        const level = Math.hypot(piece.x - this.at.x, piece.z - this.at.z) < range ? 0 : 1;
        for (const mesh of levels[level])
          mesh.setMatrixAt(
            counts[level],
            scratch.copy(piece.matrix).multiply(mesh.userData.local as THREE.Matrix4),
          );
        counts[level] += 1;
      }
      levels.forEach((meshes, level) =>
        meshes.forEach((mesh) => {
          mesh.count = counts[level];
          mesh.instanceMatrix.needsUpdate = true;
        }),
      );
    }
  }

  private swing(view: FloorView, openDoors: ReadonlySet<string>, dt: number): void {
    if (!view.leaves) return;
    let changed = false;
    for (const door of view.doors) {
      const goal = openDoors.has(door.id) ? SWING : 0;
      if (Math.abs(goal - door.angle) < 0.002) continue;
      door.angle += (goal - door.angle) * Math.min(1, dt * 7);
      view.leaves.setMatrixAt(door.index, scratch.makeRotationY(door.angle).premultiply(door.base));
      changed = true;
    }
    if (changed) view.leaves.instanceMatrix.needsUpdate = true;
  }

  private build(floor: number): FloorView {
    const { interior, options } = this;
    const { materials } = this.assets;
    const group = new THREE.Group();
    const trash: { dispose: () => void }[] = [];
    const parts = new MesherSet<Channel>();
    const metal = new GeoBuilder();
    const y0 = floor * interior.floorHeight;
    const signs: Sign[] = [];

    const lamps: Lamp[] = [];
    const windows: Daylight[] = [];

    drawFloors(interior, floor, y0, parts, metal, lamps);
    drawPartitions(interior, floor, y0, parts);
    drawOuterWalls(interior, floor, y0, parts, signs, windows);
    const shaft = drawCore(interior, floor, y0, parts, metal, signs);
    // Small things near the ceiling would throw shadows the size of a table.
    const small = new GeoBuilder();
    drawFixtures(interior, floor, y0, small, (room) => ceilingOf(interior, room));

    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      casts: boolean,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = casts && options.shadows;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      trash.push(geometry);
      group.add(mesh);
      return mesh;
    };
    for (const [channel, part] of parts.parts) {
      if (part.empty) continue;
      const material =
        channel === 'main'
          ? materials.main
          : channel === 'bright'
            ? this.bright
            : channel === 'view'
              ? this.assets.view
              : channel === 'pane'
                ? this.pane
                : materials.surface(channel);
      add(part.build(), material, channel === 'plaster');
    }

    const doors: FloorView['doors'] = [];
    const shut = interior.doors.filter((door) => door.floor === floor);
    for (const door of shut) {
      const along = door.axis === 'x';
      const ry = along ? 0 : Math.PI / 2;
      metal.at(door.x, y0, door.z, ry, () => {
        for (const x of [-1, 1])
          metal.box(0.07, DOOR_HEIGHT + 0.07, WALL_THICKNESS + 0.05, FRAME, {
            x: x * (DOOR_WIDTH / 2 - 0.035),
          });
        metal.box(DOOR_WIDTH, 0.07, WALL_THICKNESS + 0.05, FRAME, { y: DOOR_HEIGHT });
      });
      const base = new THREE.Matrix4()
        .makeRotationY(ry)
        .setPosition(
          along ? door.x - DOOR_WIDTH / 2 + 0.07 : door.x,
          y0,
          along ? door.z : door.z + DOOR_WIDTH / 2 - 0.07,
        );
      doors.push({ id: door.id, index: doors.length, angle: 0, base });
      for (const side of [-1, 1])
        signs.push({
          text: door.label,
          x: door.x + (along ? 0 : side * (WALL_THICKNESS / 2 + 0.015)),
          y: y0 + DOOR_HEIGHT + 0.27,
          z: door.z + (along ? side * (WALL_THICKNESS / 2 + 0.015) : 0),
          ry: along ? (side > 0 ? 0 : Math.PI) : (side * Math.PI) / 2,
          tone: 'plaque',
        });
    }
    let leaves: THREE.InstancedMesh | null = null;
    if (doors.length > 0) {
      leaves = new THREE.InstancedMesh(this.leaf, materials.surface('oak'), doors.length);
      for (const door of doors) leaves.setMatrixAt(door.index, door.base);
      leaves.castShadow = options.shadows;
      leaves.receiveShadow = true;
      leaves.frustumCulled = false;
      trash.push(leaves);
      group.add(leaves);
    }
    if (!metal.empty) add(metal.build(), materials.main, true);
    if (!small.empty) add(small.build(), materials.main, false);
    if (signs.length > 0) {
      const made = signMesh(signs);
      trash.push(made);
      group.add(made.mesh);
    }
    const models = this.furnish(floor, group, trash);
    let lift: LiftDoors | null = null;
    if (shaft) {
      const half = new GeoBuilder()
        .box(LIFT_WIDTH / 2, LIFT_HEIGHT, 0.035, '#aab0b3')
        .box(0.012, LIFT_HEIGHT, 0.038, '#6b7175', { x: LIFT_WIDTH / 4 - 0.006 })
        .build();
      lift = {
        leaves: [add(half, materials.main, true), add(half, materials.main, true)],
        base: shaft,
        open: 0,
      };
      lift.leaves[1].userData.flip = true;
      place(lift);
    }
    const map = mapLight(interior, floor, lamps, windows, (x, z) =>
      ceilingOf(interior, roomAt(interior, floor, x, z)),
    );
    const light = lightTexture(map);
    trash.push(light);
    return {
      light: () => lightRooms(map, light, y0, interior.floorHeight),
      group,
      doors,
      leaves,
      models,
      lift,
      dispose: () => {
        trash.forEach((item) => item.dispose());
        group.removeFromParent();
      },
    };
  }

  /** Copies of one piece share a draw call, however many rooms they are spread over. */
  private furnish(
    floor: number,
    group: THREE.Group,
    trash: { dispose: () => void }[],
  ): FurnitureSet[] {
    const { interior } = this;
    const { materials, furniture } = this.assets;
    const { shadows } = this.options;
    const models: FurnitureSet[] = [];
    const spread = (name: string, matrices: readonly THREE.Matrix4[]): void => {
      const levels = [0, 1].map((level) =>
        (furniture.get(`${name}_LOD${level}`) ?? []).map((source) => {
          const mesh = new THREE.InstancedMesh(source.geometry, source.material, matrices.length);
          mesh.userData.local = source.matrixWorld;
          mesh.castShadow = shadows && level === 0;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.count = 0;
          trash.push(mesh);
          group.add(mesh);
          return mesh;
        }),
      );
      models.push({
        levels,
        pieces: matrices.map((matrix) => ({
          x: matrix.elements[12],
          z: matrix.elements[14],
          matrix,
        })),
      });
    };
    const scanned = new Map<string, THREE.Matrix4[]>();
    const drawn = new Map<string, { kind: DrawnKind; variant: number; list: THREE.Matrix4[] }>();
    const screens = new ScreenWall();
    for (const piece of interior.furniture) {
      if (piece.floor !== floor) continue;
      const matrix = new THREE.Matrix4()
        .makeRotationY((piece.turn * Math.PI) / 2)
        .setPosition(piece.x, piece.y + (LIFTED[piece.kind] ?? 0), piece.z);
      (SCREENS[piece.kind] ?? []).forEach((screen, i) =>
        screens.add(screen, matrix, `${interior.building}:${piece.x}:${piece.z}:${i}`),
      );
      const look = modelFor(piece, roomAt(interior, floor, piece.x, piece.z), interior.building);
      if ('model' in look) {
        const list = scanned.get(look.model) ?? [];
        list.push(matrix);
        scanned.set(look.model, list);
        continue;
      }
      const variant = variantOf(piece.kind, piece.x, piece.z);
      const key = `${look.drawn}:${variant}`;
      const set = drawn.get(key) ?? { kind: look.drawn, variant, list: [] };
      set.list.push(matrix);
      drawn.set(key, set);
    }
    for (const [model, matrices] of scanned) spread(model, matrices);
    for (const [model, matrices] of decorate(interior, floor, variantOf)) spread(model, matrices);
    for (const [key, { kind, variant, list }] of drawn) {
      let made = this.pieces.get(key);
      if (made === undefined) {
        made = drawPiece(kind, this.accent, variant);
        this.pieces.set(key, made);
      }
      for (const [channel, geometry] of made ?? []) {
        const material =
          channel === 'bright'
            ? this.bright
            : channel === 'main'
              ? materials.main
              : materials.surface(channel);
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
        mesh.castShadow = shadows && channel !== 'bright';
        mesh.receiveShadow = true;
        trash.push(mesh);
        group.add(mesh);
      }
    }
    // What people have left on the tables.
    for (const [thing, spots] of scatter(this.interior, floor)) {
      if (thing === 'laptop')
        spots.forEach(({ matrix }) =>
          screens.add(LAPTOP, matrix, `${matrix.elements[12]}:${matrix.elements[14]}`),
        );
      const { main, bright } = drawThing(thing);
      for (const [geometry, material] of [
        [main, materials.main],
        [bright, this.bright],
      ] as const) {
        if (!geometry) continue;
        const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
        spots.forEach(({ matrix, color }, i) => {
          mesh.setMatrixAt(i, matrix);
          if (geometry === main) mesh.setColorAt(i, color);
        });
        mesh.receiveShadow = true;
        trash.push(mesh, geometry);
        group.add(mesh);
      }
    }
    if (!screens.empty) {
      const geometry = screens.build();
      trash.push(geometry);
      group.add(new THREE.Mesh(geometry, screenMaterial()));
    }
    return models;
  }

  dispose(): void {
    leaveRooms();
    for (const view of this.floors.values()) view.dispose();
    this.floors.clear();
    for (const drawn of this.pieces.values())
      for (const geometry of drawn?.values() ?? []) geometry.dispose();
    this.leaf.dispose();
    this.bright.dispose();
    this.pane.dispose();
    this.group.removeFromParent();
  }
}

const scratch = new THREE.Matrix4();
/** Pieces that come in more than one arrangement. */
const VARIED: Partial<Record<Furniture['kind'], number>> = {
  bookshelf: 3,
  easel: 3,
  painting: 14,
  whiteboard: 3,
  workbench: 4,
  'lab-bench': 3,
  plinth: 4,
  bed: 3,
  beanbag: 3,
  'computer-desk': 3,
  'book-table': 2,
  'notice-board': 3,
};

const variantOf = (kind: Furniture['kind'], x: number, z: number): number =>
  hashString(`${x}:${z}`) % (VARIED[kind] ?? 1);

/** Pictures hang at eye level. */
const LIFTED: Partial<Record<Furniture['kind'], number>> = { painting: 1.15 };

const LIFT_WIDTH = 1.16;
/** Seconds that the doors stay open. */
const LIFT_WAIT = 3;
const LIFT_HEIGHT = 2.26;

function place({ leaves, base, open }: LiftDoors): void {
  leaves.forEach((leaf, i) => {
    const side = i === 0 ? -1 : 1;
    leaf.matrix
      .makeRotationY(leaf.userData.flip ? Math.PI : 0)
      .setPosition(side * (LIFT_WIDTH / 4 + (open * LIFT_WIDTH) / 2), 0, -0.05)
      .premultiply(base);
    leaf.matrixWorldNeedsUpdate = true;
  });
}

function slide(lift: LiftDoors, open: boolean, dt: number): void {
  const goal = open ? 0.8 : 0;
  if (Math.abs(goal - lift.open) < 0.002) return;
  lift.open += (goal - lift.open) * Math.min(1, dt * 4);
  place(lift);
}

function doorLeaf(): THREE.BufferGeometry {
  const width = DOOR_WIDTH - 0.14;
  const leaf = new GeoBuilder();
  const wood = '#d8b489';
  leaf
    .box(width, 1.05, 0.045, wood, { x: width / 2 })
    .box(width, 0.42, 0.045, wood, { x: width / 2, y: 1.94 })
    .box(0.76, 0.89, 0.045, wood, { x: 0.38, y: 1.05 })
    .box(width - 0.96, 0.89, 0.045, wood, { x: (0.96 + width) / 2, y: 1.05 })
    .box(0.2, 0.89, 0.012, '#33424a', { x: 0.86, y: 1.05 });
  for (const z of [-0.055, 0.055])
    leaf
      .box(0.05, 0.2, 0.02, '#9fa5a8', { x: width - 0.09, y: 0.94, z: z * 0.6 })
      .box(0.14, 0.022, 0.022, '#9fa5a8', { x: width - 0.14, y: 1.02, z });
  return leaf.build();
}

const clip = (a: Bounds, b: Bounds): Bounds | null => {
  const area = {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minZ: Math.max(a.minZ, b.minZ),
    maxZ: Math.min(a.maxZ, b.maxZ),
  };
  return area.maxX - area.minX > 0.01 && area.maxZ - area.minZ > 0.01 ? area : null;
};

/** Level rectangle facing up or down. */
function sheet(
  parts: MesherSet<Channel>,
  channel: Channel,
  { minX, maxX, minZ, maxZ }: Bounds,
  y: number,
  up: boolean,
  tint: THREE.Color,
): void {
  parts.on(channel).polygon(
    [
      [minX, y, minZ],
      [maxX, y, minZ],
      [maxX, y, maxZ],
      [minX, y, maxZ],
    ],
    up ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3],
    [0, up ? 1 : -1, 0],
    tint,
  );
}

/** One raised row of a lecture hall: carpet on top, oak in front, and a light strip on the edge. */
function tier(
  parts: MesherSet<Channel>,
  { rooms }: Interior,
  { minX, maxX, minZ, maxZ, height, floor }: Riser,
  y0: number,
): void {
  const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const room = rooms.find(
    ({ rect, floor: on }) =>
      on === floor && x > rect.minX && x < rect.maxX && z > rect.minZ && z < rect.maxZ,
  );
  const { surface, tint } = FLOORS[room?.finish ?? 'carpet'];
  sheet(parts, surface, { minX, maxX, minZ, maxZ }, y0 + height, true, tone(tint));
  const size = [maxX - minX, maxZ - minZ] as const;
  parts.on('oak').box([x, y0, z], [size[0], height - 0.004, size[1]], 0, tone('#c9b79c'));
  parts
    .on('bright')
    .box(
      [x, y0 + height - 0.045, z],
      [size[0] + 0.012, 0.014, size[1] + 0.012],
      0,
      tone('#ffd9a0'),
    );
}

function drawFloors(
  interior: Interior,
  floor: number,
  y0: number,
  parts: MesherSet<Channel>,
  metal: GeoBuilder,
  lamps: Lamp[],
): void {
  const { core, floors, floorHeight } = interior;
  const wide = { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4 };
  const below = floor > 0 && core ? slabs(wide, core.stairs) : [wide];
  const above = floor < floors - 1 && core ? slabs(wide, core.stairs) : [wide];
  for (const room of interior.rooms) {
    if (room.floor !== floor) continue;
    const { surface, tint } = FLOORS[room.finish];
    const colour = tone(tint);
    const top = y0 + ceilingOf(interior, room);
    const bare = isBare(interior, room);
    const hall = !bare && top - y0 > CEILING;
    for (const patch of room.patches) {
      for (const piece of below) {
        const area = clip(patch, piece);
        if (area) pave(parts, interior, room, surface, area, y0, colour);
      }
      for (const piece of above) {
        const area = clip(patch, piece);
        if (area)
          sheet(
            parts,
            hall ? 'metal' : bare ? 'floor-concrete' : 'ceiling',
            area,
            top,
            false,
            hall ? ALUMINIUM : bare ? tone('#a3a4a2') : WHITE,
          );
      }
      if (!bare)
        lights(
          parts,
          core && floor < floors - 1 ? core.stairs : null,
          patch,
          top,
          hall ? 'hall' : LINEAR.has(room.kind) ? 'linear' : 'panel',
          (x, z) => lamps.push({ x, z, height: top - y0, power: 1 }),
        );
      if (BAFFLED.has(room.kind) && !hall)
        baffles(parts, core && floor < floors - 1 ? core.stairs : null, patch, top, interior);
    }
    if (bare) services(parts, metal, interior, room, y0, lamps);
    if (hall) trusses(parts, room, top);
    if (room.kind === 'court' || room.kind === 'arena') courtLines(parts, room, y0);
  }
  for (const riser of interior.risers) if (riser.floor === floor) tier(parts, interior, riser, y0);
  const hole = core?.stairs;
  if (!hole) return;
  // The thickness of the floor shows around the stairwell.
  const rim = (low: number, high: number): void => {
    const { minX, maxX, minZ, maxZ } = hole;
    const side = parts.on('main');
    side.quad([minX, low, minZ], [maxX, low, minZ], [maxX, high, minZ], [minX, high, minZ], PAINT);
    side.quad([maxX, low, maxZ], [minX, low, maxZ], [minX, high, maxZ], [maxX, high, maxZ], PAINT);
    side.quad([minX, low, maxZ], [minX, low, minZ], [minX, high, minZ], [minX, high, maxZ], PAINT);
    side.quad([maxX, low, minZ], [maxX, low, maxZ], [maxX, high, maxZ], [maxX, high, minZ], PAINT);
  };
  if (floor < floors - 1) rim(y0 + CEILING, y0 + floorHeight);
}

/** Carpet tiles in the colours of the building, and a darker edge along halls of stone. */
function pave(
  parts: MesherSet<Channel>,
  interior: Interior,
  room: Room,
  surface: SurfaceName,
  area: Bounds,
  y0: number,
  colour: THREE.Color,
): void {
  const carpet = room.finish === 'carpet';
  if (!carpet && !(room.finish === 'tile' && LINEAR.has(room.kind)))
    return sheet(parts, surface, area, y0, true, colour);
  const seed = hashString(`floor:${interior.building}`);
  const pattern = seed % 3;
  const [field, accent] = CARPETS[seed % CARPETS.length];
  const edge = (x: number, z: number): boolean =>
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) => roomAt(interior, room.floor, x + dx, z + dz) !== room);
  const tint = new THREE.Color();
  for (let x = Math.floor(area.minX); x < area.maxX; x += 1)
    for (let z = Math.floor(area.minZ); z < area.maxZ; z += 1) {
      const cell = clip(area, { minX: x, maxX: x + 1, minZ: z, maxZ: z + 1 });
      if (!cell) continue;
      const roll = (hashString(`${x}:${z}`) % 100) / 100;
      if (carpet) {
        const special =
          pattern === 0
            ? roll < 0.12
            : pattern === 1
              ? (((x + z) % 5) + 5) % 5 === 0
              : ((x % 6) + 6) % 6 === 0 && roll < 0.7;
        tint.copy(special ? accent : field).multiplyScalar(0.93 + roll * 0.14);
      } else tint.copy(colour);
      if (edge(x + 0.5, z + 0.5)) tint.multiplyScalar(carpet ? 0.88 : 0.82);
      sheet(parts, surface, cell, y0, true, tint);
    }
}

/** Felt fins that hang in groups under the ceiling and swallow the noise of a big room. */
function baffles(
  parts: MesherSet<Channel>,
  hole: Bounds | null,
  { minX, maxX, minZ, maxZ }: Bounds,
  top: number,
  interior: Interior,
): void {
  const [w, d] = [maxX - minX, maxZ - minZ];
  if (Math.min(w, d) < 5) return;
  const [columns, rows] = [Math.floor(w / 5), Math.floor(d / 5)];
  const felt = [tone(schemeOf(interior).accents[0]), tone('#8d9093')];
  for (let c = 0; c < columns; c += 1)
    for (let r = 0; r < rows; r += 1) {
      const [x, z] = [minX + ((c + 0.5) / columns) * w, minZ + ((r + 0.5) / rows) * d];
      if (hole && x > hole.minX - 3 && x < hole.maxX + 3 && z > hole.minZ - 3 && z < hole.maxZ + 3)
        continue;
      for (let i = 0; i < 5; i += 1)
        parts
          .on('main')
          .box([x + (i - 2) * 0.42, top - 0.34, z], [0.045, 0.26, 2.3], 0, felt[(c + r) % 2], {
            bottom: true,
          });
    }
}

function lights(
  parts: MesherSet<Channel>,
  hole: Bounds | null,
  { minX, maxX, minZ, maxZ }: Bounds,
  top: number,
  style: 'hall' | 'linear' | 'panel',
  lit: (x: number, z: number) => void,
): void {
  const [w, d] = [maxX - minX, maxZ - minZ];
  if (w < 1.9 || d < 1.9) return;
  const hall = style === 'hall';
  const step = hall ? 5.5 : 2.9;
  const columns = Math.max(1, Math.round(w / step));
  const rows = Math.max(1, Math.round(d / step));
  // Lines of light run the long way, so that a corridor pulls the eye along.
  const [long, wide] = hall
    ? [1.3, 1.3]
    : style === 'panel'
      ? [1.2, 0.58]
      : w >= d
        ? [w / columns - 0.35, 0.11]
        : [0.11, d / rows - 0.35];
  const drop = hall ? 1.3 : 0.012;
  for (let c = 0; c < columns; c += 1)
    for (let r = 0; r < rows; r += 1) {
      const x = minX + ((c + 0.5) / columns) * w;
      const z = minZ + ((r + 0.5) / rows) * d;
      if (
        hole &&
        x > hole.minX - 0.8 &&
        x < hole.maxX + 0.8 &&
        z > hole.minZ - 0.8 &&
        z < hole.maxZ + 0.8
      )
        continue;
      const area = {
        minX: x - long / 2,
        maxX: x + long / 2,
        minZ: z - wide / 2,
        maxZ: z + wide / 2,
      };
      lit(x, z);
      sheet(parts, 'bright', area, top - drop, false, PANEL_LIGHT);
      if (hall) parts.on('main').box([x, top - drop + 0.004, z], [long, 0.12, wide], 0, FRAME, {});
    }
}

/** Ducts, pipes, and hanging lamps under a bare ceiling, and the edge towards lower ceilings. */
function services(
  parts: MesherSet<Channel>,
  metal: GeoBuilder,
  interior: Interior,
  room: Room,
  y0: number,
  lamps: Lamp[],
): void {
  const inside = (x: number, z: number): boolean => roomAt(interior, room.floor, x, z) === room;
  const top = y0 + BARE_CEILING;
  const low = y0 + CEILING;
  const wall = parts.on('plaster');
  for (const { minX, maxX, minZ, maxZ } of room.patches) {
    const edge = (x0: number, z0: number, x1: number, z1: number, ox: number, oz: number): void => {
      const run = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(1, Math.round(run));
      for (let i = 0; i < count; i += 1) {
        const at = (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
        const [mx, mz] = at((i + 0.5) / count);
        if (inside(mx + ox * 0.3, mz + oz * 0.3)) continue;
        const [ax, az] = at(i / count);
        const [bx, bz] = at((i + 1) / count);
        wall.quad([ax, low, az], [bx, low, bz], [bx, top, bz], [ax, top, az], PAINT);
      }
    };
    edge(minX, minZ, maxX, minZ, 0, -1);
    edge(maxX, minZ, maxX, maxZ, 1, 0);
    edge(maxX, maxZ, minX, maxZ, 0, 1);
    edge(minX, maxZ, minX, minZ, -1, 0);
  }
  const { minX, maxX, minZ, maxZ } = room.rect;
  const [w, d] = [maxX - minX, maxZ - minZ];
  if (w < 3 || d < 3) return;
  const alongX = w >= d;
  const [run, across] = alongX ? [w, d] : [d, w];
  const steel = '#b4b9bb';
  metal.at((minX + maxX) / 2, y0, (minZ + maxZ) / 2, alongX ? 0 : Math.PI / 2, () => {
    // One duct down the room, with a grille every few metres, and thin pipes beside it.
    const z = across * 0.27;
    metal.cylinder(
      0.2,
      0.2,
      run - 0.6,
      steel,
      { x: run / 2 - 0.3, y: 3.58, z, rz: Math.PI / 2 },
      16,
    );
    for (let x = -run / 2 + 1.6; x < run / 2 - 0.8; x += 3.2)
      metal
        .cylinder(0.215, 0.215, 0.05, '#8d9396', { x, y: 3.58, z, rz: Math.PI / 2 }, 16)
        .box(0.6, 0.03, 0.18, '#7d8386', { x: x + 1.2, y: 3.37, z });
    for (const [offset, tint] of [
      [0.42, '#a5483a'],
      [0.54, '#8d9396'],
    ] as const)
      metal.cylinder(
        0.028,
        0.028,
        run - 0.3,
        tint,
        { x: run / 2 - 0.15, y: 3.74, z: z - offset, rz: Math.PI / 2 },
        8,
      );
    const columns = Math.max(1, Math.round(run / 2.6));
    const rows = Math.max(1, Math.round(across / 2.9));
    const homely = room.kind !== 'studio' && room.kind !== 'workshop';
    for (let c = 0; c < columns; c += 1)
      for (let r = 0; r < rows; r += 1) {
        const x = ((c + 0.5) / columns - 0.5) * run;
        const at = ((r + 0.5) / rows - 0.5) * across;
        const [px, pz] = alongX ? [x, at] : [at, -x];
        const spot: V3 = [(minX + maxX) / 2 + px, 0, (minZ + maxZ) / 2 + pz];
        lamps.push({ x: spot[0], z: spot[2], height: 2.7, power: 1 });
        if (homely) {
          metal
            .cylinder(0.006, 0.006, 0.95, '#1d2022', { x, y: 2.92, z: at }, 5)
            .cylinder(0.05, 0.24, 0.2, '#2b3034', { x, y: 2.72, z: at }, 20);
          parts
            .on('bright')
            .box([spot[0], y0 + 2.716, spot[2]], [0.2, 0.02, 0.2], Math.PI / 4, tone('#ffe2ae'));
        } else {
          for (const end of [-0.6, 0.6])
            metal.cylinder(0.005, 0.005, 0.7, '#1d2022', { x: x + end, y: 3.17, z: at }, 5);
          metal.box(1.5, 0.07, 0.12, '#2b3034', { x, y: 3.1, z: at });
          const [lx, lz] = alongX ? [1.44, 0.09] : [0.09, 1.44];
          parts.on('bright').box([spot[0], y0 + 3.085, spot[2]], [lx, 0.02, lz], 0, PANEL_LIGHT);
        }
      }
  });
}

/** Steel joists under the roof of a hall. */
function trusses(parts: MesherSet<Channel>, room: Room, top: number): void {
  const { minX, maxX, minZ, maxZ } = room.rect;
  const steel = parts.on('main');
  const alongX = maxX - minX < maxZ - minZ;
  const [from, to] = alongX ? [minZ, maxZ] : [minX, maxX];
  const span = alongX ? maxX - minX : maxZ - minZ;
  const middle = alongX ? (minX + maxX) / 2 : (minZ + maxZ) / 2;
  const tint = tone('#c4c7c6');
  for (let at = from + 2.5; at < to - 1; at += 5) {
    const box = (offset: number, y: number, length: number, h: number): void =>
      steel.box(
        alongX ? [middle + offset, y, at] : [at, y, middle + offset],
        alongX ? [length, h, 0.12] : [0.12, h, length],
        0,
        tint,
        { bottom: true },
      );
    box(0, top - 0.14, span, 0.12);
    box(0, top - 0.95, span, 0.1);
    for (let s = -span / 2 + 0.6; s < span / 2; s += 1.4) box(s, top - 0.9, 0.06, 0.8);
  }
}

function courtLines(parts: MesherSet<Channel>, room: Room, y0: number): void {
  const across = room.front % 2 === 0;
  const { minX, maxX, minZ, maxZ } = room.rect;
  const [length, depth] = across ? [maxX - minX, maxZ - minZ] : [maxZ - minZ, maxX - minX];
  const reach = Math.min(length / 2 - (room.kind === 'arena' ? 4 : 1), 14) - 0.2;
  const half = Math.min(7.5, depth / 2 - 1);
  const [cx, cz] = room.center;
  const line = tone('#f4f2ec');
  const paint = parts.on('main');
  const strip = (u0: number, v0: number, u1: number, v1: number, w = 0.05): void => {
    const run = Math.hypot(u1 - u0, v1 - v0) || 1;
    const [nu, nv] = [(-(v1 - v0) / run) * (w / 2), ((u1 - u0) / run) * (w / 2)];
    const at = (u: number, v: number): V3 =>
      across ? [cx + u, y0 + 0.008, cz + v] : [cx + v, y0 + 0.008, cz - u];
    paint.quad(
      at(u0 + nu, v0 + nv),
      at(u1 + nu, v1 + nv),
      at(u1 - nu, v1 - nv),
      at(u0 - nu, v0 - nv),
      line,
    );
  };
  const arc = (u: number, v: number, r: number, from: number, to: number): void => {
    const steps = Math.max(8, Math.round(Math.abs(to - from) * 9));
    for (let i = 0; i < steps; i += 1) {
      const a = from + ((to - from) * i) / steps;
      const b = from + ((to - from) * (i + 1)) / steps;
      strip(u + Math.cos(a) * r, v + Math.sin(a) * r, u + Math.cos(b) * r, v + Math.sin(b) * r);
    }
  };
  for (const v of [-half, half]) strip(-reach, v, reach, v);
  for (const u of [-reach, 0, reach]) strip(u, -half, u, half);
  arc(0, 0, 1.8, 0, Math.PI * 2);
  for (const side of [-1, 1]) {
    const end = side * reach;
    for (const v of [-2.45, 2.45]) strip(end, v, end - side * 5.8, v);
    strip(end - side * 5.8, -2.45, end - side * 5.8, 2.45);
    arc(end - side * 5.8, 0, 1.8, 0, Math.PI * 2);
    const turn = side > 0 ? Math.PI : 0;
    const spread = Math.min(1.35, Math.asin(Math.min(1, (half - 0.6) / 6.75)));
    arc(end - side * 1.58, 0, 6.75, turn - spread, turn + spread);
  }
}

interface Stretch {
  from: number;
  to: number;
  glass: boolean;
}

/** Cuts a wall into solid stretches and stretches of glass. Collision is the same for both. */
function stretches(
  interior: Interior,
  floor: number,
  alongX: boolean,
  start: number,
  end: number,
  line: number,
): Stretch[] {
  const solid = [{ from: start, to: end, glass: false }];
  const modern = interior.style === 'glass' || interior.style === 'brick-glass';
  if (!modern && hashString(`glass:${interior.building}`) % 2) return solid;
  const spot = (s: number, d: number): [number, number] => (alongX ? [s, line + d] : [line + d, s]);
  const clear = (s: number): boolean => {
    const [one, two] = [-0.5, 0.5].map((d) => roomAt(interior, floor, ...spot(s, d)));
    const [way, room] = one && PASSED.has(one.kind) ? [one, two] : [two, one];
    if (!way || !room || room.locked || !PASSED.has(way.kind) || !SHOWN.has(room.kind))
      return false;
    const [x, z] = spot(s, 0);
    if (
      interior.doors.some(
        (door) => door.floor === floor && Math.hypot(door.x - x, door.z - z) < DOOR_WIDTH / 2 + 1,
      )
    )
      return false;
    // Nothing hangs on glass, and nobody wants to see the back of a bookcase.
    return !interior.furniture.some((piece) => {
      const { width, depth, height } = furnitureSpec(piece.kind);
      if (piece.floor !== floor || height < 1.15 || piece.kind === 'plant') return false;
      const [w, d] = piece.turn % 2 === 0 ? [width, depth] : [depth, width];
      return Math.abs(piece.x - x) < w / 2 + 0.6 && Math.abs(piece.z - z) < d / 2 + 0.6;
    });
  };
  const count = Math.round(end - start);
  if (count < 2) return solid;
  const step = (end - start) / count;
  const result: Stretch[] = [];
  for (let i = 0; i < count; i += 1) {
    const [from, to] = [start + i * step, start + (i + 1) * step];
    const glass = clear((from + to) / 2);
    const last = result.at(-1);
    if (last && last.glass === glass) last.to = to;
    else result.push({ from, to, glass });
  }
  return result.length === 1 && !result[0].glass
    ? solid
    : result.map((each) => ({ ...each, glass: each.glass && each.to - each.from > 1.5 }));
}

function drawPartitions(
  interior: Interior,
  floor: number,
  y0: number,
  parts: MesherSet<Channel>,
): void {
  // Above a hung ceiling nobody sees them, next to a bare one they have to reach it.
  const h = interior.floorHeight > 4 ? interior.floorHeight : BARE_CEILING;
  const wall = parts.on('plaster');
  const base = parts.on('main');
  /** Paints one side of a partition, in stretches that belong to one room. */
  const face = (
    alongX: boolean,
    from: number,
    to: number,
    at: number,
    side: 1 | -1,
    foot: number,
  ): void => {
    const steps = Math.max(1, Math.round(to - from));
    const spot = (i: number): number => from + ((to - from) * i) / steps;
    const finishAt = (i: number): WallFinish => {
      const s = spot(i + 0.5);
      const [x, z] = alongX ? [s, at + side * 0.5] : [at + side * 0.5, s];
      return finishOf(
        interior,
        roomAt(interior, floor, x, z),
        alongX ? 0 : side,
        alongX ? side : 0,
      );
    };
    const d = at + side * (WALL_THICKNESS / 2 + 0.002);
    for (let i = 0; i < steps;) {
      const finish = finishAt(i);
      let end = i + 1;
      while (end < steps && finishAt(end) === finish) end += 1;
      const [s0, s1] = [spot(i), spot(end)];
      const corner = (s: number, y: number): V3 => (alongX ? [s, y0 + y, d] : [d, y0 + y, s]);
      const [a, b] = alongX === side > 0 ? [s0, s1] : [s1, s0];
      for (const { surface, tint, low, high } of finish) {
        const [bottom, top] = [Math.max(low, foot), Math.min(h, high)];
        if (top - bottom < 0.01) continue;
        parts
          .on(surface)
          .quad(corner(a, bottom), corner(b, bottom), corner(b, top), corner(a, top), tint, [
            a,
            bottom,
          ]);
      }
      i = end;
    }
  };
  for (const { x1, z1, x2, z2, floor: level } of interior.walls) {
    if (level !== floor) continue;
    const alongX = z1 === z2;
    const line = alongX ? z1 : x1;
    const [start, end] = alongX
      ? [Math.min(x1, x2), Math.max(x1, x2)]
      : [Math.min(z1, z2), Math.max(z1, z2)];
    for (const { from, to, glass } of stretches(interior, floor, alongX, start, end, line)) {
      const slab = (
        on: Mesher,
        s0: number,
        s1: number,
        low: number,
        high: number,
        thick: number,
        tint: THREE.Color,
      ): void =>
        on.box(
          alongX ? [(s0 + s1) / 2, y0 + low, line] : [line, y0 + low, (s0 + s1) / 2],
          alongX ? [s1 - s0, high - low, thick] : [thick, high - low, s1 - s0],
          0,
          tint,
          { bottom: low > 0 },
        );
      slab(wall, from, to, glass ? GLASS_TOP : 0, h, WALL_THICKNESS, PAINT);
      for (const side of [-1, 1] as const)
        face(alongX, from, to, line, side, glass ? GLASS_TOP : 0);
      if (!glass) {
        slab(base, from, to, 0, 0.1, WALL_THICKNESS + 0.024, BASE);
        continue;
      }
      slab(base, from, to, 0, 0.09, 0.07, FRAME);
      slab(base, from, to, GLASS_TOP - 0.06, GLASS_TOP, 0.09, FRAME);
      const bays = Math.max(1, Math.round((to - from) / 1.25));
      for (let i = 0; i <= bays; i += 1) {
        const s = from + 0.025 + ((to - from - 0.05) * i) / bays;
        slab(base, s - 0.025, s + 0.025, 0.09, GLASS_TOP - 0.06, 0.07, FRAME);
      }
      const at = (s: number, y: number): V3 => (alongX ? [s, y0 + y, line] : [line, y0 + y, s]);
      parts.on('pane').quad(at(from, 0.09), at(to, 0.09), at(to, 2.44), at(from, 2.44), WHITE);
      // Dots at eye level keep people from walking into the glass.
      for (let s = from + 0.12; s < to - 0.08; s += 0.16)
        slab(base, s - 0.02, s + 0.02, 1.48, 1.52, 0.012, WHITE);
    }
  }
  for (const door of interior.doors) {
    if (door.floor !== floor) continue;
    wall.box(
      [door.x, y0 + DOOR_HEIGHT + 0.06, door.z],
      door.axis === 'x'
        ? [DOOR_WIDTH, h - DOOR_HEIGHT - 0.06, WALL_THICKNESS]
        : [WALL_THICKNESS, h - DOOR_HEIGHT - 0.06, DOOR_WIDTH],
      0,
      PAINT,
      { bottom: true },
    );
  }
}

/** Outer walls follow the mapped outline, with a window in each stretch between partitions. */
function drawOuterWalls(
  interior: Interior,
  floor: number,
  y0: number,
  parts: MesherSet<Channel>,
  signs: Sign[],
  windows: Daylight[],
): void {
  const { ring, floorHeight, style } = interior;
  const inward = signedArea(ring) > 0 ? -1 : 1;
  const tall = floorHeight > 4;
  const glassy = style === 'glass' || style === 'brick-glass';
  const homely = interior.program === 'residence';
  const wall = parts.on('plaster');
  const trim = parts.on('main');
  const view = parts.on('view');
  const ends = interior.walls
    .filter((segment) => segment.floor === floor)
    .flatMap(({ x1, z1, x2, z2 }): Point[] => [
      [x1, z1],
      [x2, z2],
    ]);
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.05) continue;
    // Run each edge so that its inside is on the viewer's side, left to right.
    const [ox, oz, ex, ez] = inward > 0 ? [bx, bz, ax, az] : [ax, az, bx, bz];
    const [ux, uz] = [(ex - ox) / length, (ez - oz) / length];
    const [nx, nz] = [-uz, ux];
    /** `s` along the wall, `y` up, `d` into the room. */
    const at = (s: number, y: number, d: number): V3 => [
      ox + ux * s + nx * d,
      y0 + y,
      oz + uz * s + nz * d,
    ];
    const panel = (s0: number, s1: number, low: number, high: number): void => {
      if (s1 - s0 < 0.005) return;
      const [x, , z] = at((s0 + s1) / 2, 0, 0.8);
      for (const band of finishOf(interior, roomAt(interior, floor, x, z), nx, nz)) {
        const [y, top] = [Math.max(low, band.low), Math.min(high, band.high)];
        if (top - y > 0.005)
          parts
            .on(band.surface)
            .quad(
              at(s0, y, 0.05),
              at(s1, y, 0.05),
              at(s1, top, 0.05),
              at(s0, top, 0.05),
              band.tint,
              [s0, y],
            );
      }
    };
    const opening = (s0: number, s1: number, low: number, high: number, bars: number): void => {
      const [wx, , wz] = at((s0 + s1) / 2, 0, 0);
      windows.push({ x: wx, z: wz, nx, nz, area: (s1 - s0) * (high - low) });
      const deep = -0.16;
      const face = 0.05;
      wall.quad(
        at(s0, low, face),
        at(s0, low, deep),
        at(s0, high, deep),
        at(s0, high, face),
        PAINT,
      );
      wall.quad(
        at(s1, low, deep),
        at(s1, low, face),
        at(s1, high, face),
        at(s1, high, deep),
        PAINT,
      );
      wall.quad(
        at(s1, high, face),
        at(s0, high, face),
        at(s0, high, deep),
        at(s1, high, deep),
        PAINT,
      );
      trim.quad(
        at(s1, low, deep),
        at(s0, low, deep),
        at(s0, low, face + 0.03),
        at(s1, low, face + 0.03),
        WHITE,
      );
      view.quad(
        at(s0, low, deep),
        at(s1, low, deep),
        at(s1, high, deep),
        at(s0, high, deep),
        WHITE,
      );
      const bar = (a: number, b: number, c: number, d: number): void => {
        const f = deep + 0.04;
        trim.quad(at(a, c, f), at(b, c, f), at(b, d, f), at(a, d, f), glassy ? ALUMINIUM : FRAME);
        trim.quad(at(a, c, deep), at(a, c, f), at(a, d, f), at(a, d, deep), FRAME);
        trim.quad(at(b, c, f), at(b, c, deep), at(b, d, deep), at(b, d, f), FRAME);
      };
      for (let k = 0; k <= bars; k += 1) {
        const s = s0 + ((s1 - s0) * k) / bars;
        bar(Math.max(s0, s - 0.03), Math.min(s1, s + 0.03), low, high);
      }
      bar(s0, s1, low, low + 0.05);
      bar(s0, s1, high - 0.05, high);
    };
    const door = floor === 0 ? -ox * ux - oz * uz : NaN;
    const hasDoor = Math.abs(ox * nx + oz * nz) < 0.3 && door > 0.5 && door < length - 0.5;
    const height = tall ? floorHeight : BARE_CEILING;
    const cuts = [0, length];
    if (hasDoor) cuts.push(Math.max(0, door - 1.5), Math.min(length, door + 1.5));
    for (const [x, z] of ends) {
      const s = (x - ox) * ux + (z - oz) * uz;
      const d = (x - ox) * nx + (z - oz) * nz;
      if (Math.abs(d) < 1.1 && s > 0 && s < length) cuts.push(s);
    }
    cuts.sort((p, q) => p - q);
    // Boards, shelves, and other tall pieces stand against solid wall, never across a window.
    const tallAgainst = interior.furniture.flatMap((piece) => {
      const spec = furnitureSpec(piece.kind);
      if (piece.floor !== floor || spec.height < 1.8 || piece.kind === 'plant') return [];
      const s = (piece.x - ox) * ux + (piece.z - oz) * uz;
      const d = (piece.x - ox) * nx + (piece.z - oz) * nz;
      const [w, deep] = piece.turn % 2 === 0 ? [spec.width, spec.depth] : [spec.depth, spec.width];
      const along = (Math.abs(ux) * w + Math.abs(uz) * deep) / 2;
      const out = (Math.abs(nx) * w + Math.abs(nz) * deep) / 2;
      if (d < 0 || d - out > 0.5) return [];
      return [{ from: s - along, to: s + along, top: spec.height }];
    });
    for (let k = 0; k < cuts.length - 1; k += 1) {
      const [s0, s1] = [cuts[k], cuts[k + 1]];
      const span = s1 - s0;
      if (span < 0.005) continue;
      const mid = (s0 + s1) / 2;
      if (hasDoor && Math.abs(mid - door) < 1.5) {
        const [d0, d1] = [Math.max(s0, door - 1.2), Math.min(s1, door + 1.2)];
        panel(s0, d0, 0, height);
        panel(d1, s1, 0, height);
        panel(d0, d1, 2.75, height);
        opening(d0, d1, 0, 2.75, 2);
        for (const side of [-0.09, 0.09])
          trim.quad(
            at(door + side - 0.02, 0.85, -0.02),
            at(door + side + 0.02, 0.85, -0.02),
            at(door + side + 0.02, 1.35, -0.02),
            at(door + side - 0.02, 1.35, -0.02),
            ALUMINIUM,
          );
        const [x, y, z] = at(door, 2.95, 0.07);
        signs.push({ text: 'EXIT', x, y, z, ry: Math.atan2(nx, nz), tone: 'exit' });
        continue;
      }
      const [px, , pz] = at(mid, 0, 1);
      const room = roomAt(interior, floor, px, pz);
      const hall = room !== null && ceilingOf(interior, room) > 4;
      const [sill, head] = hall
        ? [floorHeight - 3.6, floorHeight - 1.6]
        : homely
          ? [0.9, 2.45]
          : glassy
            ? [0.35, 2.95]
            : [0.85, 2.8];
      const free = span - 0.7;
      const blind =
        room?.kind === 'restroom' || room?.kind === 'lockers' || room?.kind === 'theatre';
      if (free < 1 || blind) {
        panel(s0, s1, 0, height);
        continue;
      }
      const count = Math.max(1, Math.round(free / (homely ? 2.9 : 3.3)));
      const bay = span / count;
      const w = Math.min(homely ? 1.3 : glassy ? 2.9 : 2.3, bay - 0.6);
      for (let n = 0; n < count; n += 1) {
        const c = s0 + (n + 0.5) * bay;
        const behind = tallAgainst.some(
          (piece) => piece.to > c - w / 2 && piece.from < c + w / 2 && piece.top > sill + 0.3,
        );
        if (behind) {
          panel(c - bay / 2, c + bay / 2, 0, height);
          continue;
        }
        panel(c - bay / 2, c - w / 2, 0, height);
        panel(c + w / 2, c + bay / 2, 0, height);
        panel(c - w / 2, c + w / 2, 0, sill);
        panel(c - w / 2, c + w / 2, head, height);
        opening(c - w / 2, c + w / 2, sill, head, w > 1.7 ? 2 : 1);
      }
    }
    for (const [s0, s1] of hasDoor
      ? [
          [0, door - 1.2],
          [door + 1.2, length],
        ]
      : [[0, length]])
      if (s1 > s0)
        trim.quad(at(s0, 0, 0.065), at(s1, 0, 0.065), at(s1, 0.1, 0.065), at(s0, 0.1, 0.065), BASE);
  }
  if (floor === 0)
    sheet(
      parts,
      'main',
      { minX: -1.2, maxX: 1.2, minZ: -2, maxZ: -0.2 },
      y0 + 0.012,
      true,
      tone('#33363a'),
    );
}

function drawCore(
  { core, floors, floorHeight }: Interior,
  floor: number,
  y0: number,
  parts: MesherSet<Channel>,
  metal: GeoBuilder,
  signs: Sign[],
): THREE.Matrix4 | null {
  if (!core) return null;
  const { stairs, axis, lift, liftFront, liftFacing = 0 } = core;
  const alongX = axis === 'x';
  const run = alongX ? stairs.maxX - stairs.minX : stairs.maxZ - stairs.minZ;
  const wide = alongX ? stairs.maxZ - stairs.minZ : stairs.maxX - stairs.minX;
  const [cx, cz] = alongX
    ? [stairs.minX, (stairs.minZ + stairs.maxZ) / 2]
    : [(stairs.minX + stairs.maxX) / 2, stairs.minZ];
  const place = (draw: () => void): void => {
    metal.at(cx, y0, cz, alongX ? 0 : -Math.PI / 2, draw);
  };
  const steps = 24;
  const climbs = floor < floors - 1;
  const tread = '#b9b7b1';
  if (climbs)
    place(() => {
      for (let i = 0; i < steps; i += 1) {
        const top = ((i + 0.5) / steps) * floorHeight;
        const bottom = Math.max(0, top - 0.42);
        const x = ((i + 0.5) / steps) * run;
        metal
          .box(run / steps, top - bottom - 0.03, wide - 0.16, '#d9d7d1', { x, y: bottom })
          .box(run / steps + 0.03, 0.03, wide - 0.16, tread, { x: x - 0.015, y: top - 0.03 })
          .box(0.04, 0.032, wide - 0.16, '#55595d', { x: x - run / steps / 2, y: top - 0.031 });
      }
      const length = Math.hypot(run, floorHeight);
      const slope = Math.atan2(floorHeight, run);
      for (const z of [-wide / 2 + 0.05, wide / 2 - 0.05]) {
        for (const h of [0.5, 0.94])
          metal.box(length, h > 0.6 ? 0.05 : 0.02, h > 0.6 ? 0.06 : 0.02, '#4b5054', {
            x: run / 2,
            y: floorHeight / 2 + h,
            z,
            rz: slope,
          });
        for (let i = 0; i < 8; i += 1) {
          const x = ((i + 0.5) / 8) * run;
          metal.box(0.035, 0.96, 0.035, '#4b5054', { x, y: (x / run) * floorHeight, z });
        }
      }
    });
  if (floor > 0)
    place(() => {
      // Guard rail around the opening, clear where the flight from below arrives.
      const sides: [number, number, number, number][] = [
        [run / 2, -wide / 2 + 0.04, run, 0],
        [run / 2, wide / 2 - 0.04, run, 0],
      ];
      if (!climbs) sides.push([0.04, 0, wide, Math.PI / 2]);
      for (const [x, z, length, ry] of sides) {
        metal.box(length, 0.05, 0.06, '#4b5054', { x, z, y: 1.02, ry });
        metal.box(length, 0.03, 0.03, '#4b5054', { x, z, y: 0.1, ry });
        const count = Math.round(length / 0.14);
        for (let i = 0; i <= count; i += 1) {
          const s = (i / count - 0.5) * length;
          metal.box(0.014, 0.9, 0.014, '#4b5054', {
            x: x + (ry ? 0 : s),
            z: z + (ry ? s : 0),
            y: 0.12,
          });
        }
      }
    });
  if (floor === 0 && climbs)
    place(() => metal.box(0.08, floorHeight - 0.4, wide, '#e4e1da', { x: run - 0.04 }));
  if (!lift || !liftFront) return null;
  const [lx, lz] = [(lift.minX + lift.maxX) / 2, (lift.minZ + lift.maxZ) / 2];
  const [w, d] = [lift.maxX - lift.minX, lift.maxZ - lift.minZ];
  const [fx, fz] = [Math.sin(liftFacing), Math.cos(liftFacing)];
  const across = Math.abs(fx) > 0.5 ? d : w;
  const deep = Math.abs(fx) > 0.5 ? w : d;
  const out = deep / 2;
  /** A box in the frame of the lift: across, up, and in from its front. */
  const shaft = (
    channel: Channel,
    [x0, x1]: [number, number],
    [low, high]: [number, number],
    [near, far]: [number, number],
    tint: THREE.Color,
  ): void => {
    const [s, inward] = [(x0 + x1) / 2, out - (near + far) / 2];
    parts
      .on(channel)
      .box(
        [lx + fz * s + fx * inward, y0 + low, lz - fx * s + fz * inward],
        [x1 - x0, high - low, far - near],
        liftFacing,
        tint,
        { bottom: low > 0 },
      );
  };
  const [side, jamb] = [across / 2, LIFT_WIDTH / 2];
  shaft('plaster', [-side, -jamb], [0, floorHeight], [0, 0.14], PAINT);
  shaft('plaster', [jamb, side], [0, floorHeight], [0, 0.14], PAINT);
  shaft('plaster', [-jamb, jamb], [LIFT_HEIGHT, floorHeight], [0, 0.14], PAINT);
  shaft('plaster', [-side, 0.08 - side], [0, floorHeight], [0.14, deep], PAINT);
  shaft('plaster', [side - 0.08, side], [0, floorHeight], [0.14, deep], PAINT);
  shaft('plaster', [0.08 - side, side - 0.08], [0, floorHeight], [deep - 0.08, deep], PAINT);
  // The cabin: steel walls, a rail, a rubber floor, and a lit ceiling.
  const [left, right] = [0.12 - side, side - 0.12];
  const steel = tone('#a3a9ac');
  shaft('main', [left - 0.03, left], [0, 2.4], [0.16, deep - 0.1], steel);
  shaft('main', [right, right + 0.03], [0, 2.4], [0.16, deep - 0.1], steel);
  shaft('oak', [left, right], [0, 2.4], [deep - 0.13, deep - 0.1], tone('#d9c2a2'));
  shaft('main', [left, right], [0.9, 0.95], [deep - 0.2, deep - 0.16], ALUMINIUM);
  shaft('main', [left, right], [0, 0.008], [0.1, deep - 0.1], tone('#3a3e41'));
  shaft('bright', [left, right], [2.4, 2.42], [0.16, deep - 0.1], PANEL_LIGHT);
  metal.at(lx + fx * out, y0, lz + fz * out, liftFacing, () => {
    for (const x of [-jamb - 0.045, jamb + 0.045])
      metal.box(0.09, LIFT_HEIGHT + 0.09, 0.05, '#73797d', { x });
    metal
      .box(LIFT_WIDTH, 0.09, 0.05, '#73797d', { y: LIFT_HEIGHT })
      .box(0.09, 0.22, 0.02, '#d5d8d9', { x: 0.86, y: 1.02, z: 0.01 })
      .cylinder(0.022, 0.022, 0.02, '#f1e3b4', { x: 0.86, y: 1.16, z: 0.025, rx: Math.PI / 2 }, 12);
  });
  signs.push({
    text: `Floor ${floor + 1}`,
    x: lx + fx * (out + 0.02),
    y: y0 + 2.66,
    z: lz + fz * (out + 0.02),
    ry: liftFacing,
    tone: 'plaque',
  });
  // Which floor this is, and the ways the lift can go from here.
  signs.push({
    text: `${climbs ? '▲ ' : ''}${floor + 1}${floor > 0 ? ' ▼' : ''}`,
    x: lx + fx * (out + 0.05),
    y: y0 + 2.45,
    z: lz + fz * (out + 0.05),
    ry: liftFacing,
    tone: 'lift',
  });
  return new THREE.Matrix4()
    .makeRotationY(liftFacing)
    .setPosition(lx + fx * out, y0, lz + fz * out);
}

interface Sign {
  text: string;
  x: number;
  y: number;
  z: number;
  ry: number;
  tone: 'plaque' | 'exit' | 'lift';
}

/** All the lettering on a floor in one texture and one draw call. */
function signMesh(signs: Sign[]): { mesh: THREE.Mesh; dispose: () => void } {
  const labels = [...new Map(signs.map((sign) => [`${sign.tone}:${sign.text}`, sign])).entries()];
  const cell = { w: 512, h: 96 };
  const columns = labels.length > 20 ? 4 : 2;
  const rows = Math.ceil(labels.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cell.w;
  canvas.height = rows * cell.h;
  const ctx = canvas.getContext('2d');
  const slot = new Map<string, [number, number]>();
  labels.forEach(([key, sign], i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    slot.set(key, [column, row]);
    if (!ctx) return;
    const exit = sign.tone === 'exit';
    ctx.fillStyle = exit ? '#f7f4ee' : sign.tone === 'lift' ? '#0d0f10' : '#2b3036';
    ctx.fillRect(column * cell.w, row * cell.h, cell.w, cell.h);
    ctx.fillStyle = exit ? '#c02a1c' : sign.tone === 'lift' ? '#ffb347' : '#f3f2ee';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = exit ? 78 : 50;
    const font = (): string => `600 ${size}px "Bricolage Grotesque Variable", Arial, sans-serif`;
    ctx.font = font();
    const measured = ctx.measureText(sign.text).width;
    if (measured > cell.w * 0.9) {
      size *= (cell.w * 0.9) / measured;
      ctx.font = font();
    }
    ctx.fillText(sign.text, (column + 0.5) * cell.w, (row + 0.54) * cell.h);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const sign of signs) {
    const [column, row] = slot.get(`${sign.tone}:${sign.text}`) ?? [0, 0];
    const half = sign.tone === 'plaque' ? 0.52 : 0.26;
    const tall = half * (cell.h / cell.w);
    const [rx, rz] = [Math.cos(sign.ry), -Math.sin(sign.ry)];
    const base = position.length / 3;
    for (const [s, t] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      position.push(sign.x + rx * half * s, sign.y + tall * t, sign.z + rz * half * s);
      uv.push((column + (s + 1) / 2) / columns, 1 - (row + (1 - t) / 2) / rows);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  return {
    mesh: new THREE.Mesh(geometry, material),
    dispose: () => {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
