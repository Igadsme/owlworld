/**
 * Builds public/assets/furniture.glb from the CC0 Poly Haven models that `npm run assets:fetch`
 * downloads: turned to face +Z, sized to the shared furniture catalogue, and cut to two levels.
 */
import fs from 'node:fs';
import path from 'node:path';
import { writePack, type Piece } from './pack';

const SOURCE = '.cache/assets/fitout-assets/package/models';

const PIECES: Record<string, Piece> = {
  chair: {
    model: 'chair.shell-stacking-lite',
    size: [0.5, 0.86, 0.56],
    turn: 2,
    triangles: [1500, 260],
  },
  sofa: { model: 'sofa.two-seat-lite', size: [2.3, 0.78, 0.92], turn: 2, triangles: [2700, 500] },
  armchair: {
    model: 'chair.arm-modern-lite',
    size: [0.86, 0.94, 0.92],
    turn: 2,
    triangles: [2600, 420],
  },
  stool: {
    model: 'stool.bar-metal-lite',
    size: [0.42, 0.9, 0.44],
    turn: 2,
    triangles: [1500, 260],
  },
  'coffee-table': {
    model: 'table.coffee-rect-lite',
    size: [1.2, 0.4, 0.66],
    turn: 1,
    triangles: [1200, 200],
  },
  plant: {
    model: 'plant.floor-tall-lite',
    size: [0.66, 1.5, 0.7],
    turn: 0,
    triangles: [9000, 2400],
  },
  'low-shelf': {
    model: 'cabinet.wood-modern-lite',
    size: [2, 0.8, 0.45],
    turn: 2,
    triangles: [2600, 400],
  },
  'painting-0': {
    model: 'art.frame-landscape-lite',
    size: [1.5, 1, 0.05],
    turn: 0,
    triangles: [700, 90],
    skip: ['glass'],
  },
  'painting-1': {
    model: 'art.frame-portrait-lite',
    size: [0.86, 1.2, 0.05],
    turn: 0,
    triangles: [700, 90],
    skip: ['glass'],
  },
};

await writePack('furniture', PIECES, (reader, model) => {
  const text = fs.readFileSync(path.join(SOURCE, `${model}.js`), 'utf8');
  const encoded = /[A-Za-z0-9+/=]{200,}/.exec(text);
  if (!encoded) throw new Error(`${model} holds no model.`);
  return reader.readBinary(new Uint8Array(Buffer.from(encoded[0], 'base64')));
});
