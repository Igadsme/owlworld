import type { Building, CampusId } from '../../../shared/world/types';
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
  | 'blank';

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
  window: { width: number; height: number; sill: number; kind?: 'plain' | 'square' };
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
  walls?: [from: number, to: number, mode: WallMode][];
  /** Wall mode of every edge not listed. */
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
const VILLAGE: Design = {
  evidence: 'photograph',
  known: `Dark brick below, cream walls above, deep cornice. ${PHOTO}, one block of the group`,
  wall: 'brick',
  tints: ['#a98a86', '#b39088', '#a08480'],
  upper: { from: 3, wall: 'precast', tints: ['#efe3c8', '#e9dcc0'] },
  trim: '#e8dcc2',
  frame: '#efe9da',
  window: { width: 1.5, height: 1.7, sill: 0.85 },
  bay: 3.4,
  roof: 'flat',
  crown: 'cornice',
};

/** Fronts drawn for one building each. */
export const DESIGNS: Record<string, Design> = {
  'kennesaw/kennesaw-hall': {
    evidence: 'photograph',
    known: `Round front of glass and grey metal under a thin white roof, tan-rose brick wings with small square windows. ${PHOTO}`,
    wall: 'brick-tan',
    tints: ['#f7e0d2'],
    trim: '#d9cbb0',
    frame: '#8d979b',
    glazing: '#a9c9c6',
    window: { width: 1.5, height: 1.5, sill: 1.05, kind: 'square' },
    bay: 3.6,
    bands: false,
    crown: 'plate',
    walls: [
      [13, 29, 'bands'],
      [10, 12, 'ribbon'],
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
  'kennesaw/burruss-building': {
    evidence: 'photograph',
    known: `Tan brick with cream bands, a top storey of glass, and a stepped tower with a lantern over the middle. ${PHOTO}`,
    wall: 'brick-tan',
    tints: ['#ffecd8'],
    trim: '#efe4cc',
    frame: '#55606a',
    glazing: '#9dbbd6',
    window: { width: 1.7, height: 1.8, sill: 1 },
    bay: 3.9,
    clerestory: true,
    crown: 'cornice',
  },
  'kennesaw/social-sciences-building': {
    evidence: 'photograph',
    known: `Red-brown brick on a tan base, rows of small square windows, a tall glazed stair with a thin roof that overhangs. ${PHOTO}`,
    wall: 'brick',
    tints: ['#ffe2d4'],
    lower: { floors: 1, wall: 'brick-tan', tints: ['#ffeee2'] },
    trim: '#d8c3ab',
    frame: '#6f7a80',
    glazing: '#8fb0cc',
    window: { width: 1.05, height: 1.05, sill: 1.35, kind: 'square' },
    bay: 2.9,
    curtain: 0,
    bands: false,
    walls: [
      [18, 1, 'curtain'],
      [17, 17, 'open-ground'],
      [15, 15, 'ribbon'],
      [6, 9, 'open-ground'],
    ],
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
  'kennesaw/academic-learning-center': {
    evidence: 'description',
    known:
      'Five storeys of brick, glass, and metal panels under a plant room. Brasfield & Gorrie project page',
    wall: 'brick-tan',
    tints: ['#f2ddcf'],
    upper: { from: 4, wall: 'panel', tints: ['#c9cdcf'] },
    trim: '#c8ccce',
    frame: '#3c4346',
    glazing: '#a8c4c8',
    window: { width: 2.3, height: 2.5, sill: 0.7 },
    bay: 3.4,
    piers: true,
    bands: false,
    crown: 'plate',
    walls: [
      [7, 10, 'curtain'],
      [20, 21, 'bands'],
      [14, 16, 'curtain'],
    ],
  },
  'kennesaw/the-commons': {
    evidence: 'description',
    known: 'Stone, brick, stucco, and glass, with terraces on the upper floor. Choate project page',
    wall: 'brick-tan',
    tints: ['#fbe9da'],
    lower: { floors: 1, wall: 'stone', tints: ['#f7efe2'] },
    trim: '#e9dfca',
    frame: '#4b4f50',
    glazing: '#b6ccc8',
    window: { width: 3, height: 2.9, sill: 0.55 },
    bay: 4.6,
    piers: true,
    bands: true,
    crown: 'plate',
    walls: [
      [5, 13, 'curtain'],
      [0, 3, 'curtain'],
      [29, 30, 'curtain'],
      [43, 43, 'open-ground'],
    ],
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
  'kennesaw/prillaman-health-sciences': {
    evidence: 'type',
    known: 'Chosen by type',
    wall: 'brick-tan',
    tints: ['#f3ddcf'],
    trim: '#d9cfbd',
    piers: true,
    curtain: 0.3,
    glazing: '#a6c0c6',
    crown: 'plate',
  },
  'kennesaw/english-building': {
    evidence: 'description',
    known: 'Brick with many windows. Clio walking tour',
    wall: 'brick-tan',
    tints: ['#fdeada'],
    window: { width: 1.9, height: 2, sill: 0.9 },
    bay: 3.1,
  },
  'marietta/atrium-building': {
    evidence: 'type',
    known: 'Long brick wings either side of a tall glass hall, after its name',
    wall: 'brick',
    tints: ['#f3ddcf'],
    trim: '#d9d2c4',
    frame: '#454b4e',
    glazing: '#aac6c4',
    window: { width: 2.2, height: 1.9, sill: 0.95 },
    bay: 3.6,
    piers: true,
    bands: false,
    curtain: 0,
    crown: 'cornice',
    walls: [
      [4, 10, 'curtain'],
      [17, 23, 'curtain'],
    ],
  },
  'marietta/johnson-library': {
    evidence: 'type',
    known: 'Curved wall drawn as glass bands to follow the footprint',
    wall: 'brick',
    tints: ['#eed8ca'],
    trim: '#d8d0c0',
    frame: '#50575a',
    glazing: '#a9c2c0',
    bands: false,
    piers: true,
    bay: 4.2,
    window: { width: 1.5, height: 2.4, sill: 0.7 },
    walls: [
      [7, 13, 'bands'],
      [4, 4, 'open-ground'],
    ],
    crown: 'plate',
  },
  'marietta/wilson-student-center': {
    evidence: 'type',
    known: 'Chosen by type',
    wall: 'brick',
    tints: ['#f7e3d6'],
    lower: { floors: 1, wall: 'stone', tints: ['#e9ddcb'] },
    trim: '#dcd3c2',
    glazing: '#b1c7c5',
    curtain: 0.25,
    bay: 4.4,
    window: { width: 2.8, height: 2.6, sill: 0.6 },
    crown: 'plate',
    walls: [
      [21, 21, 'curtain'],
      [7, 8, 'curtain'],
    ],
  },
  'marietta/engineering-technology-center': {
    evidence: 'type',
    known: 'Size and three storeys from Tradeline. The front is chosen by type',
    wall: 'brick',
    tints: ['#efd9cb'],
    upper: { from: 3, wall: 'panel', tints: ['#b9bfc2'] },
    trim: '#b7bdc0',
    frame: '#3a4144',
    glazing: '#9fbcc6',
    bands: false,
    bay: 4,
    window: { width: 3, height: 1.9, sill: 1 },
    crown: 'plate',
    walls: [
      [2, 5, 'curtain'],
      [8, 8, 'ribbon'],
      [9, 9, 'curtain'],
    ],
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
  'marietta/stingers': {
    evidence: 'type',
    known: 'Round dining room drawn as glass to follow the footprint',
    wall: 'brick',
    tints: ['#fae7da'],
    lower: { floors: 1, wall: 'stone', tints: ['#efe4d3'] },
    trim: '#e2d9c8',
    glazing: '#b8cbc6',
    curtain: 0,
    bands: false,
    window: { width: 2.6, height: 2.5, sill: 0.6 },
    bay: 4.2,
    crown: 'plate',
    walls: [
      [4, 12, 'curtain'],
      [0, 0, 'open-ground'],
    ],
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
  ...Object.fromEntries(
    ['deck-hall', 'east', 'gate', 'north', 'south', 'tower', 'west'].map((name) => [
      `kennesaw/university-village-${name}`,
      VILLAGE,
    ]),
  ),
};

export const designOf = ({ campus, id }: Building): Design | undefined =>
  DESIGNS[`${campus}/${id}`];

export function lookOf(building: Building): Look {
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
  return { ...base, ...local, ...varied, ...designOf(building) };
}

/** Mode of the wall that starts at this corner of the outline. */
export function wallMode(building: Building, edge: number): WallMode {
  const design = designOf(building);
  for (const [from, to, mode] of design?.walls ?? [])
    if (from <= to ? edge >= from && edge <= to : edge >= from || edge <= to) return mode;
  return design?.otherwise ?? 'windows';
}
