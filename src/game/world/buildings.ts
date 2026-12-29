import * as THREE from 'three';
import { createRng, hashString } from '../../../shared/core/math';
import { FLOOR_HEIGHT } from '../../../shared/world/campus';
import type { Building, Side } from '../../../shared/world/types';
import { GeoBuilder } from '../render/geo';

export type BuildingChannel = 'main' | 'brick' | 'glass' | 'lit' | 'glow';
export type BuildingParts = Record<BuildingChannel, GeoBuilder>;

export const createParts = (): BuildingParts => ({
  main: new GeoBuilder(),
  brick: new GeoBuilder(),
  glass: new GeoBuilder(),
  lit: new GeoBuilder(),
  glow: new GeoBuilder(),
});

/** Rotation that turns local +Z into the outward direction of a side. */
export const SIDE_ROTATION: Record<Side, number> = {
  south: 0,
  east: Math.PI / 2,
  north: Math.PI,
  west: -Math.PI / 2,
};
const SIDES: Side[] = ['south', 'east', 'north', 'west'];

const GLASS = '#49697a';
const DOOR = 3.4;

interface Face {
  side: Side;
  /** Width along the wall and distance of the wall from the building centre. */
  length: number;
  reach: number;
  isDoor: boolean;
}

const shadeOf = (hex: string, amount: number): THREE.Color =>
  new THREE.Color(hex).multiplyScalar(amount);

/** Builds the full exterior around the origin. The caller positions the result. */
export function buildBuilding(building: Building): BuildingParts {
  const parts = createParts();
  const { main, brick, glass, lit, glow } = parts;
  const { width: w, depth: d, floors, style, trim, roof, wall } = building;
  const h = floors * FLOOR_HEIGHT;
  const rng = createRng(hashString(building.id));
  const shell = style === 'modern' || style === 'pavilion' || style === 'arena' ? main : brick;
  const draw = (apply: (parts: BuildingParts) => void): void => apply(parts);
  /** Runs a drawing callback in the frame of one wall: +Z out, X along, Y up. */
  const onFace = (face: Face, run: () => void): void => {
    const ry = SIDE_ROTATION[face.side];
    const x = Math.sin(ry) * face.reach;
    const z = Math.cos(ry) * face.reach;
    const nest = (index: number, list: GeoBuilder[]): void => {
      if (index === list.length) run();
      else list[index].at(x, 0, z, ry, () => nest(index + 1, list));
    };
    nest(0, [main, brick, glass, lit, glow]);
  };
  const faces: Face[] = SIDES.map((side) => ({
    side,
    length: side === 'south' || side === 'north' ? w : d,
    reach: (side === 'south' || side === 'north' ? d : w) / 2,
    isDoor: side === building.door,
  }));

  main.box(w + 0.5, 0.5, d + 0.5, '#a79c8a', { shade: 0.8 });
  shell.box(w, h, d, wall, { shade: 0.86 });

  const pane = (x: number, y: number, pw: number, ph: number, chance = 0.55): void => {
    main.box(pw + 0.24, ph + 0.24, 0.1, trim, { x, y: y - 0.12, z: 0.02 });
    main.box(pw + 0.36, 0.12, 0.24, trim, { x, y: y - 0.2, z: 0.06 });
    (rng() < chance ? lit : glass).box(pw, ph, 0.1, GLASS, { x, y, z: 0.05, jitter: 0.25 });
    if (pw > 0.9) main.box(0.07, ph, 0.1, trim, { x, y, z: 0.075 });
    main.box(pw, 0.07, 0.1, trim, { x, y: y + ph * 0.58, z: 0.075 });
  };
  const row = (
    face: Face,
    spacing: number,
    pw: number,
    ph: number,
    sill: number,
    fromFloor = 0,
  ): void => {
    const count = Math.max(1, Math.floor((face.length - 1.6) / spacing));
    for (let floor = fromFloor; floor < floors; floor += 1)
      for (let i = 0; i < count; i += 1) {
        const x = (i - (count - 1) / 2) * spacing;
        if (face.isDoor && floor === 0 && Math.abs(x) < DOOR + pw / 2) continue;
        pane(x, floor * FLOOR_HEIGHT + sill, pw, ph);
      }
  };
  const entrance = (canopy: string, tall = 3.1): void => {
    main.box(DOOR + 0.9, tall + 0.4, 0.5, trim, { z: 0.05 });
    lit.box(DOOR, tall, 0.3, GLASS, { z: 0.2 });
    main.box(0.12, tall, 0.12, trim, { z: 0.36 });
    for (const x of [-DOOR / 2, DOOR / 2]) main.box(0.12, tall, 0.12, trim, { x, z: 0.36 });
    main.box(DOOR, 0.1, 0.12, trim, { y: 2.25, z: 0.36 });
    for (const x of [-0.24, 0.24]) main.box(0.05, 0.7, 0.08, '#d8a93c', { x, y: 0.85, z: 0.42 });
    main.soft(DOOR + 2, 0.22, 2, canopy, { y: tall + 0.42, z: 0.9 });
    glow.box(DOOR, 0.05, 0.3, '#ffe2a6', { y: tall + 0.38, z: 0.9 });
    main.box(DOOR + 1.6, 0.05, 1.6, '#8d8372', { z: 0.9, y: 0.005 });
  };
  const parapet = (tint: string, height = 0.9): void => {
    for (const face of faces)
      onFace(face, () => main.box(face.length + 0.3, height, 0.35, tint, { y: h, z: -0.05 }));
    main.box(w - 0.3, 0.15, d - 0.3, shadeOf(roof, 0.9), { y: h });
  };
  const rooftopUnits = (count: number): void => {
    for (let i = 0; i < count; i += 1) {
      const x = (rng() - 0.5) * (w - 8);
      const z = (rng() - 0.5) * (d - 8);
      main.soft(2.4, 1.3, 1.8, '#9aa5a8', { x, y: h + 0.1, z });
      main.cylinder(0.5, 0.5, 0.12, '#5f6a6e', { x, y: h + 1.4, z }, 10);
    }
  };
  const corners = (tint: string, size = 0.5): void => {
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        main.box(size, h, size, tint, {
          x: (x * (w - size + 0.2)) / 2,
          z: (z * (d - size + 0.2)) / 2,
        });
  };

  draw(() => {
    if (style === 'collegiate') {
      corners(trim);
      for (const face of faces)
        onFace(face, () => {
          for (let floor = 1; floor <= floors; floor += 1)
            main.box(face.length + 0.24, 0.22, 0.3, trim, { y: floor * FLOOR_HEIGHT - 0.2 });
          row(face, 3.1, 1.25, 2.1, 1.05);
          if (!face.isDoor) return;
          // Portico: four columns under a pediment.
          const span = DOOR + 6.2;
          main.box(span + 0.6, 0.14, 3, '#cfc3ab', { z: 1.3 });
          for (const x of [-1, -0.42, 0.42, 1])
            main
              .cylinder(0.27, 0.32, 6.5, '#fbf4e2', { x: (x * span) / 2, y: 0.3, z: 2.3 }, 12)
              .box(0.8, 0.3, 0.8, '#efe4cb', { x: (x * span) / 2, y: 0.1, z: 2.3 })
              .box(0.8, 0.24, 0.8, '#efe4cb', { x: (x * span) / 2, y: 6.75, z: 2.3 });
          main.box(span + 1.1, 0.7, 3, trim, { y: 6.95, z: 1.3 });
          main.at(0, 7.65, 1.3, Math.PI / 2, () => main.gable(3.1, 1.7, span + 1.2, trim));
          main.cylinder(0.55, 0.55, 0.12, '#d8a93c', { y: 8.25, z: 2.88, rx: Math.PI / 2 }, 18);
          entrance(roof, 3.3);
        });
      main.box(w + 0.9, 0.35, d + 0.9, trim, { y: h });
      brick.hip(w + 1.3, Math.min(w, d) * 0.27, d + 1.3, roof, { y: h + 0.35 });
      const along = w >= d;
      for (const at of [-0.28, 0.28]) {
        const x = along ? at * w : 0;
        const z = along ? 0 : at * d;
        main.box(1.1, 2, 1.1, '#8d4a36', { x, y: h + Math.min(w, d) * 0.2, z });
      }
      if (building.id === 'library') {
        const base = h + d * 0.27 - 1.5;
        main.box(6.4, 2, 6.4, trim, { y: base });
        lit.cylinder(2.6, 2.6, 3.4, '#8fb4b8', { y: base + 2 }, 8);
        glow.cylinder(2.35, 2.35, 3.3, '#ffd98f', { y: base + 2.05 }, 8);
        for (let i = 0; i < 8; i += 1) {
          const a = ((i + 0.5) / 8) * Math.PI * 2;
          main.box(0.2, 3.5, 0.2, trim, {
            x: Math.sin(a) * 2.62,
            y: base + 2,
            z: Math.cos(a) * 2.62,
            ry: a,
          });
        }
        main.cylinder(3, 3, 0.3, trim, { y: base + 5.4 }, 8);
        main.dome(2.7, '#4f9187', { y: base + 5.7, sy: 0.8 }, 16);
        main.cylinder(0.05, 0.12, 1.8, '#d8a93c', { y: base + 7.7 }, 8);
      }
    } else if (style === 'modern') {
      for (const face of faces)
        onFace(face, () => {
          if (face.isDoor) {
            // Curtain wall
            const span = face.length * 0.62;
            const bays = Math.round(span / 2);
            for (let floor = 0; floor < floors; floor += 1)
              for (let i = 0; i < bays; i += 1) {
                const x = ((i + 0.5) / bays - 0.5) * span;
                if (floor === 0 && Math.abs(x) < DOOR * 0.8) continue;
                (rng() < 0.7 ? lit : glass).box(
                  span / bays - 0.12,
                  FLOOR_HEIGHT - 0.4,
                  0.2,
                  '#5c8794',
                  {
                    x,
                    y: floor * FLOOR_HEIGHT + 0.25,
                    z: 0.12,
                    jitter: 0.3,
                  },
                );
              }
            for (let i = 0; i <= bays; i += 1) {
              const x = (i / bays - 0.5) * span;
              if (Math.abs(x) < DOOR * 0.7)
                main.box(0.14, h - FLOOR_HEIGHT, 0.4, trim, { x, y: FLOOR_HEIGHT, z: 0.15 });
              else main.box(0.14, h, 0.4, trim, { x, z: 0.15 });
            }
            for (let floor = 1; floor <= floors; floor += 1)
              main.box(span + 0.3, 0.26, 0.6, '#f7f1e2', {
                y: floor * FLOOR_HEIGHT - 0.13,
                z: 0.15,
              });
            for (const side of [-1, 1])
              main.box(1.1, h + 1.6, 0.7, trim, { x: side * (span / 2 + 0.7), z: 0.1 });
            entrance(trim, 3);
          } else {
            row(face, 4.2, 2.9, 1.7, 1.2);
            for (let floor = 1; floor < floors; floor += 1)
              main.box(face.length, 0.12, 0.12, shadeOf(wall, 0.72), { y: floor * FLOOR_HEIGHT });
          }
        });
      parapet('#f7f1e2', 0.75);
      rooftopUnits(4);
      main.box(w * 0.34, 1.9, d * 0.34, shadeOf(wall, 0.85), { x: -w * 0.18, y: h });
      if (building.id === 'innovation')
        for (let i = 0; i < 6; i += 1)
          main.box(3.6, 0.1, 2.1, '#26415c', {
            x: 1 + (i % 3) * 4.2,
            y: h + 0.9,
            z: -4 + Math.floor(i / 3) * 4.4,
            rx: 0.42,
          });
    } else if (style === 'brick') {
      corners(shadeOf(wall, 0.85).getStyle(), 0.7);
      for (const face of faces)
        onFace(face, () => {
          row(face, 3.4, 1.7, 1.8, 1.15);
          for (let floor = 1; floor < floors; floor += 1)
            main.box(face.length + 0.2, 0.18, 0.22, trim, { y: floor * FLOOR_HEIGHT - 0.1 });
          main.box(face.length + 0.7, 0.4, 0.6, trim, { y: h - 0.35 });
          if (face.isDoor) entrance(roof);
        });
      parapet(wall, 0.8);
      rooftopUnits(building.floors === 1 ? 2 : 3);
      if (building.id === 'science') {
        main.box(12.4, 0.5, 8.4, trim, { y: h + 0.15, z: -5 });
        glass.box(12, 2.1, 8, '#8fc4b8', { y: h + 0.6, z: -5 });
        main.at(0, h + 2.7, -5, 0, () => main.gable(12.2, 1.7, 8.2, '#a9d6cb'));
        for (let i = 0; i <= 6; i += 1)
          main.box(0.1, 2.2, 8.1, '#f4ead2', { x: -6 + i * 2, y: h + 0.6, z: -5 });
      }
      if (building.id === 'bookstore')
        onFace(faces.find((face) => face.isDoor) ?? faces[0], () => {
          for (const x of [-7, 7]) {
            for (let i = 0; i < 8; i += 1)
              main.box(0.56, 0.08, 1.4, i % 2 ? '#fbf3df' : trimStripe, {
                x: x - 1.96 + i * 0.56,
                y: 3,
                z: 0.7,
                rx: 0.36,
              });
          }
        });
    } else if (style === 'pavilion') {
      for (const face of faces)
        onFace(face, () => {
          const bays = Math.max(3, Math.round(face.length / 3.6));
          for (let i = 0; i < bays; i += 1) {
            const span = face.length / bays;
            const x = (i + 0.5) * span - face.length / 2;
            if (!(face.isDoor && Math.abs(x) < DOOR * 0.75))
              (rng() < 0.75 ? lit : glass).box(span - 0.9, 2.5, 0.16, '#6b929a', {
                x,
                y: 0.7,
                z: 0.03,
                jitter: 0.2,
              });
            if (floors > 1)
              (rng() < 0.6 ? lit : glass).box(span - 0.9, 2.1, 0.16, '#6b929a', {
                x,
                y: FLOOR_HEIGHT + 1,
                z: 0.03,
              });
          }
          for (let i = 0; i <= bays; i += 1)
            main.box(0.34, h, 0.44, trim, { x: (i / bays - 0.5) * face.length, z: 0.06 });
          if (face.isDoor) entrance(roof, 2.8);
        });
      main.box(w + 3.2, 0.3, d + 3.2, '#8a5a36', { y: h });
      brick.hip(w + 3.8, 3.6, d + 3.8, roof, { y: h + 0.3 });
      main.box(4.4, 1.5, 3, trim, { y: h + 3 });
      main.hip(5.6, 1.3, 4.2, roof, { y: h + 4.5 });
    } else if (style === 'arena') {
      for (const face of faces)
        onFace(face, () => {
          const ribs = Math.round(face.length / 5);
          for (let i = 0; i <= ribs; i += 1)
            main.box(0.7, h + 0.8, 0.9, trim, {
              x: (i / ribs - 0.5) * (face.length - 0.7),
              z: 0.1,
            });
          for (let i = 0; i < ribs; i += 1)
            lit.box(face.length / ribs - 1.1, 1.7, 0.16, '#6b929a', {
              x: ((i + 0.5) / ribs - 0.5) * (face.length - 0.7),
              y: h - 2.6,
              z: 0.05,
              jitter: 0.2,
            });
          main.box(face.length, 1, 0.14, shadeOf(trim, 0.8), { y: 0.5 });
          if (face.isDoor) entrance(trim, 3.2);
        });
      main.box(w + 0.8, 0.5, d + 0.8, '#f4ead6', { y: h + 0.4 });
      // Shallow barrel roof
      const across = w >= d;
      const span = across ? d : w;
      const run = across ? w : d;
      const steps = 9;
      for (let i = 0; i < steps; i += 1) {
        const t0 = (i / steps) * 2 - 1;
        const t1 = ((i + 1) / steps) * 2 - 1;
        const y0 = (1 - t0 * t0) * span * 0.16;
        const y1 = (1 - t1 * t1) * span * 0.16;
        const mid = ((t0 + t1) / 4) * span;
        const slope = Math.atan2(y1 - y0, span / steps);
        const size = Math.hypot(span / steps, y1 - y0) + 0.06;
        main.box(
          across ? run + 0.6 : size,
          0.4,
          across ? size : run + 0.6,
          i % 2 ? roof : shadeOf(roof, 0.92),
          {
            x: across ? 0 : mid,
            z: across ? mid : 0,
            y: h + 0.75 + (y0 + y1) / 2,
            rx: across ? -slope : 0,
            rz: across ? 0 : slope,
          },
        );
      }
      for (const side of [-1, 1])
        for (let i = 0; i < steps; i += 1) {
          const t = ((i + 0.5) / steps) * 2 - 1;
          const height = (1 - t * t) * span * 0.16 + 0.2;
          main.box(across ? 0.3 : span / steps, height, across ? span / steps : 0.3, wall, {
            x: across ? (side * run) / 2 : (t * span) / 2,
            z: across ? (t * span) / 2 : (side * run) / 2,
            y: h + 0.8,
          });
        }
    } else {
      // Residence hall
      corners(trim, 0.4);
      for (const face of faces)
        onFace(face, () => {
          row(face, 2.9, 1.2, 1.6, 1.15);
          for (let floor = 1; floor < floors; floor += 1)
            main.box(face.length + 0.16, 0.14, 0.18, trim, { y: floor * FLOOR_HEIGHT - 0.1 });
          if (!face.isDoor) return;
          for (const x of [-11.6, 11.6])
            for (let floor = 1; floor < floors; floor += 1) {
              const y = floor * FLOOR_HEIGHT;
              main.box(3.2, 0.18, 1.5, trim, { x, y, z: 0.7 });
              main.box(3.2, 0.08, 0.08, '#2f3a40', { x, y: y + 1, z: 1.4 });
              for (let i = 0; i <= 8; i += 1)
                main.box(0.04, 0.95, 0.04, '#2f3a40', {
                  x: x - 1.55 + i * 0.3875,
                  y: y + 0.1,
                  z: 1.4,
                });
              if (rng() < 0.7) main.sphere(0.3, '#6f9a53', { x: x + 1.1, y: y + 0.5, z: 0.8 }, 7);
            }
          brick.box(DOOR + 3.4, h + 1.4, 1, shadeOf(wall, 0.88), { z: -0.3 });
          for (let floor = 1; floor < floors; floor += 1)
            pane(0, floor * FLOOR_HEIGHT + 0.9, 2.6, 2.1, 1);
          main.at(0, h + 1.4, 0.2, Math.PI / 2, () => main.gable(2.4, 1.8, DOOR + 4.2, trim));
          entrance(roof);
        });
      main.box(w + 0.8, 0.3, d + 0.8, trim, { y: h });
      brick.gable(w + 1.4, 4.4, d + 1.6, roof, { y: h + 0.3 });
      for (const x of [-w * 0.32, w * 0.32])
        main.box(1.2, 2.2, 1.2, shadeOf(wall, 0.8), { x, y: h + 3, z: -1.6 });
    }
  });
  return parts;
}

const trimStripe = '#35606b';
