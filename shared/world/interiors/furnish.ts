import { hashString } from '../../core/math';
import { furnitureSpec, type FurnitureKind } from '../furniture';
import { FLOOR_HEIGHT, WALL_THICKNESS, type Layout } from './layout';
import type { Bounds } from '../../core/movement';
import type { Furniture, Room } from './types';
import { usesOf } from './uses';

type Extra = Pick<Furniture, 'interact' | 'seatTag'>;

/** Rotates a local offset by quarter turns, matching Three.js rotation.y. */
export function turnOffset(x: number, z: number, turn: number): [number, number] {
  switch (((turn % 4) + 4) % 4) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
}

/** Pieces that hang on a wall and need one behind them. */
const HUNG: ReadonlySet<FurnitureKind> = new Set([
  'whiteboard',
  'tv',
  'notice-board',
  'painting',
  'projector-screen',
  'water-fountain',
  'tray-return',
  'gym-mirror',
]);
const LANE = 0.8;
/** How far each row of a lecture hall stands above the one in front. */
export const TIER = 0.24;

const overlaps = (a: Bounds, b: Bounds, slack: number): boolean =>
  a.minX < b.maxX - slack &&
  a.maxX > b.minX + slack &&
  a.minZ < b.maxZ - slack &&
  a.maxZ > b.minZ + slack;

/**
 * Places furniture in a room seen from its door: `u` runs left to right from the middle, `v` runs
 * from the back wall towards the door. Pieces that would not fit, block a door, or overlap another
 * piece are left out, so every room stays walkable whatever its shape.
 */
class Placer {
  readonly width: number;
  readonly depth: number;
  readonly taken: Bounds[] = [];
  private readonly hung: Bounds[] = [];
  /** Floor kept clear between the doors of a room that people walk through. */
  private readonly lanes: Bounds[] = [];

  constructor(
    private readonly layout: Layout,
    readonly room: Room,
    private readonly list: Furniture[],
  ) {
    const { rect, front } = room;
    const across = front % 2 === 0;
    this.width = (across ? rect.maxX - rect.minX : rect.maxZ - rect.minZ) - 0.2;
    this.depth = (across ? rect.maxZ - rect.minZ : rect.maxX - rect.minX) - 0.2;
    if (room.through) this.clearLanes();
  }

  /** Along the entrance side first, then straight to each of the other doors. */
  private clearLanes(): void {
    const { rect, front, floor } = this.room;
    const lane = (x0: number, z0: number, x1: number, z1: number): void => {
      this.lanes.push({
        minX: Math.min(x0, x1) - LANE,
        maxX: Math.max(x0, x1) + LANE,
        minZ: Math.min(z0, z1) - LANE,
        maxZ: Math.max(z0, z1) + LANE,
      });
    };
    const inside = (low: number, high: number, at: number): number =>
      Math.min(high - LANE, Math.max(low + LANE, at));
    const [hx, hz] = turnOffset(0, this.depth / 2 - 0.9, front);
    const [cx, cz] = [this.room.center[0] + hx, this.room.center[1] + hz];
    if (front % 2 === 0) lane(rect.minX, cz, rect.maxX, cz);
    else lane(cx, rect.minZ, cx, rect.maxZ);
    for (const door of this.layout.doors) {
      // Rooms need not be rectangles, so a door can be off to one side of the furnished part.
      if (
        door.floor !== floor ||
        !this.room.patches.some(
          (patch) =>
            door.x > patch.minX - 0.6 &&
            door.x < patch.maxX + 0.6 &&
            door.z > patch.minZ - 0.6 &&
            door.z < patch.maxZ + 0.6,
        )
      )
        continue;
      if (front % 2 === 0) {
        const x = inside(rect.minX, rect.maxX, door.x);
        lane(x, cz, x, door.z);
        lane(x, inside(rect.minZ, rect.maxZ, door.z), door.x, inside(rect.minZ, rect.maxZ, door.z));
      } else {
        const z = inside(rect.minZ, rect.maxZ, door.z);
        lane(cx, z, door.x, z);
        lane(inside(rect.minX, rect.maxX, door.x), z, inside(rect.minX, rect.maxX, door.x), door.z);
      }
    }
  }

  /** Only walls between rooms count as a wall to hang things on. */
  private indoors = false;

  /** True when a wall runs behind the whole width of a hung piece, with no door in it. */
  private backed(area: Bounds, deep: number): boolean {
    const { layout, room } = this;
    if (
      layout.doors.some(
        (door) =>
          door.floor === room.floor &&
          door.x > area.minX - 0.75 &&
          door.x < area.maxX + 0.75 &&
          door.z > area.minZ - 0.75 &&
          door.z < area.maxZ + 0.75,
      )
    )
      return false;
    const near = (x: number, z: number, x1: number, z1: number, x2: number, z2: number) => {
      const [dx, dz] = [x2 - x1, z2 - z1];
      const t = Math.max(
        0,
        Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)),
      );
      return Math.hypot(x - x1 - dx * t, z - z1 - dz * t) < Math.max(0.2, deep / 2 + 0.03);
    };
    return [0.05, 0.5, 0.95].every((t) => {
      const x = area.minX + (area.maxX - area.minX) * t;
      const z = area.minZ + (area.maxZ - area.minZ) * t;
      return (
        layout.walls.some((w) => w.floor === room.floor && near(x, z, w.x1, w.z1, w.x2, w.z2)) ||
        (!this.indoors &&
          layout.ring.some(([x1, z1], i) =>
            near(x, z, x1, z1, ...layout.ring[(i + 1) % layout.ring.length]),
          ))
      );
    });
  }

  /** Places a piece at `u`, or a little to either side when a walkway is in the way. */
  fit(kind: FurnitureKind, u: number, v: number, extra: Extra = {}): number | null {
    for (const nudge of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8])
      if (this.put(kind, u + nudge, v, 0, extra)) return u + nudge;
    return null;
  }

  /** Hangs a piece on the back wall as near to `u` as doors and gaps allow. */
  hang(kind: FurnitureKind, u: number, extra: Extra = {}): boolean {
    for (let step = 0; step < this.width; step += 0.5)
      for (const side of step === 0 ? [0] : [1, -1])
        if (
          this.put(kind, u + side * step, Math.max(0.08, furnitureSpec(kind).depth / 2), 0, extra)
        )
          return true;
    return false;
  }

  /** Pictures along the bare side walls. Outer walls are left alone, because they have windows. */
  pictures(step: number): void {
    this.indoors = true;
    for (const v of this.spread(1.9, this.depth - 1.9, step)) {
      this.put('painting', this.left + 0.06, v, 1);
      this.put('painting', -this.left - 0.06, v, 3);
    }
    this.indoors = false;
  }

  /** Something along a bare side wall, on the side given by its sign. */
  beside(kind: FurnitureKind, side: number, step: number): void {
    const { width, depth } = furnitureSpec(kind);
    this.indoors = true;
    for (const v of this.spread(width / 2 + 0.4, this.depth - width / 2 - 0.4, step))
      this.put(kind, side * (this.width / 2 - depth / 2), v, side > 0 ? 3 : 1);
    this.indoors = false;
  }

  /** Lifts the floor from `v0` to `v1`, right across the room. False where a door is in the way. */
  raise(v0: number, v1: number, height: number): boolean {
    const { room, layout } = this;
    const corners = [
      [this.left - 0.1, v0],
      [-this.left + 0.1, v1],
    ].map(([u, v]) => {
      const [ox, oz] = turnOffset(u, v - this.depth / 2, room.front);
      return [room.center[0] + ox, room.center[1] + oz];
    });
    const area = {
      minX: Math.min(corners[0][0], corners[1][0]),
      maxX: Math.max(corners[0][0], corners[1][0]),
      minZ: Math.min(corners[0][1], corners[1][1]),
      maxZ: Math.max(corners[0][1], corners[1][1]),
    };
    const blocked = layout.doors.some(
      (door) =>
        door.floor === room.floor &&
        door.x > area.minX - 1 &&
        door.x < area.maxX + 1 &&
        door.z > area.minZ - 1 &&
        door.z < area.maxZ + 1,
    );
    if (blocked) return false;
    layout.risers.push({ ...area, floor: room.floor, height });
    return true;
  }

  /** Height of the raised floor under a point. */
  private lift(x: number, z: number): number {
    const riser = this.layout.risers.find(
      (each) =>
        each.floor === this.room.floor &&
        x >= each.minX &&
        x <= each.maxX &&
        z >= each.minZ &&
        z <= each.maxZ,
    );
    return riser?.height ?? 0;
  }

  get left(): number {
    return -this.width / 2;
  }

  put(kind: FurnitureKind, u: number, v: number, turn = 0, extra: Extra = {}): boolean {
    const spec = furnitureSpec(kind);
    const { room } = this;
    const [ox, oz] = turnOffset(u, v - this.depth / 2, room.front);
    let x = Math.round((room.center[0] + ox) * 100) / 100;
    let z = Math.round((room.center[1] + oz) * 100) / 100;
    const facing = (turn + room.front) % 4;
    const [w, d] = facing % 2 === 0 ? [spec.width, spec.depth] : [spec.depth, spec.width];
    const area = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
    const { rect } = room;
    if (
      area.minX < rect.minX - 0.01 ||
      area.maxX > rect.maxX + 0.01 ||
      area.minZ < rect.minZ - 0.01 ||
      area.maxZ > rect.maxZ + 0.01
    )
      return false;
    if (HUNG.has(kind)) {
      // The wall can be a little behind the furnished part, so slide back until it is flush.
      const [bx, bz] = turnOffset(0, -0.05, facing);
      let slides = 0;
      while (!this.backed(area, spec.depth)) {
        if ((slides += 1) > 24) return false;
        area.minX += bx;
        area.maxX += bx;
        area.minZ += bz;
        area.maxZ += bz;
      }
      x = Math.round((x + bx * slides) * 100) / 100;
      z = Math.round((z + bz * slides) * 100) / 100;
      if (this.hung.some((other) => overlaps(area, other, -0.15))) return false;
      this.hung.push(area);
    }
    if (spec.solid) {
      const overlap =
        this.taken.some((other) => overlaps(area, other, 0.08)) ||
        this.lanes.some((lane) => overlaps(area, lane, 0.02));
      const blocked = this.layout.doors.some(
        (door) =>
          door.floor === room.floor &&
          door.x > area.minX - 1.45 &&
          door.x < area.maxX + 1.45 &&
          door.z > area.minZ - 1.45 &&
          door.z < area.maxZ + 1.45,
      );
      const front = this.layout.core?.liftFront;
      const atLift =
        front !== undefined &&
        front[0] > area.minX - 0.8 &&
        front[0] < area.maxX + 0.8 &&
        front[1] > area.minZ - 0.8 &&
        front[1] < area.maxZ + 0.8;
      if (overlap || blocked || atLift) return false;
      this.taken.push(area);
    }
    this.list.push({
      kind,
      x,
      z,
      turn: facing,
      y: room.floor * FLOOR_HEIGHT + this.lift(x, z),
      floor: room.floor,
      ...extra,
    });
    return true;
  }

  /** Positions from one side to the other, `step` apart and centred. */
  spread(from: number, to: number, step: number): number[] {
    const count = Math.floor((to - from) / step + 1e-6) + 1;
    if (to < from || count < 1) return to >= from - 0.4 ? [(from + to) / 2] : [];
    const start = (from + to) / 2 - ((count - 1) * step) / 2;
    return Array.from({ length: count }, (_, i) => start + i * step);
  }

  /** Across the room, keeping `margin` clear on both sides. */
  across(margin: number, step: number): number[] {
    return this.spread(this.left + margin, -this.left - margin, step);
  }

  tableSet(u: number, v: number, seatTag: string): boolean {
    if (!this.put('round-table', u, v)) return false;
    for (const [x, z, turn] of [
      [-0.95, 0, 1],
      [0.95, 0, 3],
      [0, -0.95, 0],
      [0, 0.95, 2],
    ])
      this.put('chair', u + x, v + z, turn, { seatTag });
    return true;
  }

  longTable(
    u: number,
    v: number,
    seatTag: string,
    kind: 'long-table' | 'study-table' = 'long-table',
  ): void {
    if (!this.put(kind, u, v)) return;
    for (const x of [-1.1, 0, 1.1]) {
      this.put('chair', u + x, v - 0.72, 0, { seatTag });
      this.put('chair', u + x, v + 0.72, 2, { seatTag });
    }
  }

  workstation(u: number, v: number, minigame: 'debug' | 'focus', label: string): void {
    const placed = this.put('computer-desk', u, v, 0, {
      interact: { kind: 'computer', label, prompt: 'Log in', minigame, tag: 'computer' },
    });
    if (placed) this.put('chair', u, v + 0.7, 2, { seatTag: 'computer' });
  }
}

const snack = {
  kind: 'food',
  label: 'Vending machine',
  prompt: 'Get a snack',
  item: 'chips',
} as const;

type Furnisher = (p: Placer, layout: Layout) => void;

/** The desk in the lobby decides what the building offers. */
function lobbyDesk(layout: Layout): Extra['interact'] {
  switch (layout.program) {
    case 'library':
      return {
        kind: 'station',
        label: 'Circulation desk',
        prompt: 'Check out a book',
        tag: 'checkout',
        item: 'library-book',
        text: 'Stamped and yours for two weeks. "The Secret Life of Owls," third edition.',
      };
    case 'recreation':
    case 'gym':
      return {
        kind: 'station',
        label: 'Front desk',
        prompt: 'Check in',
        tag: 'gym-checkin',
        text: 'Beep. "Have a good workout!" The towel is slightly damp already.',
      };
    case 'student-center':
      return {
        kind: 'station',
        label: 'Info desk',
        prompt: 'Ask for a campus map',
        tag: 'info-desk',
        text: 'The student worker slides a folded map across the counter. Press M any time to open it.',
      };
    default:
      return {
        kind: 'inspect',
        label: `${layout.name} front desk`,
        prompt: 'Ask',
        tag: 'front-desk',
        text: `${layout.floors > 1 ? `${layout.floors} floors. The stairs and the lift are just past the lobby.` : 'Everything is on this floor.'} Rooms are laid out by us to suit the building. They are not the real floor plan.`,
      };
  }
}

const teachingRoom =
  (long: boolean): Furnisher =>
  (p) => {
    if (p.width > 8.4 && p.hang('projector-screen', 2)) p.hang('whiteboard', -2.1);
    else p.hang('whiteboard', 0);
    p.put('lectern', Math.min(2.6, p.width / 2 - 0.8), 1.2, 0, {
      interact: {
        kind: 'station',
        label: 'Quiz lectern',
        prompt: 'Take the quiz',
        minigame: 'quiz',
        tag: 'quiz',
      },
    });
    p.put('desk', -1.2, 1.2);
    for (let v = 2.9; v < p.depth - (long ? 2.35 : 2.15); v += long ? 2 : 1.65)
      for (const u of long ? p.across(2.8, 4.2) : p.across(1.65, 1.35))
        if (long) {
          const at = p.fit('long-table', u, v);
          if (at === null) continue;
          for (const x of [-1.1, 0, 1.1])
            p.put('chair', at + x, v + 0.72, 2, { seatTag: 'classroom' });
        } else if (p.put('student-desk', u, v))
          p.put('chair', u, v + 0.55, 2, { seatTag: 'classroom' });
  };

/**
 * A lecture hall is entered beside the board, and the rows climb away from it. Rooms with a door
 * where the rows would be keep a flat floor.
 */
const lectureHall: Furnisher = (p, layout) => {
  const ROW = 1.75;
  const rows = Math.min(6, Math.floor((p.depth - 3.7) / ROW));
  if (p.room.through || rows < 2 || p.width < 7) return teachingRoom(true)(p, layout);
  const foot = rows * ROW;
  const before = layout.risers.length;
  for (let row = 1; row < rows; row += 1) {
    // Rows count from the back wall, so the last one is the lowest. It stays on the flat.
    const v = foot - row * ROW;
    if (p.raise(row === rows - 1 ? -0.1 : v - ROW, v, row * TIER)) continue;
    layout.risers.length = before;
    return teachingRoom(true)(p, layout);
  }
  const wall = p.depth - 0.08;
  for (let step = 0; step < p.width; step += 0.5)
    if ((step ? [1, -1] : [0]).some((side) => p.put('whiteboard', side * step, wall, 2))) break;
  for (let step = 3.8; step < p.width / 2 - 1.6; step += 0.4)
    if ([1, -1].some((side) => p.put('projector-screen', side * step, wall, 2))) break;
  const quiz = {
    kind: 'station',
    label: 'Quiz lectern',
    prompt: 'Take the quiz',
    minigame: 'quiz',
    tag: 'quiz',
  } as const;
  for (const u of [2.6, -2.6, 0, 3.6, -3.6])
    if (p.put('lectern', u, p.depth - 2.1, 2, { interact: quiz })) break;
  for (let row = 0; row < rows; row += 1) {
    const v = foot - row * ROW - 0.52;
    for (const u of p.across(2.8, 3.24)) {
      if (!p.put('long-table', u, v)) continue;
      for (const x of [-1.1, 0, 1.1]) p.put('chair', u + x, v - 0.72, 0, { seatTag: 'classroom' });
    }
  }
};

const lounge: Furnisher = (p) => {
  for (let v = 1.9; v < p.depth - 1.4; v += 4.4)
    for (const u of p.across(2.4, 5.2)) {
      const at = p.fit('sofa', u, v - 1.25, { seatTag: 'lounge' });
      if (at === null) {
        p.tableSet(u, v, 'lounge');
        continue;
      }
      p.put('rug-long', at, v);
      p.put('coffee-table', at, v);
      p.put('armchair', at - 1.7, v + 0.35, 1, { seatTag: 'lounge' });
      p.put('armchair', at + 1.7, v + 0.35, 3, { seatTag: 'lounge' });
    }
  p.put('plant', p.left + 0.4, 0.4);
  p.put('plant', -p.left - 0.4, 0.4);
  p.hang('tv', 0);
};

const tables: Furnisher = (p) => {
  const middle = p.depth / 2;
  // Big dining rooms break up into areas: long tables, round ones, sofas, and rows of plants.
  const area = (u: number, v: number): number =>
    p.width < 16
      ? (p.room.index + p.room.floor) % 3
      : (Math.floor((u - p.left) / 11) * 2 + Math.floor(v / 9)) % 4;
  for (let v = 1.7; v < p.depth - 2.2; v += 2.9)
    for (const u of p.across(1.9, 4.2)) {
      const kind = area(u, v);
      if (kind === 3) {
        if (!p.put('sofa', u, v - 0.95, 0, { seatTag: 'dining' })) continue;
        p.put('rug-long', u, v);
        p.put('coffee-table', u, v + 0.15);
        p.put('armchair', u - 1.65, v + 0.3, 1, { seatTag: 'dining' });
      } else if (kind === 1 || (kind === 0 && Math.abs(v - middle) < 1.5))
        p.tableSet(u, v, 'dining');
      else p.longTable(u, v, 'dining');
    }
  if (p.width >= 16)
    for (let u = p.left + 11; u < -p.left - 3; u += 11)
      for (let v = 3.1; v < p.depth - 3; v += 2.9) p.put('plant', u, v);
  if (!p.put('tray-return', p.left + 0.5, p.depth - 2, 1))
    p.put('trash', p.left + 0.3, p.depth - 0.3);
  p.put('recycling', -p.left - 0.35, p.depth - 1.4, 3);
};

/** The stations of a food hall, in the order they line the back wall. */
const MEALS = [
  ['pizza-oven', 'Pizza oven', 'pizza', 'Take a slice'],
  ['grill', 'Grill', 'burger', 'Order'],
  ['food-counter', 'Pasta bar', 'pasta', 'Fill a plate'],
  ['pastry-case', 'Dessert case', 'pie', 'Take a slice'],
  ['food-counter', 'Smoothie bar', 'smoothie', 'Order'],
] as const;

const meal = (label: string, item: string, prompt: string): Extra => ({
  interact: { kind: 'food', label, prompt, item, tag: 'meal' },
});

const FURNISHERS: Partial<Record<Room['kind'], Furnisher>> = {
  corridor: (p) => {
    for (const u of p.across(5, 34)) p.hang('water-fountain', u);
    for (const u of p.across(3, 7)) p.put('painting', u, 0.08);
    for (const u of p.across(6.5, 7)) p.put('painting', u, p.depth - 0.08, 2);
  },
  lobby: (p, layout) => {
    const interact = lobbyDesk(layout);
    const side = p.width / 2 - 2;
    // Beside the way in, never on it.
    if (!p.put('info-desk', side, p.depth / 2, 3, { ...(interact ? { interact } : {}) }))
      if (!p.put('info-desk', -side, p.depth / 2, 1, { ...(interact ? { interact } : {}) }))
        p.put('info-desk', 0, 0.6, 0, { ...(interact ? { interact } : {}) });
    p.put('sofa', -side, 0.6, 0, { seatTag: 'lounge' });
    p.put('plant', p.left + 0.4, p.depth - 0.5);
    p.put('plant', -p.left - 0.4, p.depth - 0.5);
    p.put('notice-board', p.left + 0.08, p.depth / 2, 1, {
      interact: { kind: 'board', label: 'Noticeboard', prompt: 'Read' },
    });
    p.put('recycling', p.left + 0.95, 0.35);
    p.put('vending', -p.left - 0.6, 0.5, 0, { interact: { ...snack } });
  },
  classroom: teachingRoom(false),
  lecture: lectureHall,
  'computer-lab': (p, layout) => {
    const library = layout.program === 'library';
    p.hang('whiteboard', 0);
    for (let v = 1.8; v < p.depth - 2.3; v += 2.6)
      for (const u of p.across(1.95, 1.6))
        p.workstation(
          u,
          v,
          library ? 'focus' : 'debug',
          library ? 'Study station' : 'Lab computer',
        );
    p.put('printer', -p.left - 0.45, 0.5);
  },
  'science-lab': (p, layout) => {
    const kind = labOf(layout, p.room);
    if (kind === 'care') {
      // A skills room for nurses: beds along the walls and room to walk between them.
      p.hang('whiteboard', 0);
      for (const v of p.spread(2.6, p.depth - 2.2, 2.3)) {
        p.put('exam-bed', p.left + 1.15, v, 1);
        p.put('exam-bed', -p.left - 1.15, v, 3);
      }
      p.put('skeleton', p.left + 0.5, 0.5);
      p.put('sink-counter', Math.min(3.4, p.width / 2 - 1.4), 0.4);
      p.tableSet(0, p.depth / 2 + 0.4, 'classroom');
      return;
    }
    p.hang('whiteboard', -1.5);
    if (kind === 'chemistry')
      for (const u of p.spread(1.8, p.width / 2 - 1, 2)) p.put('fume-hood', u, 0.5);
    else {
      p.put('skeleton', Math.min(1.6, p.width / 2 - 0.5), 0.5);
      for (const u of p.spread(3.4, p.width / 2 - 1.4, 2.7)) p.put('bookshelf', u, 0.3);
    }
    for (let v = 2.4; v < p.depth - 2.25; v += 2.4)
      for (const u of p.across(2.6, 4)) {
        const at = p.fit(kind === 'chemistry' ? 'lab-bench' : 'microscope-bench', u, v);
        if (at === null) continue;
        for (const x of [-0.9, 0, 0.9])
          p.put('stool', at + x, v + 0.8, 2, { seatTag: 'classroom' });
      }
    p.put('sink-counter', p.left + 0.35, p.depth / 2, 1);
  },
  workshop: (p) => {
    p.hang('whiteboard', 0);
    p.put('robot-cell', -p.left - 1.3, p.depth - 3.1);
    for (let v = 2; v < p.depth - 2.25; v += 2.6)
      for (const u of p.across(2.2, 3.4))
        if (p.put('workbench', u, v)) {
          p.put('stool', u - 0.5, v + 0.85, 2);
          p.put('stool', u + 0.5, v + 0.85, 2);
        }
    p.put('printer', p.left + 0.5, 0.6, 0, {
      interact: {
        kind: 'inspect',
        label: '3D printer',
        prompt: 'Watch it print',
        tag: 'printer',
        text: 'It is printing a tiny owl. Estimated time remaining: eleven hours.',
      },
    });
    p.put('server-rack', -p.left - 0.5, 0.6);
  },
  studio: (p, layout) => {
    if (/architect|design/i.test(layout.name)) {
      p.hang('projector-screen', 0);
      const model = p.depth > 7.4 && p.fit('model-table', 0, 2.2) !== null;
      for (let v = model ? 4.4 : 1.7; v < p.depth - 1.6; v += 2.1)
        for (const u of p.across(1.3, 2.1))
          if (p.put('drafting-table', u, v))
            p.put('stool', u, v + 0.8, 2, { seatTag: 'classroom' });
      p.beside('notice-board', 1, 3);
      return;
    }
    for (let v = 1.8; v < p.depth - 2.25; v += 2.8)
      for (const u of p.across(2.2, 3.8))
        if (p.put('workbench', u, v)) p.put('stool', u, v + 0.85, 2);
    for (const u of p.across(0.8, 1.9)) p.put('easel', u, 0.5);
    for (const u of p.across(1.2, 3.2)) p.put('painting', u, 0.06);
  },
  office: (p) => {
    // A deep or wide office is shared, with a desk for each person.
    const rows = p.depth > 7 ? p.spread(2, p.depth - 2.6, 3) : [p.depth / 2 - 0.2];
    for (const v of rows)
      for (const u of p.width > 6 ? p.across(1.5, 3) : [0])
        if (p.put('desk', u, v)) p.put('chair', u, v - 0.75, 0, { seatTag: 'office' });
    p.put('bookshelf', 0, 0.3);
    p.put('armchair', p.left + 0.6, p.depth - 1.1, 1);
    p.put('plant', -p.left - 0.35, 0.4);
  },
  meeting: (p) => {
    const v = p.depth / 2;
    if (p.depth > 8 && p.width > 6) {
      // Big event rooms are set out for an audience.
      p.hang('whiteboard', 0);
      p.put('lectern', Math.min(2.8, p.width / 2 - 0.8), 1.2);
      p.put('conference-table', 0, 1.7);
      for (let row = 3.6; row < p.depth - 2.2; row += 1.1)
        for (const u of p.across(1.2, 0.75))
          if (Math.abs(u) > 0.7) p.put('chair', u, row, 2, { seatTag: 'study' });
      p.put('tv', p.left + 0.08, v, 1);
    } else {
      const at = p.fit('conference-table', 0, v);
      if (at === null) {
        for (const u of [1.4, -1.4, 0]) if (p.tableSet(u, v - 0.4, 'study')) break;
      } else
        for (const x of [-1.2, 0, 1.2]) {
          p.put('chair', at + x, v - 0.95, 0, { seatTag: 'study' });
          p.put('chair', at + x, v + 0.95, 2, { seatTag: 'study' });
        }
      p.hang('tv', 0);
      p.put('whiteboard', p.left + 0.08, v, 1);
    }
    p.put('plant', -p.left - 0.4, 0.4);
  },
  reception: (p) => {
    const at = p.fit('info-desk', 0, 1.2);
    if (at !== null) p.put('chair', at, 0.5, 0, { seatTag: 'office' });
    else if (p.put('desk', p.left + 1.2, 1.4))
      p.put('chair', p.left + 1.2, 0.65, 0, { seatTag: 'office' });
    p.put('sofa', p.left + 0.6, p.depth - 2.2, 1, { seatTag: 'lounge' });
    p.put('plant', -p.left - 0.4, 0.4);
  },
  lounge: (p, layout) => {
    lounge(p, layout);
    if (layout.program !== 'residence')
      p.put('piano', p.left + 0.5, p.depth / 2, 1, {
        interact: {
          kind: 'station',
          label: 'Upright piano',
          prompt: 'Play a tune',
          tag: 'piano',
          text: 'You play the four chords everyone knows. Two people hum along.',
        },
      });
    p.put('vending', -p.left - 0.5, p.depth - 0.9, 3, { interact: { ...snack } });
  },
  reading: (p) => {
    // Armchairs line the back wall, away from where people come in.
    for (const u of p.across(1, 2.4)) {
      p.put('armchair', u, 0.6, 0, { seatTag: 'study' });
      p.put('floor-lamp', u + 1.1, 0.4);
    }
    for (let v = 3.3; v < p.depth - 2; v += 2.7)
      for (const u of p.across(2.6, 4.4)) p.longTable(u, v, 'study', 'study-table');
  },
  stacks: (p) => {
    for (const u of p.across(0.5, 1.75))
      for (const v of p.spread(1.5, p.depth - 2.1, 2.7)) p.put('bookshelf', u, v, 1);
    p.put('workbench', 0, p.depth - 0.7);
  },
  'study-room': (p) => {
    p.tableSet(0, p.depth / 2, 'study');
    p.hang('whiteboard', 0);
    p.workstation(p.left + 0.9, 0.7, 'focus', 'Study station');
  },
  servery: (p) => {
    p.across(1.9, 3.8).forEach((u, i) => {
      const [kind, label, item, prompt] = MEALS[i % MEALS.length];
      p.put(kind, u, 1.7, 0, meal(label, item, prompt));
      // Boards hang from the ceiling over the staff.
      p.put('menu-board', u, 0.9);
      p.put('fridge', u - 1.2, 0.35);
    });
    // Everybody walks past the salads to the drinks and the till.
    p.fit('salad-bar', -2.2, 4.6, meal('Salad bar', 'salad', 'Build a salad'));
    p.fit('till', 2.4, 4.6);
    p.put('drink-station', p.left + 0.45, 5.2, 1, meal('Drinks', 'soda', 'Fill a cup'));
    p.put('tray-return', -p.left - 0.45, 5.2, 3);
    for (let v = 7.6; v < p.depth - 1.2; v += 2.9)
      for (const u of p.across(1.9, 3.6)) p.tableSet(u, v, 'dining');
    p.put('recycling', p.left + 0.35, p.depth - 1.2, 1);
  },
  dining: tables,
  cafe: (p) => {
    const at = p.fit('espresso-bar', -0.6, 1.6, {
      interact: { kind: 'food', label: 'Coffee bar', prompt: 'Order', item: 'coffee', tag: 'cart' },
    });
    if (at !== null) p.put('pastry-case', at + 2.6, 1.6, 0, meal('Pastries', 'muffin', 'Pick one'));
    p.put('menu-board', at ?? 0, 0.8);
    p.put('recycling', p.left + 0.35, p.depth - 1.4, 1);
    for (let v = 4; v < p.depth - 1.1; v += 2.7)
      for (const u of p.across(1.6, 3.1)) p.tableSet(u, v, 'dining');
  },
  bookstore: (p) => {
    p.put('counter', p.width / 2 - 2.2, p.depth - 1.8, 0, {
      interact: { kind: 'shop', label: 'Register', prompt: 'Browse the shop', tag: 'shop' },
    });
    for (const u of p.across(1.4, 2.8)) p.put('bookshelf', u, 0.35);
    for (let v = 2.3; v < p.depth - 2.8; v += 1.9)
      p.across(1.2, 2.7).forEach((u, i) => p.put(i % 2 ? 'book-table' : 'clothes-rack', u, v));
  },
  games: (p) => {
    p.put('pool-table', -2.4, p.depth / 2);
    p.put('pool-table', 2, p.depth / 2);
    for (const u of p.across(0.6, 1.2))
      p.put('arcade', u, 0.5, 0, {
        interact: {
          kind: 'station',
          label: 'Arcade cabinet',
          prompt: 'Play',
          tag: 'arcade',
          text: 'GALACTIC HOOT. High score: 999,990 by somebody called MOM.',
        },
      });
    p.put('sofa', p.left + 0.6, p.depth / 2, 1, { seatTag: 'lounge' });
  },
  restroom: (p) => {
    for (const u of p.across(0.55, 1.05)) p.put('toilet-stall', u, 0.8);
    for (let v = 3.4; v < p.depth - 5.4; v += 1.05) p.put('toilet-stall', -p.left - 0.8, v, 3);
    for (const v of p.depth > 9 ? [p.depth - 5, p.depth - 2.4] : [p.depth - 2.4])
      p.put('sink-counter', p.left + 0.35, v, 1);
    p.put('trash', -p.left - 0.3, p.depth - 0.6);
  },
  court: (p) => {
    const v = p.depth / 2;
    const reach = Math.min(p.width / 2 - 1, 14);
    p.put('hoop', -reach, v, 1);
    p.put('hoop', reach, v, 3);
    for (const u of [-p.left - 1.2, p.left + 1.2]) p.put('ball-rack', u, p.depth - 0.5, 2);
    for (const u of p.across(3.4, 7)) p.put('bleachers', u, 1.3, 0, { seatTag: 'gym' });
  },
  fitness: (p) => {
    const cardio = {
      kind: 'station',
      label: 'Treadmill',
      prompt: 'Start a run',
      minigame: 'workout',
      tag: 'workout',
    } as const;
    for (const u of p.across(1.6, 1.6)) p.put('treadmill', u, 1.3, 0, { interact: { ...cardio } });
    if (p.depth > 6.4)
      for (const u of p.across(1.6, 1.5)) p.put(u < 0 ? 'bike' : 'rower', u, u < 0 ? 4.1 : 4.7);
    // Benches near the machines, then open floor for stretching, then benches again.
    for (let v = 7.4, row = 0; v < p.depth - 3.2; v += 2.8, row += 1)
      if (row % 3 === 1) for (const u of p.across(1.9, 2.6)) p.put('mat', u, v);
      else if (row % 3 === 2)
        p.across(2.2, 3.8).forEach((u, i) => p.put(i % 2 ? 'cable-machine' : 'squat-rack', u, v));
      else for (const u of p.across(1.7, 3.1)) p.put('weight-bench', u, v, 0, { seatTag: 'gym' });
    p.beside('gym-mirror', 1, 3.7);
    p.beside('gym-mirror', -1, 3.7);
    if (p.depth > 8)
      for (const u of p.across(2.6, 3.8)) p.put('dumbbell-rack', u, p.depth - 0.4, 2);
  },
  climbing: (p) => {
    for (const u of p.across(3.6, 7.2)) {
      p.put('climbing-wall', u, 0.4, 0, {
        interact: {
          kind: 'station',
          label: 'Climbing wall',
          prompt: 'Try a route',
          minigame: 'workout',
          tag: 'climb',
        },
      });
      for (const x of [-1.6, 1.6]) p.put('mat', u + x, 1.9);
    }
    p.put('bench', 0, p.depth - 1.6, 2, { seatTag: 'gym' });
  },
  exercise: (p) => {
    for (let v = 1.8; v < p.depth - 1.2; v += 2.6)
      for (const u of p.across(1.8, 3.6)) p.put('mat', u, v);
    p.put('dumbbell-rack', 0, 0.4);
    p.beside('gym-mirror', 1, 3.7);
    p.beside('gym-mirror', -1, 3.7);
  },
  lockers: (p) => {
    for (const u of p.across(1.3, 2.5)) p.put('locker', u, 0.3);
    for (const u of p.across(1.8, 3.8)) p.put('bench', u, 2.2, 0, { seatTag: 'gym' });
    for (let v = 4; v < p.depth - 5; v += 1.05) p.put('toilet-stall', p.left + 0.8, v, 1);
    p.put('sink-counter', p.left + 0.35, p.depth - 3.2, 1);
    for (const v of p.spread(4.2, p.depth - 3, 2.5)) p.put('locker', -p.left - 0.3, v, 3);
    for (const v of p.spread(4.2, p.depth - 3, 3.8))
      p.put('bench', -p.left - 1.6, v, 1, { seatTag: 'gym' });
  },
  arena: (p) => {
    const v = p.depth / 2;
    const reach = Math.min(p.width / 2 - 4, 14);
    p.put('hoop', -reach, v, 1);
    p.put('hoop', reach, v, 3);
    for (const u of p.across(3.4, 6.6)) {
      for (const row of [1.4, 4]) p.put('bleachers', u, row, 0, { seatTag: 'gym' });
      p.put('bleachers', u, p.depth - 4, 2, { seatTag: 'gym' });
    }
    p.put('net-posts', 0, v, 1);
  },
  theatre: (p) => {
    p.put('stage', 0, 2.7);
    p.put('piano', p.width / 2 - 1.4, 1, 0);
    for (let v = 7.4; v < p.depth - 2; v += 1.25)
      for (const u of p.across(3, 4.6)) p.put('theatre-row', u, v, 2, { seatTag: 'theatre' });
  },
  rehearsal: (p) => {
    p.put('piano', p.left + 1.2, 0.6);
    for (const v of [Math.min(2.8, p.depth / 2), 4.2])
      for (const u of p.across(1.2, 1.3)) p.put('chair', u, v, 2, { seatTag: 'classroom' });
    p.hang('whiteboard', 1.4);
  },
  gallery: (p) => {
    for (const u of p.across(1.2, 2.8)) p.put('painting', u, 0.06);
    for (let v = 2.4; v < p.depth - 1.6; v += 3)
      p.across(1.6, 3.4).forEach((u, i) =>
        p.put('plinth', u, v, 0, {
          interact: {
            kind: 'inspect',
            label: `Untitled ${i + 1}`,
            prompt: 'Look closer',
            tag: 'artwork',
            text: 'Student work, steel and patience. The label asks you not to touch it.',
          },
        }),
      );
    p.put('bench', 0, p.depth - 1.8, 0);
  },
  'sample-room': (p) => {
    const bunk: Extra = {
      seatTag: 'bed',
      interact: {
        kind: 'station',
        label: 'Your bunk',
        prompt: 'Unpack a box',
        tag: 'unpack',
        text: 'Socks, a lamp, and a poster you have owned since you were nine. It is starting to feel like home.',
      },
    };
    const wall = p.left + 0.65;
    const first = p.put('bed', wall, 1.2, 0, bunk);
    p.put('bed', -wall, 1.2, 0, first ? { seatTag: 'bed' } : bunk);
    if (p.put('desk', 0, 0.45, 0)) p.put('chair', 0, 1.1, 2, { seatTag: 'dorm' });
    p.put('wardrobe', p.left + 0.35, 3.2, 1);
    p.put('dresser', -p.left - 0.3, 3.1, 3);
    p.put('rug-round', 0, 2.8);
  },
  kitchen: (p) => {
    if (!p.put('kitchen-counter', 0.6, 0.45))
      if (!p.put('kitchen-counter', p.left + 0.45, p.depth / 2 - 0.4, 1))
        p.put('kitchen-counter', -p.left - 0.45, p.depth / 2 - 0.4, 3);
    p.put('fridge', p.left + 0.35, 0.4);
    for (const u of [0, 1.6, -1.6]) if (p.tableSet(u, p.depth / 2 + 0.2, 'dorm')) break;
  },
  laundry: (p) => {
    for (const u of p.across(0.5, 0.85)) p.put('washer', u, 0.4);
    // Never so close to the machines that nobody gets past.
    if (p.depth > 4.6 && p.width > 5.4) p.put('bench', 0, p.depth - 1.8, 0);
  },
};

/** Rooms with something to look at on the side walls. */
const PICTURED: ReadonlySet<Room['kind']> = new Set([
  'classroom',
  'lecture',
  'computer-lab',
  'science-lab',
  'reading',
  'study-room',
  'meeting',
  'lounge',
  'dining',
  'cafe',
  'fitness',
  'exercise',
  'games',
]);

/** Rooms that only get pictures on walls the furniture leaves bare. */
const BARE_ROOMS: ReadonlySet<Room['kind']> = new Set([
  'corridor',
  'servery',
  'workshop',
  'studio',
  'stacks',
  'lobby',
  'reception',
  'gallery',
]);
/** The least bare wall that gets a picture, and the room left between two. */
const BARE = 4;
const APART = 7;

/**
 * Pictures on whatever long wall between rooms is still bare. A room of an odd shape is furnished
 * as a rectangle, so its outer parts are missed until here.
 */
function dressWalls(layout: Layout, list: Furniture[]): void {
  const { width, depth } = furnitureSpec('painting');
  const offset = WALL_THICKNESS / 2 + depth / 2 + 0.01;
  for (const wall of layout.walls) {
    const across = wall.z1 === wall.z2;
    const [from, to] = across
      ? [Math.min(wall.x1, wall.x2), Math.max(wall.x1, wall.x2)]
      : [Math.min(wall.z1, wall.z2), Math.max(wall.z1, wall.z2)];
    if (to - from < BARE) continue;
    const count = Math.max(1, Math.floor((to - from) / APART));
    for (const side of [1, -1])
      for (let i = 0; i < count; i += 1) {
        const along = from + ((i + 0.5) * (to - from)) / count;
        const out = (across ? wall.z1 : wall.x1) + side * offset;
        const [x, z] = (across ? [along, out] : [out, along]).map((v) => Math.round(v * 100) / 100);
        const [ax, az] = across ? [0, side] : [side, 0];
        const inRoom = (reach: number, slip: number): boolean => {
          const px = x + ax * reach + az * slip;
          const pz = z + az * reach + ax * slip;
          return layout.rooms.some(
            (room) =>
              room.floor === wall.floor &&
              !room.locked &&
              (PICTURED.has(room.kind) || BARE_ROOMS.has(room.kind)) &&
              room.patches.some(
                (patch) => px > patch.minX && px < patch.maxX && pz > patch.minZ && pz < patch.maxZ,
              ),
          );
        };
        if (![-width / 2, 0, width / 2].every((slip) => inRoom(0.6, slip))) continue;
        const crowded = list.some((piece) => {
          if (piece.floor !== wall.floor) return false;
          const spec = furnitureSpec(piece.kind);
          const near = HUNG.has(piece.kind) ? 2.4 : 0.1;
          const [w, d] = piece.turn % 2 === 0 ? [spec.width, spec.depth] : [spec.depth, spec.width];
          const [pw, pd] = across ? [width, depth] : [depth, width];
          return (
            Math.abs(piece.x - x) < (w + pw) / 2 + (across ? near : 0.1) &&
            Math.abs(piece.z - z) < (d + pd) / 2 + (across ? 0.1 : near)
          );
        });
        const door = layout.doors.some(
          (each) => each.floor === wall.floor && Math.hypot(each.x - x, each.z - z) < 1.9,
        );
        if (crowded || door) continue;
        const turn = across ? (side > 0 ? 0 : 2) : side > 0 ? 1 : 3;
        const step = layout.risers.find(
          (each) =>
            each.floor === wall.floor &&
            x + ax * 0.3 >= each.minX &&
            x + ax * 0.3 <= each.maxX &&
            z + az * 0.3 >= each.minZ &&
            z + az * 0.3 <= each.maxZ,
        );
        const y = wall.floor * FLOOR_HEIGHT + (step?.height ?? 0);
        list.push({ kind: 'painting', x, z, turn, y, floor: wall.floor });
      }
  }
}

/** What a teaching lab is fitted out for, by the building it is in. */
function labOf({ name, building }: Layout, room: Room): 'chemistry' | 'biology' | 'care' {
  if (/health|nursing/i.test(name)) return room.index % 3 === 0 ? 'biology' : 'care';
  return hashString(`${building}:${room.floor}:${room.index}`) % 2 ? 'chemistry' : 'biology';
}

export function furnish(layout: Layout): Furniture[] {
  const list: Furniture[] = [];
  for (const room of layout.rooms) {
    if (room.locked) continue;
    const placer = new Placer(layout, room, list);
    if (placer.width < 2 || placer.depth < 2) continue;
    FURNISHERS[room.kind]?.(placer, layout);
    if (PICTURED.has(room.kind)) placer.pictures(room.kind === 'fitness' ? 6 : 4.2);
  }
  dressWalls(layout, list);
  // A seeded shuffle of wall art keeps neighbouring corridors from looking stamped.
  for (const piece of list)
    if (
      piece.kind === 'painting' &&
      hashString(`${layout.building}:${piece.x}:${piece.z}`) % 4 === 0
    )
      piece.kind = 'notice-board';
  for (const piece of list) {
    const use =
      piece.interact ?? usesOf(piece.kind, hashString(`${layout.building}:${piece.x}:${piece.z}`));
    if (use) piece.interact = use;
  }
  return list;
}
