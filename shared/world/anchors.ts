import type { Bounds } from '../core/movement';
import type { CampusId, Point, PropKind } from './types';

/**
 * Hand-placed game content on top of the map data: where people arrive, what stands on the plazas,
 * and where activities happen. Everything here sits on real open ground.
 */
export interface CampusAnchors {
  spawn: Point;
  spawnFacing: number;
  /** Paved circle that people arrive on. */
  plaza: { x: number; z: number; radius: number };
  shuttle: { x: number; z: number; facing: number };
  /** Generated trees and furniture stay out of these circles. */
  clear: { x: number; z: number; radius: number }[];
  props: { kind: PropKind; x: number; z: number; rotation: number }[];
  /** Retaining walls inside this area are seats that look at the stage. */
  terrace?: { area: Bounds; stage: Point; label: string };
  /** Pitch the shared ball lives on, with its long side along x. */
  pitch?: Pitch;
}

export interface Pitch {
  x: number;
  z: number;
  length: number;
  width: number;
  goalWidth: number;
  goalDepth: number;
}

export const PITCH: Pitch = {
  x: 145,
  z: 31,
  length: 56,
  width: 36,
  goalWidth: 7.32,
  goalDepth: 2,
};

export const ANCHORS: Record<CampusId, CampusAnchors> = {
  kennesaw: {
    // The small round plaza where the paths meet west of the Campus Green.
    spawn: [31.6, -5.6],
    spawnFacing: -Math.PI / 2,
    plaza: { x: 31.6, z: -5.6, radius: 4.5 },
    shuttle: { x: 32, z: -167, facing: Math.PI / 2 },
    clear: [
      { x: 31.6, z: -5.6, radius: 7 },
      { x: 32, z: -167, radius: 5 },
      // The service road past the student centre carries the shuttle.
      { x: 4, z: 1, radius: 3 },
      { x: -193, z: -112, radius: 12 },
      { x: 20.5, z: 3, radius: 3 },
      { x: 20.5, z: -14, radius: 3 },
    ],
    props: [
      { kind: 'board', x: 26.4, z: 1.4, rotation: Math.PI * 0.75 },
      { kind: 'food-cart', x: 21, z: -13, rotation: Math.PI / 2 },
      { kind: 'food-cart', x: 21, z: 2.6, rotation: Math.PI / 2 },
    ],
    terrace: {
      area: { minX: -181, maxX: -163, minZ: -128, maxZ: -98 },
      stage: [-195, -112],
      label: 'Terrace seat',
    },
  },
  marietta: {
    // North edge of the round plaza at the Globe, in front of the Administration Building.
    spawn: [47.5, -240],
    spawnFacing: 0,
    plaza: { x: 47, z: -253, radius: 14.5 },
    shuttle: { x: 54, z: -361, facing: 0 },
    clear: [
      { x: 47, z: -253, radius: 15 },
      { x: 54, z: -361, radius: 5 },
      { x: 145, z: 31, radius: 36 },
    ],
    props: [
      { kind: 'board', x: 38, z: -242, rotation: 0.6 },
      { kind: 'food-cart', x: 60, z: -243, rotation: -0.8 },
      { kind: 'goal', x: PITCH.x - PITCH.length / 2, z: PITCH.z, rotation: Math.PI / 2 },
      { kind: 'goal', x: PITCH.x + PITCH.length / 2, z: PITCH.z, rotation: -Math.PI / 2 },
    ],
    pitch: PITCH,
  },
};
