/**
 * Builds public/assets/objects.glb from the CC0 models that objects.py downloads from Poly Haven.
 * These are only fetched when somebody first walks into a building.
 */
import path from 'node:path';
import { writePack, type Piece } from './pack';

const SOURCE = '.cache/assets/objects';

const shiny = true;
const PIECES: Record<string, Piece> = {
  // One of the two folding chairs that come with a table.
  'bistro-chair': {
    model: 'outdoor_table_chair_set_01',
    size: [0.46, 0.86, 0.52],
    skipNodes: /_table$|chair_02$/,
    turn: 0,
    triangles: [1800, 260],
    shiny,
  },
  'lounge-chair': {
    model: 'mid_century_lounge_chair',
    size: [0.86, 1, 0.94],
    turn: 0,
    triangles: [3400, 460],
    shiny,
  },
  ottoman: { model: 'Ottoman_01', size: [0.9, 0.42, 0.8], turn: 0, triangles: [1200, 160], shiny },
  'round-coffee-table': {
    model: 'coffee_table_round_01',
    size: [1.1, 0.4, 0.96],
    turn: 0,
    triangles: [1600, 220],
    shiny,
  },
  'lab-stool': {
    model: 'metal_stool_02',
    size: [0.4, 0.62, 0.4],
    turn: 0,
    triangles: [2000, 240],
    shiny,
  },
  'leafy-plant': {
    model: 'potted_plant_02',
    scale: 1.3,
    turn: 0,
    triangles: [7000, 1800],
    coarse: /dirt|pot$/,
  },
  succulent: {
    model: 'potted_plant_04',
    scale: 1,
    turn: 0,
    triangles: [2600, 420],
    coarse: /dirt|ground/,
  },
  sideboard: {
    model: 'modern_wooden_cabinet',
    size: [2, 0.72, 0.45],
    turn: 0,
    triangles: [3400, 420],
    shiny,
  },
  'drill-press': { model: 'drill_press_01', turn: 0, triangles: [4200, 520], shiny },
  vice: { model: 'bench_vice_01', turn: 0, triangles: [1500, 200], shiny },
  'tool-chest': { model: 'metal_tool_chest', turn: 0, triangles: [3000, 380], shiny },
  microscope: { model: 'industrial_microscope', turn: 0, triangles: [3600, 480], shiny },
  glassware: { model: 'chemistry_set', turn: 0, triangles: [6500, 900], shiny },
  burner: { model: 'bunsen_burner', turn: 0, triangles: [1500, 200], shiny },
  'fire-alarm': { model: 'fire_alarm', turn: 0, triangles: [900, 90] },
  extinguisher: {
    model: 'korean_fire_extinguisher_01',
    above: 0.17,
    turn: 0,
    triangles: [2600, 320],
  },
  croissant: { model: 'croissant', turn: 0, triangles: [500, 60] },
  cake: { model: 'carrot_cake', turn: 0, triangles: [900, 90] },
  'wet-floor': { model: 'WetFloorSign_01', turn: 0, triangles: [228, 60] },
  'globe-lamp': { model: 'modern_ceiling_lamp_01', turn: 0, triangles: [1500, 220] },
};

await writePack('objects', PIECES, (reader, model) =>
  reader.read(path.join(SOURCE, model, 'model.gltf')),
);
