import type { Building, CampusId, Point } from '../../../shared/world/types';
import type { SurfaceName } from '../render/textures';

/** How one wall of a building is laid out. */
export type WallMode =
  /** Windows cut into the wall, as the look describes. */
  | 'windows'
  /** Glass from the ground to the roof. */
  | 'curtain'
  /** Storeys of glass between metal bands, with sunshades. */
  | 'bands'
  /** One long window on every floor. */
  | 'ribbon'
  /** Shop-height glass below, windows above. */
  | 'open-ground'
  | 'blank'
  /** Shared with a taller neighbour, so never seen. */
  | 'none';

/**
 * How well a design is known. `photograph` means the listed features were read off a photograph of
 * the building, `description` that they come from a published text, and `type` that the front is a
 * plausible one for this kind of building and nothing more.
 */
export type Evidence = 'photograph' | 'description' | 'type';

export interface Look {
  wall: SurfaceName;
  tints: string[];
  /** Another material for the lowest floors. */
  lower?: { floors: number; wall: SurfaceName; tints: string[] };
  /** Another material from this floor up. */
  upper?: { from: number; wall: SurfaceName; tints: string[] };
  trim: string;
  frame: string;
  /** Tint of the panes: how much of each colour comes through. */
  glazing: string;
  bay: number;
  window: { width: number; height: number; sill: number; kind?: 'plain' | 'square' | 'slot' };
  /** Share of long walls given over to glass from floor to roof. */
  curtain: number;
  bands: boolean;
  /** Brick piers standing proud between the bays. */
  piers: boolean;
  /** The top storey is a strip of glass. */
  clerestory: boolean;
  roof: 'flat' | 'pitched';
  /** Edge of a flat roof: a stone cap, a stepped cornice, or a thin plate that overhangs. */
  crown: 'cap' | 'cornice' | 'plate';
  roofTint: string;
}

export interface Design extends Partial<Look> {
  evidence: Evidence;
  /** What the design is based on, for the coverage report. */
  known: string;
  /** Edges of the footprint by position in its outline, first and last, and how each is built. */
  walls?: WallRun[];
  /** Wall mode of every edge not listed. */
  otherwise?: WallMode;
  /** A place to live: balconies, a porch, and rain pipes. */
  home?: boolean;
  /** Parts of different heights. Without them the whole footprint rises as one block. */
  masses?: Mass[];
}

/** Which edges, how they are built, and what of when it is not the wall around them. */
export type WallRun = [from: number, to: number, mode: WallMode, made?: [SurfaceName, string]];

/** One volume of a building that is not a plain block. */
export interface Mass {
  /** Corners: a number is that corner of the mapped footprint, a pair is a point on the campus. */
  ring: (number | Point)[];
  floors: number;
  height: number;
  /** Metres above the ground floor where it starts. */
  lift?: number;
  look?: Partial<Look>;
  /** Metres the walls stand back from the ring. */
  inset?: number;
  /** Edges are counted along this ring. */
  walls?: WallRun[];
  otherwise?: WallMode;
}

const RED = ['#ffffff', '#f4e4da', '#e9d6cc', '#fbeee4', '#ddc9be'];
const BUFF = ['#ffffff', '#fbf2ea', '#f1e4d8', '#fff6ee'];
const CREAM = '#e2d3b4';

const look = (overrides: Partial<Look>): Look => ({
  wall: 'brick',
  tints: RED,
  trim: '#e6dfd1',
  frame: '#3a3f42',
  glazing: '#b9ccd0',
  bay: 3.7,
  window: { width: 1.7, height: 1.95, sill: 0.95 },
  curtain: 0,
  bands: true,
  piers: false,
  clerestory: false,
  roof: 'flat',
  crown: 'cap',
  roofTint: '#c9c8c4',
  ...overrides,
});

const LOOKS: Record<string, Look> = {
  brick: look({}),
  'brick-glass': look({ curtain: 0.42, window: { width: 2.1, height: 2.2, sill: 0.85 } }),
  glass: look({
    wall: 'panel',
    tints: ['#f4f2ec', '#dcdad4'],
    curtain: 0.86,
    trim: '#d5d6d4',
    frame: '#a4abaf',
  }),
  concrete: look({
    wall: 'precast',
    tints: ['#cfcbc3', '#c3bfb7'],
    trim: '#a9a69f',
    window: { width: 2.6, height: 1.8, sill: 1 },
    curtain: 0.2,
  }),
  metal: look({
    wall: 'metal',
    tints: ['#c9cbc8', '#b6bcbd', '#c8bda8'],
    bay: 6,
    window: { width: 1.4, height: 1, sill: 1.6 },
    bands: false,
    roof: 'pitched',
    roofTint: '#8c9294',
  }),
  residence: look({
    upper: { from: 2, wall: 'siding', tints: ['#c9bb9c', '#bdb196', '#cbc0a6'] },
    trim: '#efeae0',
    frame: '#efece4',
    bay: 3.1,
    window: { width: 1.25, height: 1.55, sill: 0.9 },
    roof: 'pitched',
    roofTint: '#6d665f',
  }),
  siding: look({
    wall: 'siding',
    tints: ['#c6b894', '#b3b5a4', '#c9bfa6', '#a9aca6'],
    trim: '#f0ece3',
    frame: '#f0ece3',
    bay: 3.1,
    window: { width: 1.2, height: 1.5, sill: 0.9 },
    bands: false,
    roof: 'pitched',
    roofTint: '#5f5a55',
  }),
  house: look({
    wall: 'siding',
    tints: ['#d9d0b8', '#b8bbae', '#c9b794', '#b3b3ac', '#dcd5c2'],
    trim: '#f4f1ea',
    frame: '#f4f1ea',
    bay: 3,
    window: { width: 1.05, height: 1.45, sill: 0.85 },
    bands: false,
    roof: 'pitched',
    roofTint: '#6a6560',
  }),
  commercial: look({
    wall: 'precast',
    tints: ['#d9cdb8', '#cfc8bb', '#c9b9a2'],
    bay: 5,
    window: { width: 3.4, height: 2.1, sill: 0.6 },
  }),
  shed: look({
    wall: 'siding',
    tints: ['#c7bfae', '#aeb0a8'],
    bay: 5,
    window: { width: 0.9, height: 0.8, sill: 1.4 },
    bands: false,
    roof: 'pitched',
    roofTint: '#5f5a55',
  }),
};

/** University buildings nobody has photographed for us still follow the brick of their campus. */
const CAMPUS_BRICK: Record<CampusId, Partial<Look>> = {
  kennesaw: { wall: 'brick-tan', tints: BUFF, trim: CREAM },
  marietta: { wall: 'brick', tints: ['#f6e2d6', '#e8d0c4', '#ffeadc'], trim: '#ddd5c6' },
};

const PHOTO = 'Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0)';
const SITE = 'Photographs on kennesaw.edu, looked at and not copied';
/** The same design for several buildings of one group. */
const group = (campus: CampusId, ids: readonly string[], design: Design): Record<string, Design> =>
  Object.fromEntries(ids.map((id) => [`${campus}/${id}`, design]));
const numbered = (name: string, numbers: readonly number[]): string[] =>
  numbers.map((n) => `${name}-${n}`);
const hundreds = (count: number): number[] =>
  Array.from({ length: count }, (_, i) => (i + 1) * 100);

const VILLAGE: Design = {
  evidence: 'photograph',
  known: `Golden brick below, cream walls with white cornices above, long brown roofs. ${SITE}, seen from one side of the group`,
  home: true,
  wall: 'brick-tan',
  tints: ['#e9b684', '#dcaa7c', '#c98f6c'],
  upper: { from: 3, wall: 'precast', tints: ['#f0dfb4', '#ecd9ae', '#efe3c4'] },
  trim: '#efe6cf',
  frame: '#f1ede1',
  window: { width: 1.9, height: 1.75, sill: 0.8 },
  bay: 3.3,
  bands: true,
  roof: 'pitched',
  roofTint: '#5f5046',
};
const SUITES: Design = {
  ...VILLAGE,
  known: `Dark red brick for two storeys, cream above, brown roofs. ${SITE}. Which blocks of the village are the suites is our reading`,
  wall: 'brick',
  tints: ['#a88a86', '#b09490'],
  upper: { from: 2, wall: 'precast', tints: ['#efe1c2'] },
};
const HORNET: Design = {
  roof: 'flat',
  upper: undefined,
  roofTint: '#c9c8c4',
  evidence: 'photograph',
  known: `Dark red brick with grey-brown panels between, white window frames in groups, thin roof edges. ${SITE}`,
  wall: 'brick',
  tints: ['#c9a79d'],
  trim: '#dcdad4',
  frame: '#eceae4',
  glazing: '#a9bcb8',
  window: { width: 2.2, height: 1.9, sill: 0.7 },
  bay: 3.6,
  bands: false,
  crown: 'plate',
};

const COLUMNS: Design = {
  evidence: 'photograph',
  known: `Red brick houses with white gables and white columns at the doors. ${SITE}, two houses of the group`,
  home: true,
  wall: 'brick',
  tints: ['#e6d0c6', '#d9c2b8', '#efe0d8'],
  trim: '#f4f2ec',
  frame: '#f4f2ec',
  window: { width: 1.1, height: 1.7, sill: 0.7 },
  bay: 3,
  bands: false,
  roof: 'pitched',
  roofTint: '#8b7f73',
};

/** Fronts drawn for one building each. */
export const DESIGNS: Record<string, Design> = {
  'kennesaw/kennesaw-hall': {
    evidence: 'photograph',
    known: `Sand-coloured tower with open corners on the top floor under a dark barrel roof, long tan brick wings with a strip of glass on top, a low round pavilion of glass. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#ffe9d2'],
    trim: '#e3cfa9',
    frame: '#2e3336',
    glazing: '#8fa9ae',
    window: { width: 2.7, height: 2.1, sill: 0.95 },
    bay: 4.1,
    bands: false,
    masses: [
      {
        ring: [
          [201, -16.3],
          [246.5, -16.5],
          [246.7, 7.2],
          [201, 7.4],
        ],
        floors: 4,
        height: 16.2,
        look: {
          wall: 'precast',
          tints: ['#e6cfae'],
          trim: '#e4d2b4',
          window: { width: 3.2, height: 2.3, sill: 0.8 },
          bay: 4,
          bands: true,
        },
      },
      {
        ring: [32, 0, 1, 4, 5, 6, 7, 8, 9, 10],
        floors: 2,
        height: 9,
        walls: [
          [9, 9, 'none'],
          [0, 0, 'open-ground'],
        ],
      },
      {
        ring: [32, 0, 1, 4, 5, 6, 7, 8, 9, 10],
        inset: 1.6,
        lift: 8.2,
        floors: 1,
        height: 4,
        look: { wall: 'metal', tints: ['#8d9396'], crown: 'plate', roofTint: '#74797c' },
        walls: [[9, 9, 'none']],
        otherwise: 'curtain',
      },
      {
        ring: [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
        floors: 1,
        height: 5.4,
        look: { crown: 'plate', trim: '#dedfdc', roofTint: '#d9d8d3' },
        walls: [[17, 17, 'none']],
        otherwise: 'curtain',
      },
    ],
  },
  'kennesaw/bagwell-education-building': {
    evidence: 'photograph',
    known: `Round front of silver metal and glass with rows of metal sunshades, tan brick wings with paired windows. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#ffe6cd'],
    trim: '#cfd3d4',
    frame: '#8b9599',
    glazing: '#9cc0c8',
    window: { width: 1.3, height: 1.7, sill: 1 },
    bay: 3.2,
    bands: false,
    masses: [
      {
        ring: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 0, 1],
        floors: 4,
        height: 15.6,
        walls: [
          [13, 13, 'none'],
          [12, 12, 'curtain'],
        ],
      },
      {
        ring: [1, 2, 3, 4, 5, 6, 7, 8, 9],
        floors: 4,
        height: 17,
        look: { wall: 'panel', tints: ['#c3c9cb'] },
        walls: [
          [0, 6, 'bands'],
          [7, 7, 'open-ground'],
        ],
      },
    ],
  },
  'kennesaw/burruss-building': {
    evidence: 'photograph',
    known: `Tan brick with two cream bands, a long front wing with rounded ends and slits of glass, a stepped block behind, and a glazed hall under a barrel roof between them. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#ffe8cf'],
    trim: '#f1e6cf',
    frame: '#3b4246',
    glazing: '#94aeb8',
    window: { width: 1.7, height: 1.8, sill: 1 },
    bay: 4.2,
    bands: true,
    crown: 'cornice',
    masses: [
      {
        ring: [
          ...[46, 47, 48, 49, 50, 51, 52, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          ...[17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
        ],
        floors: 4,
        height: 16.4,
        look: { window: { width: 1.5, height: 1.9, sill: 0.9 } },
        walls: [
          [38, 38, 'none'],
          [18, 18, 'curtain'],
        ],
      },
      {
        ring: [32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45],
        floors: 3,
        height: 13.2,
        look: { window: { width: 2.6, height: 1.9, sill: 0.9 } },
        walls: [[13, 13, 'none']],
      },
      {
        ring: [31, 32, 45, 46],
        floors: 4,
        height: 17,
        look: { bands: false, frame: '#6d7579' },
        walls: [
          [1, 1, 'none'],
          [3, 3, 'none'],
        ],
        otherwise: 'curtain',
      },
    ],
  },
  'kennesaw/social-sciences-building': {
    evidence: 'photograph',
    known: `Red-brown brick on a tan base, pairs of small square windows, a long box window with a pale frame on the third floor, a tall glazed stair at the corner under a thin roof. ${SITE}`,
    wall: 'brick',
    tints: ['#d9bcb2'],
    lower: { floors: 1, wall: 'brick-tan', tints: ['#f0cfb4'] },
    trim: '#c9b49c',
    frame: '#4c5559',
    glazing: '#8fb0cc',
    window: { width: 1.05, height: 1.05, sill: 1.35, kind: 'square' },
    bay: 2.9,
    curtain: 0,
    bands: false,
    walls: [
      [0, 1, 'curtain'],
      [2, 2, 'windows', ['brick-tan', '#f0cfb4']],
      [18, 19, 'curtain'],
      [17, 17, 'open-ground'],
    ],
  },
  'kennesaw/academic-learning-center': {
    evidence: 'photograph',
    known: `Golden brick over a dark recessed base, narrow slots of window that shift from floor to floor, a glass corner on the roof, a dark block beside the door. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#ffdcb0'],
    lower: { floors: 1, wall: 'stone', tints: ['#6a6560'] },
    trim: '#d9b787',
    frame: '#2b2f31',
    glazing: '#7f979d',
    window: { width: 1.1, height: 3.4, sill: 0.25, kind: 'slot' },
    bay: 2.6,
    bands: false,
    crown: 'cap',
    walls: [
      [9, 9, 'open-ground'],
      [7, 8, 'blank', ['stone', '#6a6560']],
      [10, 11, 'curtain'],
      [5, 6, 'blank', ['stone', '#6a6560']],
    ],
  },
  'kennesaw/the-commons': {
    evidence: 'photograph',
    known: `Round cream entrance with tall columns and a wide curved eave under a steel ring, tan-rose brick walls on a stone base. ${SITE}. Terraces from the builder's project page`,
    wall: 'brick-tan',
    tints: ['#f5d6c1'],
    trim: '#ecdfc4',
    frame: '#3f4649',
    glazing: '#9db7bd',
    window: { width: 2.8, height: 2.8, sill: 0.7 },
    bay: 5,
    bands: false,
    crown: 'plate',
    masses: [
      {
        ring: [
          ...[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
          ...[32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 0, 1, 2, 3, 4],
        ],
        floors: 2,
        height: 10.6,
        walls: [
          [37, 37, 'none'],
          [3, 17, 'curtain'],
        ],
      },
      {
        ring: [4, 5, 6, 7, 8, 9, 10, 11],
        floors: 2,
        height: 12,
        walls: [
          [7, 7, 'none'],
          [0, 6, 'curtain'],
        ],
      },
    ],
  },
  'kennesaw/prillaman-health-sciences': {
    evidence: 'photograph',
    known: `Orange-tan brick hall, a curved glass end with metal sunshades, and a brick box on columns with a strip of glass under a deep flat roof. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#f8d3b6'],
    trim: '#dfdfda',
    frame: '#4b5458',
    glazing: '#93b0b8',
    window: { width: 3.4, height: 1.7, sill: 1 },
    bay: 4.4,
    bands: false,
    crown: 'plate',
    masses: [
      {
        ring: [
          ...[8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29],
          ...[30, 31, 32, 2],
        ],
        floors: 5,
        height: 19.4,
        walls: [
          [25, 25, 'none'],
          [3, 3, 'open-ground'],
        ],
      },
      {
        ring: [2, 3, 4, 5, 6, 7, 8],
        floors: 4,
        height: 16.5,
        walls: [[6, 6, 'none']],
        otherwise: 'bands',
      },
      {
        ring: [32, 33, 34, 0, 1, 2],
        floors: 3,
        height: 12.4,
        look: { clerestory: true },
        walls: [
          [5, 5, 'none'],
          [0, 4, 'open-ground'],
        ],
      },
    ],
  },
  'marietta/atrium-building': {
    evidence: 'photograph',
    known: `Rose brick with cream bands, wide windows in groups, and square towers either side of the entrance whose tops stand open to the sky. ${SITE}`,
    wall: 'brick',
    tints: ['#ffe6dc'],
    trim: '#ecdcc8',
    frame: '#2f4a4e',
    glazing: '#8fb3b6',
    window: { width: 3, height: 1.8, sill: 0.95 },
    bay: 4,
    bands: true,
    crown: 'cap',
    masses: [
      {
        ring: [...[0, 1, 2, 3, 4, 7, 8, 11, 12, 13, 14, 15, 16, 17, 20, 21, 24, 25, 26]],
        floors: 3,
        height: 12.2,
        walls: [
          [5, 5, 'ribbon'],
          [14, 14, 'ribbon'],
        ],
      },
      {
        ring: [4, 5, 6, [39.4, 8.8], [39.4, -1.4]],
        floors: 4,
        height: 15.4,
      },
      {
        ring: [9, 10, 11, [38.2, 35.8], [38.2, 26.1]],
        floors: 3,
        height: 12.4,
      },
      { ring: [22, 23, 24, [17, -1.7], [17, 9.2]], floors: 3, height: 12.4 },
      { ring: [18, 19, 20, [17, 25.5], [17, 35.8]], floors: 3, height: 12.4 },
    ],
  },
  'marietta/johnson-library': {
    evidence: 'photograph',
    known: `Large plain walls of red brick and a dark recessed entrance under a white beam. ${SITE}, the entrance only. The long curved wall is ours`,
    wall: 'brick',
    tints: ['#ecd3c9'],
    trim: '#e5dfd2',
    frame: '#41484b',
    glazing: '#93aaa9',
    bands: false,
    bay: 5.2,
    window: { width: 1.3, height: 2.6, sill: 0.6 },
    walls: [
      [7, 13, 'windows'],
      [4, 4, 'blank'],
      [3, 3, 'blank'],
      [5, 6, 'blank'],
    ],
    crown: 'cap',
  },
  'marietta/wilson-student-center': {
    evidence: 'photograph',
    known: `Low red brick, a wide entrance porch under a curved gable of white ribbed metal, green-tinted windows. ${SITE}`,
    wall: 'brick',
    tints: ['#f0cdbf'],
    trim: '#efe9dc',
    frame: '#f0efea',
    glazing: '#8fb5a6',
    curtain: 0,
    bands: false,
    bay: 4.4,
    window: { width: 2.8, height: 1.5, sill: 1.2 },
    crown: 'cap',
    masses: [
      {
        ring: Array.from({ length: 24 }, (_, i) => i),
        floors: 1,
        height: 5.2,
        walls: [
          [21, 21, 'open-ground'],
          [6, 8, 'open-ground'],
        ],
      },
      {
        ring: Array.from({ length: 24 }, (_, i) => i),
        inset: 7,
        lift: 4,
        floors: 1,
        height: 4.4,
        look: { wall: 'metal', tints: ['#eef0ee'] },
        otherwise: 'blank',
      },
    ],
  },
  'marietta/engineering-technology-center': {
    evidence: 'photograph',
    known: `Two storeys of glass in a white frame, resting on a base of dark brick that steps down the slope. ${SITE}`,
    wall: 'brick',
    tints: ['#9c8279'],
    trim: '#eceeed',
    frame: '#dfe2e2',
    glazing: '#b4cbcf',
    bands: false,
    bay: 5.4,
    window: { width: 4, height: 1.9, sill: 1 },
    crown: 'plate',
    masses: [
      {
        ring: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        floors: 2,
        height: 8.4,
        walls: [
          [3, 3, 'open-ground'],
          [4, 5, 'ribbon'],
        ],
      },
      {
        ring: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        lift: 7.6,
        floors: 2,
        height: 9.4,
        look: { wall: 'panel', tints: ['#eceeed'] },
        otherwise: 'curtain',
      },
    ],
  },
  'marietta/stingers': {
    evidence: 'photograph',
    known: `Red brick corner tower with a glass corner under a white roof that sweeps up, long low windows beside it. ${SITE}. The curved dining room follows the footprint`,
    wall: 'brick',
    tints: ['#f3c8b9'],
    trim: '#ecebe5',
    frame: '#dcdedd',
    glazing: '#9fbcb9',
    curtain: 0,
    bands: false,
    window: { width: 2.6, height: 2.5, sill: 0.6 },
    bay: 4.2,
    crown: 'plate',
    masses: [
      {
        ring: [0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        floors: 1,
        height: 6,
        walls: [
          [0, 0, 'curtain'],
          [1, 1, 'none'],
          [2, 12, 'curtain'],
        ],
      },
      {
        ring: [1, 2, 3, 4],
        floors: 2,
        height: 8.6,
        look: { crown: 'cap' },
        walls: [
          [3, 3, 'blank'],
          [0, 1, 'curtain'],
          [2, 2, 'windows'],
        ],
      },
    ],
  },
  'kennesaw/science-building': {
    evidence: 'photograph',
    known: `Rose-tan panelled walls with thin joints, broad groups of window with pale bands between the floors, few openings below, a stack of curved pale canopies over the entrance in the inner corner. ${SITE}, one side of the building`,
    wall: 'brick-tan',
    tints: ['#e2cdbf'],
    lower: { floors: 1, wall: 'brick-tan', tints: ['#d6bfb0'] },
    trim: '#e3d9c8',
    frame: '#d9d8d0',
    glazing: '#8fb1c4',
    window: { width: 4.6, height: 2.7, sill: 0.6 },
    bay: 6.4,
    curtain: 0,
    piers: false,
    clerestory: false,
    bands: false,
    crown: 'cap',
    walls: [
      [16, 19, 'windows'],
      [20, 20, 'open-ground'],
      [21, 24, 'blank'],
      [26, 28, 'curtain'],
      [29, 31, 'open-ground'],
      [35, 35, 'blank'],
    ],
  },
  'kennesaw/science-laboratory': {
    evidence: 'photograph',
    known: `Tan brick with cream bands, tall windows in twos, and a wall of glass behind rows of metal blades beside the pond court. ${SITE}, the court side only`,
    wall: 'brick-tan',
    tints: ['#ecdcc8'],
    trim: '#ece2cd',
    frame: '#b9bebf',
    glazing: '#a9c3bd',
    window: { width: 2.1, height: 2.6, sill: 0.5 },
    bay: 4.6,
    curtain: 0,
    piers: false,
    bands: true,
    crown: 'plate',
    walls: [
      [1, 1, 'curtain'],
      [22, 22, 'windows'],
      [23, 23, 'curtain'],
      [13, 13, 'curtain'],
    ],
  },
  'kennesaw/bailey-performance-center': {
    evidence: 'photograph',
    known: `Almost windowless walls of patterned golden panels, a small doorway, and a plain pale stage house rising behind. ${SITE}, one side by night, so the daylight colour is our reading`,
    wall: 'precast',
    tints: ['#cdb48c'],
    trim: '#bfa67e',
    frame: '#5a4a35',
    glazing: '#d9c08f',
    bands: false,
    curtain: 0,
    crown: 'cap',
    masses: [
      {
        ring: Array.from({ length: 18 }, (_, i) => i),
        floors: 2,
        height: 10,
        otherwise: 'blank',
        walls: [[9, 9, 'open-ground']],
      },
      {
        ring: [
          [-104, -306],
          [-104, -276],
          [-76, -276],
          [-76, -306],
        ],
        lift: 9.6,
        floors: 1,
        height: 5.2,
        look: { wall: 'panel', tints: ['#e4e3df'], trim: '#d6d5d0' },
        otherwise: 'blank',
      },
    ],
  },
  'kennesaw/visual-arts-building': {
    evidence: 'photograph',
    known: `Grey split-faced block, green-tinted glass from ground to roof in a pale grid beside the door, and a porch on dark steel posts. ${SITE}, the entrance only`,
    wall: 'stone',
    tints: ['#b9b7b4'],
    upper: { from: 2, wall: 'brick-tan', tints: ['#e6d2c0'] },
    trim: '#a9a7a2',
    frame: '#e8eae8',
    glazing: '#86b3a4',
    window: { width: 2.6, height: 1.4, sill: 1.5 },
    bay: 5,
    curtain: 0,
    piers: false,
    bands: false,
    crown: 'cap',
    masses: [
      {
        // Two corners more than the map, so that the glass can stop beside the door.
        ring: [0, 1, 2, 3, 4, 5, 6, [-242.1, -224.1], 7],
        floors: 3,
        height: 12.7,
        walls: [
          [7, 8, 'curtain'],
          [2, 3, 'curtain'],
        ],
      },
    ],
  },
  'kennesaw/convocation-center': {
    evidence: 'photograph',
    known: `Broad plain walls of orange-tan brick with upright joints, a tall prow of green glass with a stone pier at the door, a strip of high windows, and a pale roof that sails over the entrance. ${SITE}, the entrance corner only`,
    wall: 'brick-tan',
    tints: ['#efd6b8'],
    trim: '#e9e6dd',
    frame: '#dfe4e3',
    glazing: '#83b5ae',
    curtain: 0,
    piers: true,
    bands: false,
    bay: 7,
    crown: 'cap',
    masses: [
      {
        ring: [
          ...Array.from({ length: 22 }, (_, i) => i),
          [178.1, 155.6],
          [178.1, 141.6],
          ...Array.from({ length: 6 }, (_, i) => i + 22),
        ],
        floors: 2,
        height: 9.6,
        otherwise: 'blank',
        walls: [
          [22, 22, 'curtain'],
          [16, 16, 'open-ground'],
        ],
      },
      {
        ring: [
          [186, 106],
          [186, 160],
          [250, 160],
          [250, 106],
        ],
        lift: 9.2,
        floors: 1,
        height: 5,
        look: { wall: 'panel', tints: ['#eeeeea'], piers: false },
        otherwise: 'curtain',
      },
    ],
  },
  'kennesaw/austin-residence-complex-town-hall': {
    evidence: 'photograph',
    known: `White boards, arched windows either side of double doors, a clock in the gable, and a square steeple with a dark cap. ${SITE}, the front only`,
    wall: 'siding',
    tints: ['#f4f2ec'],
    trim: '#f7f5ef',
    frame: '#3b4247',
    window: { width: 1.7, height: 1.9, sill: 0.7 },
    bay: 3.6,
    bands: false,
    roof: 'pitched',
    roofTint: '#6d7075',
  },
  'marietta/academic-building': {
    evidence: 'photograph',
    known: `Orange-red brick with upright brick bands, low at the door and taller behind, small dark windows, and a canopy of white steel struts on two round columns. ${SITE}, the entrance only`,
    wall: 'brick',
    tints: ['#dcbca8'],
    trim: '#a86c50',
    frame: '#2f2c2a',
    glazing: '#7d8a8d',
    curtain: 0,
    piers: false,
    bands: false,
    window: { width: 2.4, height: 1.1, sill: 1.5 },
    bay: 4.4,
    crown: 'cap',
    masses: [
      {
        ring: Array.from({ length: 22 }, (_, i) => i),
        floors: 1,
        height: 5,
        otherwise: 'windows',
        walls: [
          [9, 9, 'curtain'],
          [1, 8, 'blank'],
          [10, 12, 'blank'],
        ],
      },
      {
        // The auditorium and the classrooms behind it.
        ring: Array.from({ length: 22 }, (_, i) => i),
        inset: 3.2,
        lift: 4.6,
        floors: 2,
        height: 9,
      },
    ],
  },
  'kennesaw/carmichael-student-center': {
    evidence: 'photograph',
    known: `Low tan walls with cream bands, a gate of cream columns and grey steel arches, a round tower, a barrel roof. ${PHOTO}`,
    wall: 'brick-tan',
    tints: ['#ffefdf'],
    trim: CREAM,
    frame: '#5a6062',
    window: { width: 1.3, height: 1.8, sill: 0.9 },
    curtain: 0,
    bay: 4.3,
    crown: 'cornice',
    walls: [[17, 25, 'ribbon']],
  },
  'kennesaw/sturgis-library': {
    evidence: 'photograph',
    known: `Plain tan brick with long strips of window and a glazed corner. Seen in one photograph believed to show it. ${PHOTO}`,
    wall: 'brick-tan',
    tints: ['#f6e0cd'],
    trim: '#cbb294',
    frame: '#7b8689',
    glazing: '#a3b9bb',
    window: { width: 6.2, height: 1.45, sill: 1.15 },
    bay: 8.4,
    bands: false,
    otherwise: 'windows',
  },
  'kennesaw/siegel-recreation-center': {
    evidence: 'photograph',
    known: `Tan brick piers with glass between them under a row of tilted roofs. ${PHOTO}, seen from a distance`,
    wall: 'brick-tan',
    tints: ['#f8e3d2'],
    trim: '#9aa3a7',
    frame: '#6c777c',
    glazing: '#9fb9c4',
    window: { width: 2.6, height: 3.4, sill: 0.8 },
    bay: 5,
    piers: true,
    bands: false,
    curtain: 0.3,
    crown: 'plate',
    walls: [
      [13, 13, 'curtain'],
      [15, 15, 'curtain'],
      [17, 17, 'curtain'],
      [19, 19, 'curtain'],
      [21, 21, 'curtain'],
    ],
  },
  'kennesaw/zuckerman-museum': {
    evidence: 'description',
    known:
      'Black block below, white metal panels above, a glass corner at the entrance. Architect Magazine',
    wall: 'panel',
    tints: ['#f6f7f6'],
    lower: { floors: 1, wall: 'stone', tints: ['#2c2b2b'] },
    trim: '#eceeed',
    frame: '#2b2e30',
    glazing: '#c3d2d2',
    window: { width: 1.2, height: 2.6, sill: 0.4 },
    curtain: 0,
    bands: false,
    otherwise: 'blank',
    walls: [
      [1, 3, 'curtain'],
      [4, 7, 'curtain'],
    ],
  },
  'kennesaw/english-building': {
    evidence: 'description',
    known: 'Brick with many windows. Clio walking tour',
    wall: 'brick-tan',
    tints: ['#fdeada'],
    window: { width: 1.9, height: 2, sill: 0.9 },
    bay: 3.1,
  },
  'marietta/architecture-building': {
    evidence: 'type',
    known: 'Exposed concrete frame, chosen by type',
    wall: 'precast',
    tints: ['#c9c4ba'],
    trim: '#aba69c',
    frame: '#2f3335',
    glazing: '#b4c4c2',
    piers: true,
    bands: false,
    bay: 4.8,
    window: { width: 3.7, height: 2.7, sill: 0.5 },
    walls: [
      [16, 16, 'ribbon'],
      [23, 23, 'ribbon'],
      [7, 7, 'curtain'],
    ],
  },
  'marietta/design-2': {
    evidence: 'description',
    known:
      'Brick laid as a patterned rain screen, set into a slope. Cooper Carry project page. Openings are ours',
    wall: 'brick',
    tints: ['#d9b9aa'],
    trim: '#6b6f70',
    frame: '#2d3133',
    glazing: '#aebfbe',
    bands: false,
    window: { width: 2.2, height: 2.6, sill: 0.4 },
    curtain: 0,
    crown: 'plate',
    walls: [[13, 13, 'curtain']],
  },
  'marietta/engineering-hornet-hub': {
    evidence: 'type',
    known: 'Chosen by type',
    wall: 'panel',
    tints: ['#c4cacd'],
    lower: { floors: 1, wall: 'brick', tints: ['#e6cfc2'] },
    trim: '#aeb5b8',
    frame: '#30363a',
    glazing: '#a3bfca',
    curtain: 0.5,
    bands: false,
    crown: 'plate',
  },
  'marietta/howell-hall': {
    roof: 'flat',
    upper: undefined,
    roofTint: '#c9c8c4',
    evidence: 'photograph',
    known: `Cream concrete frame of four storeys with brown strips, wide windows, and pierced screens beside the door. ${SITE}`,
    wall: 'precast',
    tints: ['#efe5cd'],
    trim: '#f3ead4',
    frame: '#2f3130',
    window: { width: 2.7, height: 1.6, sill: 1 },
    bay: 3.4,
    piers: true,
    bands: true,
    crown: 'plate',
  },
  'marietta/norton-hall': {
    roof: 'flat',
    upper: undefined,
    roofTint: '#c9c8c4',
    evidence: 'type',
    known: 'Drawn like Howell Hall next to it, which was photographed',
    wall: 'precast',
    tints: ['#e6dcc6'],
    trim: '#ece3cf',
    frame: '#34363a',
    window: { width: 2.5, height: 1.6, sill: 1 },
    bay: 3.3,
    piers: true,
    crown: 'cap',
  },
  'kennesaw/summit-south': {
    roof: 'flat',
    upper: undefined,
    roofTint: '#c9c8c4',
    evidence: 'photograph',
    known: `Dark tan brick over a glass ground floor, white metal panels framing big windows at the end. ${SITE}`,
    wall: 'brick-tan',
    tints: ['#d2b394'],
    lower: { floors: 1, wall: 'brick-tan', tints: ['#ffe2b4'] },
    trim: '#e9e3d6',
    frame: '#2c3033',
    glazing: '#8fa8b0',
    window: { width: 1.7, height: 2, sill: 0.8 },
    bay: 3.4,
    bands: false,
    crown: 'cap',
    masses: [
      {
        ring: [0, 1, 2, 3, 4, 5, 6, 7],
        floors: 5,
        height: 17.4,
        walls: [
          [3, 3, 'open-ground', ['panel', '#f1f2f1']],
          [0, 1, 'open-ground', ['panel', '#f1f2f1']],
          [7, 7, 'open-ground'],
          [2, 2, 'open-ground'],
        ],
      },
    ],
  },
  'marietta/hornet-village-100': {
    ...HORNET,
    walls: [
      [1, 1, 'windows', ['panel', '#8f8a83']],
      [3, 3, 'windows', ['panel', '#8f8a83']],
      [5, 5, 'curtain'],
      [11, 12, 'windows', ['panel', '#d8ccb4']],
      [14, 14, 'windows', ['panel', '#8f8a83']],
    ],
  },
  'marietta/hornet-village-200': {
    ...HORNET,
    walls: [
      [1, 1, 'windows', ['panel', '#8f8a83']],
      [3, 3, 'windows', ['panel', '#8f8a83']],
      [8, 8, 'curtain'],
    ],
  },
  ...group('marietta', numbered('commons', hundreds(6)), {
    evidence: 'photograph',
    known: `Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. ${SITE}, one block of the group`,
    home: true,
    wall: 'brick-tan',
    tints: ['#ffdbae'],
    lower: { floors: 1, wall: 'brick-tan', tints: ['#efbd90'] },
    trim: '#f0e6d2',
    frame: '#f2efe6',
    window: { width: 2.4, height: 1.75, sill: 0.75 },
    bay: 3.7,
    bands: false,
    roof: 'pitched',
    roofTint: '#4b4744',
  }),
  ...group('marietta', numbered('courtyard', [1000, 2000, 3000]), {
    evidence: 'photograph',
    known: `Red brick for two storeys, light orange brick above, white balconies, long hipped roofs. ${SITE}, one block of the group`,
    home: true,
    wall: 'brick',
    tints: ['#f4dcd2'],
    upper: { from: 2, wall: 'brick-tan', tints: ['#ffd3ac'] },
    trim: '#efe9dc',
    frame: '#f1eee6',
    window: { width: 1.5, height: 1.8, sill: 0.75 },
    bay: 3.6,
    bands: false,
    roof: 'pitched',
    roofTint: '#6b6058',
  }),
  ...group('marietta', numbered('university-columns', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), COLUMNS),
  ...group('kennesaw', numbered('ksu-place', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), {
    evidence: 'photograph',
    known: `Beige siding, white windows, dark stair openings, hipped taupe roofs. ${SITE}, from the air`,
    home: true,
    wall: 'siding',
    tints: ['#d6cfbd', '#d1c9b4'],
    trim: '#f1eee5',
    frame: '#f3f1ea',
    window: { width: 1.1, height: 1.5, sill: 0.85 },
    bay: 3.4,
    bands: false,
    roof: 'pitched',
    roofTint: '#a39482',
  }),
  ...group('kennesaw', numbered('austin-residence-complex', hundreds(14)), {
    evidence: 'photograph',
    known: `Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. ${SITE}, one side of the group`,
    home: true,
    wall: 'brick',
    tints: ['#eed8cd'],
    upper: { from: 2, wall: 'siding', tints: ['#d9ceb2', '#bccfc4', '#cf9f58', '#efe9da'] },
    trim: '#f3f1ea',
    frame: '#f3f1ea',
    window: { width: 1.3, height: 1.65, sill: 0.8 },
    bay: 3.2,
    bands: false,
    roof: 'pitched',
    roofTint: '#57585b',
  }),
  ...group(
    'kennesaw',
    ['deck-hall', 'east', 'north', 'tower', 'west'].map((name) => `university-village-${name}`),
    VILLAGE,
  ),
  ...group(
    'kennesaw',
    ['gate', 'south'].map((name) => `university-village-${name}`),
    SUITES,
  ),
};

export const designOf = ({ campus, id }: Building): Design | undefined =>
  DESIGNS[`${campus}/${id}`];

export function lookOf(building: Building, mass?: Mass): Look {
  const { style, campus, context, id } = building;
  const base = LOOKS[style] ?? LOOKS.brick;
  const local = !context && base.wall === 'brick' ? CAMPUS_BRICK[campus] : {};
  // Halls that share a style still differ in proportion, so no two neighbours look stamped out.
  const odd = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const varied =
    !context && (style === 'brick' || style === 'brick-glass')
      ? {
          piers: odd % 3 === 0,
          crown: (['cap', 'cornice', 'plate'] as const)[odd % 3],
          bay: base.bay + ((odd % 5) - 2) * 0.25,
          bands: odd % 4 !== 1,
        }
      : {};
  return { ...base, ...local, ...varied, ...designOf(building), ...mass?.look };
}

/** How the wall that starts at this corner of the outline is built. */
export function wallRun(building: Building, edge: number, mass?: Mass): WallRun {
  const design = mass ?? designOf(building);
  for (const run of design?.walls ?? []) {
    const [from, to] = run;
    if (from <= to ? edge >= from && edge <= to : edge >= from || edge <= to) return run;
  }
  return [edge, edge, design?.otherwise ?? 'windows'];
}
