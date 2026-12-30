/** Dimensions and seats for every furniture piece; the client owns how each one looks. */
export interface FurnitureSpec {
  width: number;
  depth: number;
  height: number;
  /** Non-solid pieces (rugs, wall art) never block movement. */
  solid: boolean;
  seats?: { x: number; z: number; height: number; turn?: number }[];
}

const solid = (
  width: number,
  depth: number,
  height: number,
  seats?: FurnitureSpec['seats'],
): FurnitureSpec => ({ width, depth, height, solid: true, ...(seats ? { seats } : {}) });
const flat = (width: number, depth: number, height = 0.02): FurnitureSpec => ({
  width,
  depth,
  height,
  solid: false,
});

export const FURNITURE = {
  desk: solid(1.4, 0.7, 0.76),
  'student-desk': solid(0.7, 0.55, 0.76),
  chair: solid(0.5, 0.5, 0.46, [{ x: 0, z: 0, height: 0.46 }]),
  sofa: solid(2.3, 0.9, 0.44, [
    { x: -0.6, z: 0.08, height: 0.44 },
    { x: 0.6, z: 0.08, height: 0.44 },
  ]),
  armchair: solid(0.95, 0.9, 0.44, [{ x: 0, z: 0.06, height: 0.44 }]),
  beanbag: solid(0.9, 0.9, 0.36, [{ x: 0, z: 0, height: 0.36 }]),
  stool: solid(0.4, 0.4, 0.62, [{ x: 0, z: 0, height: 0.62 }]),
  'coffee-table': solid(1.2, 0.7, 0.4),
  'round-table': solid(1.2, 1.2, 0.76),
  'long-table': solid(3.2, 0.9, 0.76),
  'study-table': solid(3.2, 0.9, 0.76),
  bench: solid(3.2, 0.4, 0.46, [
    { x: -1.1, z: 0, height: 0.46 },
    { x: 0, z: 0, height: 0.46 },
    { x: 1.1, z: 0, height: 0.46 },
  ]),
  bookshelf: solid(2.6, 0.5, 2.3),
  'low-shelf': solid(2, 0.45, 1.1),
  counter: solid(3.4, 0.8, 1.05),
  'kitchen-counter': solid(3.4, 0.7, 0.95),
  'food-counter': solid(3.6, 1, 1.1),
  'computer-desk': solid(1.3, 0.7, 0.76),
  whiteboard: flat(4, 0.12, 2.4),
  lectern: solid(0.7, 0.5, 1.15),
  treadmill: solid(0.9, 2, 0.24),
  bike: solid(0.6, 1.2, 0.95),
  'weight-bench': solid(0.7, 1.5, 0.46, [{ x: 0, z: 0.3, height: 0.46 }]),
  'dumbbell-rack': solid(2.6, 0.6, 1.1),
  'climbing-wall': solid(7, 0.7, 5.5),
  locker: solid(2.4, 0.5, 2),
  bed: solid(1.1, 2.1, 0.55, [{ x: 0, z: 0.5, height: 0.55 }]),
  wardrobe: solid(1.1, 0.6, 2.1),
  dresser: solid(1, 0.5, 0.95),
  'floor-lamp': solid(0.3, 0.3, 1.7),
  plant: solid(0.55, 0.55, 1.5),
  vending: solid(1, 0.85, 2),
  fridge: solid(0.6, 0.6, 1.1),
  'pool-table': solid(2.6, 1.4, 0.86),
  arcade: solid(0.8, 0.85, 1.9),
  piano: solid(1.6, 0.7, 1.2),
  'notice-board': flat(2.2, 0.1, 2.2),
  'clothes-rack': solid(1.9, 0.7, 1.5),
  'book-table': solid(1.8, 1, 0.9),
  tv: flat(2, 0.12, 2.3),
  painting: flat(1.6, 0.08, 2.3),
  'server-rack': solid(0.8, 0.9, 2.1),
  workbench: solid(2.2, 0.9, 0.92),
  printer: solid(0.7, 0.7, 1.4),
  trash: solid(0.4, 0.4, 0.7),
  washer: solid(0.75, 0.7, 1),
  'rug-round': flat(3.6, 3.6),
  'rug-long': flat(5, 3),
  mat: flat(3, 2),
  'info-desk': solid(3.6, 0.9, 1.1),
  'lab-bench': solid(3, 1.1, 0.92),
  'fume-hood': solid(1.8, 0.8, 2.4),
  'conference-table': solid(3.6, 1.3, 0.75),
  'toilet-stall': solid(1, 1.5, 2.1),
  'sink-counter': solid(2.4, 0.6, 0.9),
  hoop: solid(0.4, 0.5, 3.4),
  stage: solid(12, 5, 0.9),
  'theatre-row': solid(3.3, 0.6, 0.46, [
    { x: -1.2, z: 0, height: 0.46 },
    { x: -0.4, z: 0, height: 0.46 },
    { x: 0.4, z: 0, height: 0.46 },
    { x: 1.2, z: 0, height: 0.46 },
  ]),
  bleachers: solid(6, 2.4, 1.2, [
    { x: -2, z: 0.7, height: 0.46 },
    { x: 0, z: 0.7, height: 0.46 },
    { x: 2, z: 0.7, height: 0.46 },
  ]),
  easel: solid(0.7, 0.6, 1.7),
  plinth: solid(0.7, 0.7, 1.1),
  'net-posts': solid(9, 0.1, 2.4),
  'pizza-oven': solid(2.6, 1.1, 2.3),
  grill: solid(3.2, 1, 2.4),
  'salad-bar': solid(3, 1.3, 1.5),
  'drink-station': solid(2.4, 0.75, 1.9),
  'tray-return': solid(2.2, 0.8, 2.1),
  till: solid(1.5, 0.8, 1.35),
  'espresso-bar': solid(3.4, 0.9, 1.5),
  'pastry-case': solid(1.6, 0.8, 1.35),
  'menu-board': flat(3, 0.1, 2.9),
  'projector-screen': flat(3.4, 0.14, 2.9),
  'water-fountain': flat(1, 0.42, 1.5),
  recycling: solid(1.5, 0.5, 1.1),
  'squat-rack': solid(1.9, 1.5, 2.4),
  'cable-machine': solid(3.2, 1, 2.3),
  rower: solid(0.6, 2.3, 0.9),
  'gym-mirror': flat(3.6, 0.06, 2.3),
  'ball-rack': solid(1.5, 0.5, 1.2),
  'microscope-bench': solid(3, 1.1, 0.92),
  skeleton: solid(0.6, 0.6, 1.8),
  'exam-bed': solid(1, 2.1, 0.8),
  'robot-cell': solid(2.4, 2.2, 2),
  'drafting-table': solid(1.4, 0.9, 1.05),
  'model-table': solid(2.2, 1.2, 1.2),
} satisfies Record<string, FurnitureSpec>;

export type FurnitureKind = keyof typeof FURNITURE;
export const furnitureSpec = (kind: FurnitureKind): FurnitureSpec => FURNITURE[kind];

/** How close somebody has to be to use a piece. */
export function usingRadius(kind: FurnitureKind): number {
  const { width, depth } = furnitureSpec(kind);
  return Math.min(1.5, Math.max(width, depth) / 2) + 1.4;
}
