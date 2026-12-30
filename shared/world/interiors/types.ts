import type { Bounds } from '../../core/movement';
import type { FurnitureKind } from '../furniture';
import type { BuildingProgram, BuildingStyle } from '../manifest';
import type { CampusId, Interactable, Point, ZoneId } from '../types';

/**
 * Interiors use their own frame: the front door is at 0, 0, its wall faces +Z, and the building
 * extends towards -Z. One unit is a metre, so a room is the size the real outline allows.
 */
export type RoomKind =
  | 'corridor'
  | 'lobby'
  | 'core'
  | 'classroom'
  | 'lecture'
  | 'computer-lab'
  | 'science-lab'
  | 'workshop'
  | 'studio'
  | 'office'
  | 'meeting'
  | 'reception'
  | 'lounge'
  | 'reading'
  | 'stacks'
  | 'study-room'
  | 'servery'
  | 'dining'
  | 'cafe'
  | 'bookstore'
  | 'games'
  | 'restroom'
  | 'court'
  | 'fitness'
  | 'climbing'
  | 'exercise'
  | 'lockers'
  | 'arena'
  | 'theatre'
  | 'rehearsal'
  | 'gallery'
  | 'bedroom'
  | 'sample-room'
  | 'kitchen'
  | 'laundry'
  | 'storage';

export type FloorFinish = 'carpet' | 'tile' | 'wood' | 'concrete' | 'rubber' | 'court';

export interface Room {
  /** Index in the floor's cell grid. */
  index: number;
  kind: RoomKind;
  name: string;
  floor: number;
  open: boolean;
  /** Nobody can go in: private rooms and plant rooms are only a door. */
  locked: boolean;
  /** Another room opens off this one, so its floor has to stay clear. */
  through: boolean;
  finish: FloorFinish;
  /** Whole-metre rectangles that cover the floor of the room. */
  patches: Bounds[];
  /** Largest clear rectangle, where furniture goes. */
  rect: Bounds;
  /** Quarter turns from +Z to the side people come in from. */
  front: number;
  center: Point;
}

export interface WallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  floor: number;
}

export interface InteriorDoor {
  id: string;
  x: number;
  z: number;
  floor: number;
  /** Index of the room it opens into. */
  room: number;
  /** Axis the wall runs along. */
  axis: 'x' | 'z';
  label: string;
  locked: boolean;
}

export interface Furniture {
  kind: FurnitureKind;
  x: number;
  z: number;
  /** Quarter turns counter-clockwise. Turn 0 faces +Z. */
  turn: number;
  y: number;
  floor: number;
  /** Overrides the generic interactable for this piece. */
  interact?: Partial<Interactable> & Pick<Interactable, 'kind' | 'label' | 'prompt'>;
  seatTag?: string;
}

/** A raised part of a floor, one step above the part in front of it. */
export interface Riser extends Bounds {
  floor: number;
  /** Height above the floor. */
  height: number;
}

/** The stair and lift that connect every floor at the same spot. */
export interface Core {
  bounds: Bounds;
  stairs: Bounds;
  axis: 'x' | 'z';
  /** The flight climbs towards the high edge of `stairs` along `axis`. */
  /** Missing where the building is too narrow for one. */
  lift?: Bounds;
  /** Where people wait for the lift. */
  liftFront?: Point;
  liftFacing?: number;
}

export interface Interior {
  zone: ZoneId;
  campus: CampusId;
  building: string;
  name: string;
  program: BuildingProgram;
  style: BuildingStyle;
  ring: Point[];
  bounds: Bounds;
  floors: number;
  floorHeight: number;
  walls: WallSegment[];
  doors: InteriorDoor[];
  rooms: Room[];
  furniture: Furniture[];
  risers: Riser[];
  core?: Core;
  /** Spot just inside the front door. */
  entry: Point;
}
