import type { BoxCollider, CircleCollider, Surface } from '../core/collision';
import type { Bounds, Vec3 } from '../core/movement';

export type Side = 'north' | 'south' | 'east' | 'west';

export type ZoneId =
  | 'campus'
  | 'union'
  | 'library'
  | 'founders'
  | 'innovation'
  | 'dining'
  | 'recreation'
  | 'perch'
  | 'bookstore';

export type BuildingCategory =
  'student-life' | 'academic' | 'dining' | 'recreation' | 'housing' | 'retail';

export type BuildingStyle = 'brick' | 'modern' | 'collegiate' | 'pavilion' | 'arena' | 'residence';

export interface Building {
  id: string;
  name: string;
  blurb: string;
  category: BuildingCategory;
  style: BuildingStyle;
  x: number;
  z: number;
  width: number;
  depth: number;
  floors: number;
  door: Side;
  wall: string;
  trim: string;
  roof: string;
  /** Zone entered through the front door; undefined for exterior-only buildings. */
  interior?: Exclude<ZoneId, 'campus'>;
  /** How the footprint relates to a real place. Nothing in OwlWorld is survey-verified. */
  provenance: 'approximated' | 'fictional';
}

export interface Path {
  from: [number, number];
  to: [number, number];
  width: number;
}

export interface Area extends Bounds {
  id: string;
  name: string;
  blurb: string;
  kind:
    'lawn' | 'plaza' | 'parking' | 'soccer' | 'basketball' | 'amphitheater' | 'gathering' | 'gate';
  provenance: 'approximated' | 'fictional';
}

export type PropKind =
  | 'tree-oak'
  | 'tree-pine'
  | 'tree-maple'
  | 'bush'
  | 'bench'
  | 'lamp'
  | 'trash'
  | 'bike-rack'
  | 'planter'
  | 'picnic-table'
  | 'sign'
  | 'bus-shelter'
  | 'car'
  | 'goal'
  | 'hoop'
  | 'banner'
  | 'food-cart'
  | 'hammock'
  | 'board'
  | 'bleacher';

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  /** Seeded 0..1 value for colour variation. */
  tint: number;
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
  | 'bed';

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
  name: string;
  indoor: boolean;
  spawn: Vec3;
  spawnFacing: number;
  bounds: Bounds;
  boxes: BoxCollider[];
  circles: CircleCollider[];
  surfaces: Surface[];
  interactables: Interactable[];
}
