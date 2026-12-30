import type { Bounds } from '../core/movement';
import type { Geographic } from './geo';

/** x, z, turn, scale. */
export type PropRow = [number, number, number, number];

export type BuildingStyle =
  | 'brick'
  | 'brick-glass'
  | 'glass'
  | 'concrete'
  | 'metal'
  | 'residence'
  | 'siding'
  | 'house'
  | 'commercial'
  | 'deck'
  | 'canopy'
  | 'gazebo'
  | 'grandstand'
  | 'shed';

export type BuildingProgram =
  | 'library'
  | 'student-center'
  | 'dining'
  | 'academic'
  | 'computing'
  | 'science'
  | 'engineering'
  | 'studio'
  | 'performance'
  | 'gallery'
  | 'recreation'
  | 'gym'
  | 'arena'
  | 'residence'
  | 'office'
  | 'none';

/** The generated campus files in `shared/world/data`. Rings and lines are flat x, z lists. */
export interface CampusData {
  id: string;
  name: string;
  origin: Geographic;
  bounds: Bounds;
  /** Metres above sea level of height 0. */
  elevation: number;
  terrain: {
    cell: number;
    minX: number;
    minZ: number;
    columns: number;
    rows: number;
    data: string;
  };
  boundary: number[];
  buildings: {
    id: string;
    /** Overture Maps id, the link back to the source data. */
    source: string;
    name?: string;
    number?: number;
    code?: string;
    /** Why nobody can go in. */
    closed?: string;
    /** A neighbour outside the university, drawn as a plain volume. */
    context?: boolean;
    /** Height or floors differ from the source because the source was missing or impossible. */
    adjusted?: boolean;
    ring: number[];
    floors: number;
    height: number;
    style: string;
    program: string;
    /** Height of the ground floor. */
    base: number;
    /** Door position on the wall and its outward normal. */
    door: number[];
    sign?: number[];
  }[];
  roads: { kind: string; name?: string; width: number; points: number[] }[];
  paths: { kind: string; width: number; points: number[] }[];
  areas: { kind: string; id?: string; name?: string; sport?: string; ring: number[] }[];
  lots: { name?: string; ring: number[] }[];
  /** x, z, turn for every parking stall. */
  stalls: number[];
  walls: number[][];
  stops: { name: string; x: number; z: number; turn: number }[];
  landmarks: { kind: string; name?: string; x: number; z: number; radius: number }[];
  props: Record<string, PropRow[]>;
}
