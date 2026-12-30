import type {
  BoxCollider,
  CircleCollider,
  SegmentCollider,
  SolidRing,
  Surface,
} from '../core/collision';
import type { Bounds, Vec3 } from '../core/movement';
import type { BuildingProgram, BuildingStyle } from './manifest';
import type { HeightGrid } from './terrain';

export type CampusId = 'kennesaw' | 'marietta';

/** The outdoors of a campus, or `<campus>/<building>` for the inside of one of its buildings. */
export type ZoneId = CampusId | `${CampusId}/${string}`;

export type Point = [number, number];

export type BuildingCategory =
  'student-life' | 'academic' | 'dining' | 'recreation' | 'housing' | 'services' | 'parking';

export interface Building {
  id: string;
  campus: CampusId;
  /** Undefined for sheds and for neighbours outside the university. */
  name?: string;
  number?: number;
  code?: string;
  closed?: string;
  context: boolean;
  adjusted: boolean;
  category: BuildingCategory;
  style: BuildingStyle;
  program: BuildingProgram;
  ring: Point[];
  bounds: Bounds;
  center: Point;
  floors: number;
  height: number;
  /** Ground floor height. */
  base: number;
  door: { x: number; z: number; nx: number; nz: number };
  sign?: Point;
  /** Zone entered through the front door; undefined when nobody can go in. */
  interior?: ZoneId;
}

export interface Way {
  kind: string;
  name?: string;
  width: number;
  points: Point[];
  road: boolean;
}

export interface Area {
  id?: string;
  name?: string;
  kind: 'lawn' | 'plaza' | 'wood' | 'pitch' | 'water' | 'parking';
  sport?: 'soccer' | 'tennis' | 'basketball' | 'baseball' | 'volleyball';
  ring: Point[];
  bounds: Bounds;
  center: Point;
}

export type PropKind =
  | 'tree-oak'
  | 'tree-pine'
  | 'tree-maple'
  | 'tree-myrtle'
  | 'bush'
  | 'bench'
  | 'lamp'
  | 'trash'
  | 'bike-rack'
  | 'planter'
  | 'sign'
  | 'bus-shelter'
  | 'car'
  | 'goal'
  | 'food-cart'
  | 'board';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
  /** Seeded 0..1 value for colour variation. */
  tint: number;
}

export interface Landmark {
  id: string;
  kind: 'fountain' | 'artwork';
  name: string;
  x: number;
  z: number;
  radius: number;
}

export type InteractableKind =
  | 'enter'
  | 'exit'
  | 'door'
  | 'seat'
  | 'sign'
  | 'computer'
  | 'inspect'
  | 'pickup'
  | 'shop'
  | 'station'
  | 'food'
  | 'board'
  | 'bed'
  | 'lift'
  | 'shuttle';

export interface Interactable {
  id: string;
  kind: InteractableKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  label: string;
  /** Verb shown in the prompt, for example "Sit". */
  prompt: string;
  /** Body text for signs and inspected objects. */
  text?: string;
  /** Destination for enter/exit. */
  zone?: ZoneId;
  /** Seat facing, or the direction faced after using a door. */
  facing?: number;
  /** Seat height above the floor. */
  seatHeight?: number;
  /** Quest and minigame hooks. */
  tag?: string;
  minigame?: MinigameId;
  item?: string;
}

export type MinigameId = 'quiz' | 'debug' | 'focus' | 'workout';

export interface Zone {
  id: ZoneId;
  campus: CampusId;
  name: string;
  indoor: boolean;
  spawn: Vec3;
  spawnFacing: number;
  bounds: Bounds;
  boxes: BoxCollider[];
  circles: CircleCollider[];
  surfaces: Surface[];
  segments: SegmentCollider[];
  rings: SolidRing[];
  terrain?: HeightGrid;
  interactables: Interactable[];
}
