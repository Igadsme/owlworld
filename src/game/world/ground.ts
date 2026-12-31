import * as THREE from 'three';
import { createRng } from '../../../shared/core/math';
import {
  getCampus,
  isTree,
  onRoad,
  SHUTTLE_STOP_RADIUS,
  type Campus,
} from '../../../shared/world/campus';
import type { Area, CampusId, Point } from '../../../shared/world/types';
import { patch, type WorldMaterials } from '../render/materials';
import { fillRing, growRing, orientedBox } from './shape';

export type GroundDetail = 'low' | 'medium' | 'high' | 'ultra';

/** Mask pixels per metre. The shader sharpens edges, so this can stay small. */
const DENSITY: Record<GroundDetail, number> = { low: 1.5, medium: 2, high: 3, ultra: 4 };

export interface GroundMask {
  texture: THREE.CanvasTexture;
  shade: THREE.CanvasTexture;
  /** True where lawn grows. */
  isGrass: (x: number, z: number) => boolean;
  dispose: () => void;
}

const extent = ({ terrain }: Campus) => ({
  width: (terrain.columns - 1) * terrain.cell,
  depth: (terrain.rows - 1) * terrain.cell,
  minX: terrain.minX,
  minZ: terrain.minZ,
});

const trace = (ctx: CanvasRenderingContext2D, points: readonly Point[], close: boolean): void => {
  ctx.beginPath();
  points.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(x, z) : ctx.lineTo(x, z)));
  if (close) ctx.closePath();
};

/** Right-angled corner of a ball field with the longest foul lines: home plate. */
export function homePlate(ring: readonly Point[]): { at: Point; left: Point; right: Point } | null {
  let best: { at: Point; left: Point; right: Point } | null = null;
  let score = 12;
  for (let i = 0; i < ring.length; i += 1) {
    const at = ring[i];
    const before = ring[(i + ring.length - 1) % ring.length];
    const after = ring[(i + 1) % ring.length];
    const a = Math.hypot(before[0] - at[0], before[1] - at[1]);
    const b = Math.hypot(after[0] - at[0], after[1] - at[1]);
    if (a < 1 || b < 1) continue;
    const left: Point = [(before[0] - at[0]) / a, (before[1] - at[1]) / a];
    const right: Point = [(after[0] - at[0]) / b, (after[1] - at[1]) / b];
    if (Math.abs(left[0] * right[0] + left[1] * right[1]) > 0.35 || Math.min(a, b) < score)
      continue;
    score = Math.min(a, b);
    best = { at, left, right };
  }
  return best;
}

/** Paints which surface covers each spot: red concrete, green asphalt, blue mulch, black lawn. */
export function paintGroundMask(id: CampusId, detail: GroundDetail): GroundMask {
  const campus = getCampus(id);
  const { width, depth, minX, minZ } = extent(campus);
  const density = Math.min(DENSITY[detail], 8192 / Math.max(width, depth));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(depth * density);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let grass: Uint8Array | null = null;
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(density, density);
    ctx.translate(-minX, -minZ);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const fill = (points: readonly Point[], colour: string): void => {
      ctx.fillStyle = colour;
      trace(ctx, points, true);
      ctx.fill();
    };
    const [concrete, asphalt, mulch] = ['#f00', '#0f0', '#00f'];
    for (const area of campus.areas) {
      if (area.kind === 'wood') fill(area.ring, mulch);
      if (area.kind === 'water') fill(growRing(area.ring, 1.5), mulch);
      if (area.sport === 'baseball') {
        const plate = homePlate(area.ring);
        if (!plate) continue;
        ctx.save();
        trace(ctx, area.ring, true);
        ctx.clip();
        const { at, left, right } = plate;
        const reach = Math.min(29, area.bounds.maxX - area.bounds.minX);
        ctx.fillStyle = mulch;
        ctx.beginPath();
        ctx.arc(
          at[0] + (left[0] + right[0]) * 9.2,
          at[1] + (left[1] + right[1]) * 9.2,
          reach * 0.72,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        // The grass square inside the base paths.
        const corner = (u: number, v: number): Point => [
          at[0] + left[0] * u + right[0] * v,
          at[1] + left[1] * u + right[1] * v,
        ];
        fill([corner(3, 3), corner(17, 3), corner(17, 17), corner(3, 17)], '#000');
        ctx.restore();
      }
    }
    // Planting beds: under street trees and shrubs, and along the foot of every building.
    ctx.fillStyle = mulch;
    for (const prop of campus.props) {
      const radius = prop.kind === 'bush' ? 0.95 : isTree(prop.kind) ? 0.85 * prop.scale : 0;
      if (!radius) continue;
      ctx.beginPath();
      ctx.arc(prop.x, prop.z, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const building of campus.buildings)
      if (building.style !== 'canopy' && building.style !== 'gazebo')
        fill(growRing(building.ring, building.context ? 0.6 : 1.5), mulch);
    for (const area of campus.areas) {
      if (area.kind === 'plaza') fill(area.ring, concrete);
      if (area.sport === 'basketball' || area.sport === 'tennis')
        fill(growRing(area.ring, 1.2), concrete);
    }
    ctx.strokeStyle = concrete;
    for (const building of campus.buildings) {
      if (building.style === 'canopy' || building.style === 'gazebo' || building.style === 'deck')
        fill(growRing(building.ring, 0.8), concrete);
      const { door } = building;
      if (!door.nx && !door.nz) continue;
      ctx.lineWidth = building.context ? 2 : 5;
      ctx.lineCap = 'butt';
      trace(
        ctx,
        [
          [door.x, door.z],
          [door.x + door.nx * 3.4, door.z + door.nz * 3.4],
        ],
        false,
      );
      ctx.stroke();
      ctx.lineCap = 'round';
    }
    for (const path of campus.paths) {
      ctx.lineWidth = path.width;
      trace(ctx, path.points, false);
      ctx.stroke();
    }
    // Brick paving: the walk around Campus Green and the court of the gazebo. Red and blue at once.
    const brick = '#f0f';
    ctx.strokeStyle = brick;
    ctx.lineWidth = 3.2;
    for (const area of campus.areas)
      if (area.id === 'campus-green') {
        trace(ctx, area.ring, true);
        ctx.stroke();
      }
    for (const { style, center } of campus.buildings) {
      if (style !== 'gazebo') continue;
      ctx.fillStyle = brick;
      ctx.beginPath();
      ctx.arc(center[0], center[1], 11, 0, Math.PI * 2);
      ctx.fill();
    }
    // Pavements hug the busier roads, then the carriageway is laid over them.
    ctx.strokeStyle = asphalt;
    for (const road of campus.roads) {
      ctx.lineWidth = road.width;
      if (road.kind === 'track') ctx.strokeStyle = mulch;
      trace(ctx, road.points, false);
      ctx.stroke();
      ctx.strokeStyle = asphalt;
    }
    for (const lot of campus.lots) fill(lot.ring, asphalt);
    // The arrival plaza and the shuttle stop are paved right across.
    const { shuttle, plaza } = campus.anchors;
    for (const [x, z, radius] of [
      [shuttle.x, shuttle.z, SHUTTLE_STOP_RADIUS],
      [plaza.x, plaza.z, plaza.radius],
    ]) {
      ctx.fillStyle = concrete;
      ctx.beginPath();
      ctx.arc(x, z, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    grass = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < grass.length; i += 1)
      grass[i] = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] < 60 ? 1 : 0;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 8;
  const shade = paintShade(campus);
  return {
    texture,
    shade,
    isGrass: (x, z) => {
      if (!grass) return false;
      const px = Math.floor((x - minX) * density);
      const pz = Math.floor((z - minZ) * density);
      if (px < 1 || pz < 1 || px >= canvas.width - 1 || pz >= canvas.height - 1) return false;
      return grass[pz * canvas.width + px] === 1;
    },
    dispose: () => {
      texture.dispose();
      shade.dispose();
    },
  };
}

/** Soft darkening under crowns and along walls, so things sit in the ground at any distance. */
function paintShade(campus: Campus): THREE.CanvasTexture {
  const { width, depth, minX, minZ } = extent(campus);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(depth);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(-minX, -minZ);
    for (const prop of campus.props) {
      if (!isTree(prop.kind)) continue;
      const radius =
        (prop.kind === 'tree-pine' ? 4 : prop.kind === 'tree-myrtle' ? 2.6 : 5) * prop.scale;
      const blob = ctx.createRadialGradient(prop.x, prop.z, 0, prop.x, prop.z, radius);
      blob.addColorStop(0, 'rgba(0,0,0,0.42)');
      blob.addColorStop(0.6, 'rgba(0,0,0,0.24)');
      blob.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = blob;
      ctx.fillRect(prop.x - radius, prop.z - radius, radius * 2, radius * 2);
    }
    ctx.lineJoin = 'round';
    for (const building of campus.buildings) {
      if (building.style === 'canopy' || building.style === 'gazebo') continue;
      for (const [reach, alpha] of [
        [7, 0.1],
        [4, 0.14],
        [1.8, 0.2],
      ]) {
        ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
        ctx.lineWidth = reach;
        trace(ctx, building.ring, true);
        ctx.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

/** The terrain, cut into squares so that only the part in view is drawn. */
export function createTerrain(
  id: CampusId,
  mask: GroundMask,
  noise: THREE.Texture,
  materials: WorldMaterials,
): { group: THREE.Group; dispose: () => void } {
  const campus = getCampus(id);
  const { terrain } = campus;
  const { cell, columns, rows, heights, minX, minZ } = terrain;
  const { width, depth } = extent(campus);
  const material = groundMaterial(mask, noise, materials, {
    origin: new THREE.Vector2(minX, minZ),
    size: new THREE.Vector2(width, depth),
  });
  const group = new THREE.Group();
  group.name = 'terrain';
  const at = (column: number, row: number): number =>
    heights[
      Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))
    ];
  const STEP = 16;
  const geometries: THREE.BufferGeometry[] = [];
  for (let row = 0; row < rows - 1; row += STEP)
    for (let column = 0; column < columns - 1; column += STEP) {
      const w = Math.min(STEP, columns - 1 - column);
      const h = Math.min(STEP, rows - 1 - row);
      const position = new Float32Array((w + 1) * (h + 1) * 3);
      const normal = new Float32Array((w + 1) * (h + 1) * 3);
      const index: number[] = [];
      for (let j = 0; j <= h; j += 1)
        for (let i = 0; i <= w; i += 1) {
          const n = (j * (w + 1) + i) * 3;
          const [c, r] = [column + i, row + j];
          position.set([minX + c * cell, at(c, r), minZ + r * cell], n);
          const dx = (at(c - 1, r) - at(c + 1, r)) / (2 * cell);
          const dz = (at(c, r - 1) - at(c, r + 1)) / (2 * cell);
          const length = Math.hypot(dx, 1, dz);
          normal.set([dx / length, 1 / length, dz / length], n);
          if (i === w || j === h) continue;
          // The same diagonal that sampleHeights() uses, so feet meet the drawn ground.
          const a = j * (w + 1) + i;
          const c0 = a + w + 1;
          index.push(a, c0, a + 1, a + 1, c0, c0 + 1);
        }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setIndex(index);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  // Beyond the survey the land runs on to the horizon at the height of its edge.
  const rim = horizon(campus);
  geometries.push(rim);
  const rimMaterial = new THREE.MeshLambertMaterial({ color: '#74855c' });
  const beyond = new THREE.Mesh(rim, rimMaterial);
  group.add(beyond);
  return {
    group,
    dispose: () => {
      geometries.forEach((geometry) => geometry.dispose());
      material.dispose();
      rimMaterial.dispose();
    },
  };
}

function horizon({ terrain }: Campus): THREE.BufferGeometry {
  const { cell, columns, rows, heights, minX, minZ } = terrain;
  const edge: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
  const push = (column: number, row: number, nx: number, nz: number): void => {
    edge.push({
      x: minX + column * cell,
      z: minZ + row * cell,
      y: heights[row * columns + column],
      nx,
      nz,
    });
  };
  for (let c = 0; c < columns; c += 1) push(c, 0, (c / (columns - 1)) * 2 - 1, -1);
  for (let r = 0; r < rows; r += 1) push(columns - 1, r, 1, (r / (rows - 1)) * 2 - 1);
  for (let c = columns - 1; c >= 0; c -= 1) push(c, rows - 1, (c / (columns - 1)) * 2 - 1, 1);
  for (let r = rows - 1; r >= 0; r -= 1) push(0, r, -1, (r / (rows - 1)) * 2 - 1);
  const mean = edge.reduce((sum, point) => sum + point.y, 0) / edge.length;
  const position: number[] = [];
  const index: number[] = [];
  edge.forEach(({ x, z, y, nx, nz }, i) => {
    position.push(x, y, z, x + nx * 160, mean, z + nz * 160, x + nx * 1500, mean, z + nz * 1500);
    if (i === 0) return;
    const [a, b] = [(i - 1) * 3, i * 3];
    index.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** One material for the whole ground: the shader blends lawn, concrete, asphalt, and mulch. */
function groundMaterial(
  mask: GroundMask,
  noise: THREE.Texture,
  materials: WorldMaterials,
  area: { origin: THREE.Vector2; size: THREE.Vector2 },
): THREE.Material {
  const { textures, rich } = materials;
  const detail = rich && textures.detail;
  const names = ['grass', 'concrete', 'asphalt', 'mulch'] as const;
  // Asked for now, not when the shader first compiles, so the loading screen waits for them.
  const maps = names.map((name) => [textures.colour(name), textures.relief(name)] as const);
  return patch(
    rich
      ? new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.7 })
      : new THREE.MeshLambertMaterial(),
    `ground-${rich}-${detail}`,
    (shader) => {
      const { uniforms } = shader;
      uniforms.uMask = { value: mask.texture };
      uniforms.uShade = { value: mask.shade };
      uniforms.uNoise = { value: noise };
      uniforms.uOrigin = { value: area.origin };
      uniforms.uSize = { value: area.size };
      names.forEach((name, i) => {
        uniforms[`u_${name}`] = { value: maps[i][0] };
        if (detail) uniforms[`u_${name}_n`] = { value: maps[i][1] };
      });
      const metres = (name: (typeof names)[number]): string =>
        `p / ${textures.metres(name).toFixed(2)}`;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uMask; uniform sampler2D uShade; uniform sampler2D uNoise;
          ${names.map((name) => `uniform sampler2D u_${name};`).join(' ')}
          ${detail ? names.map((name) => `uniform sampler2D u_${name}_n;`).join(' ') : ''}
          uniform vec2 uOrigin; uniform vec2 uSize; uniform float uWetness; uniform float uRain;
          uniform float uSnow; uniform float uLitter; uniform float uTime;
          ${LAWN}
          varying vec3 vGround;
          vec4 cover;
          float groundWet = 0.0;
          float puddle = 0.0;
          float lying = 0.0;
          // Rings of drops falling into a puddle, as a slope.
          vec2 ringed(vec2 p, float offset) {
            vec2 cell = floor(p) + offset;
            float r = fract(sin(dot(cell, vec2(12.98, 78.23))) * 43758.5);
            float age = fract(uTime * 1.3 + r * 7.0);
            vec2 away = fract(p) - 0.5 - (vec2(r, fract(r * 57.0)) - 0.5) * 0.5;
            float d = length(away);
            return normalize(away + 1e-4) * sin((d - age * 0.45) * 60.0)
              * smoothstep(0.07, 0.0, abs(d - age * 0.45)) * (1.0 - age);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `
          vec2 p = vGround.xz;
          vec2 maskUv = (p - uOrigin) / uSize;
          // Averaging four neighbours rounds off the pixel steps before the edge is sharpened.
          vec2 texel = 0.55 / vec2(textureSize(uMask, 0));
          vec3 raw = (texture2D(uMask, maskUv + texel).rgb + texture2D(uMask, maskUv - texel).rgb
            + texture2D(uMask, maskUv + texel * vec2(1.0, -1.0)).rgb
            + texture2D(uMask, maskUv + texel * vec2(-1.0, 1.0)).rgb) * 0.25;
          vec3 broad = texture2D(uNoise, p * 0.0061).rgb;
          vec3 mid = texture2D(uNoise, p * 0.047).rgb;
          vec3 fine = texture2D(uNoise, p * 0.31).rgb;
          float paver = smoothstep(0.55, 0.85, min(raw.r, raw.b));
          // Lawn and mulch edges wander a little; laid surfaces stay crisp.
          raw.b += (fine.g - 0.5) * 0.35 * step(0.02, raw.b);
          float soft = clamp(fwidth(maskUv.x) * uSize.x * 0.6, 0.06, 0.45);
          vec3 on = smoothstep(vec3(0.5 - soft), vec3(0.5 + soft), raw);
          cover.g = on.g;
          cover.r = on.r * (1.0 - cover.g);
          cover.b = on.b * (1.0 - cover.g) * (1.0 - cover.r);
          cover.a = max(0.0, 1.0 - cover.r - cover.g - cover.b);
          // Where asphalt fades out there is a poured kerb.
          float kerb = smoothstep(0.16, 0.24, raw.g) * (1.0 - smoothstep(0.42, 0.5, raw.g)) * (1.0 - smoothstep(0.15, 0.4, raw.b));
          // Its face drops to the gutter, where grit and shade collect.
          float drop = smoothstep(0.4, 0.46, raw.g) * (1.0 - smoothstep(0.5, 0.62, raw.g)) * (1.0 - smoothstep(0.15, 0.4, raw.b));
          float gutter = smoothstep(0.5, 0.56, raw.g) * (1.0 - smoothstep(0.62, 0.96, raw.g));

          vec3 grass = texture2D(u_grass, ${metres('grass')}).rgb;
          // A second, turned copy in patches hides the repeat.
          vec3 turned = texture2D(u_grass, vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6) / 1.87 + 0.37).rgb;
          grass = mix(grass, turned, smoothstep(0.4, 0.6, fine.r));
          // Feet wear the lawn thin beside paths.
          float worn = smoothstep(0.2, 0.5, raw.r + raw.g) * smoothstep(0.4, 0.75, fine.g + mid.r * 0.3);
          grass = lawn(grass, broad, mid, worn, fine.r);
          if (uLitter > 0.0) {
            vec2 spot = p * 5.0;
            vec2 at = floor(spot);
            float pick = fract(sin(dot(at, vec2(41.3, 289.1))) * 43758.5);
            vec2 off = fract(spot) - 0.5 - (vec2(fract(pick * 31.0), fract(pick * 17.0)) - 0.5) * 0.5;
            float a = pick * 40.0;
            off = mat2(cos(a), -sin(a), sin(a), cos(a)) * off;
            float leafy = 1.0 - smoothstep(0.2, 0.26, length(off * vec2(1.0, 1.9)));
            float some = step(1.0 - uLitter * smoothstep(0.3, 0.75, mid.r + fine.r * 0.3) * 0.75, fract(pick * 97.0));
            float far = smoothstep(14.0, 45.0, length(vViewPosition));
            vec3 fallen = mix(vec3(0.32, 0.12, 0.03), vec3(0.42, 0.25, 0.05), fract(pick * 211.0));
            grass = mix(grass, fallen, mix(leafy * some, uLitter * 0.2 * smoothstep(0.3, 0.75, mid.r), far));
          }
          vec3 slab = texture2D(u_concrete, ${metres('concrete')}).rgb * (0.6 + broad.g * 0.16 + mid.g * 0.1) * vec3(1.03, 1.0, 0.94);
          vec2 joint = abs(fract(p / 1.52) - 0.5);
          vec2 jointWidth = fwidth(p / 1.52) + 0.006;
          float seam = max(
            smoothstep(0.5 - jointWidth.x, 0.5, joint.x), smoothstep(0.5 - jointWidth.y, 0.5, joint.y));
          slab *= 1.0 - seam * 0.32 * clamp(0.05 / jointWidth.x, 0.0, 1.0);
          if (paver > 0.0) {
            // Bricks laid in pairs, every other pair turned.
            vec2 cell = floor(p / 0.21);
            vec2 in2 = fract(p / 0.21);
            bool turned = mod(cell.x + cell.y, 2.0) > 0.5;
            vec2 q = (turned ? in2.yx : in2) * vec2(1.0, 2.0);
            float which = floor(q.y);
            vec2 e = abs(vec2(q.x, fract(q.y)) - 0.5);
            vec2 w = fwidth(p) / vec2(0.21, 0.105) + vec2(0.03, 0.06);
            float gap = max(smoothstep(0.5 - w.x, 0.5, e.x), smoothstep(0.5 - w.y, 0.5, e.y));
            float close = clamp(0.14 / max(w.x, w.y), 0.0, 1.0);
            float each = fract(sin(dot(cell + which * 17.0, vec2(12.9898, 78.233))) * 43758.5453);
            vec3 clay = mix(vec3(0.17, 0.082, 0.058), vec3(0.27, 0.15, 0.112), mix(0.5, each, close));
            clay *= (0.82 + broad.g * 0.2 + mid.g * 0.16) * (0.8 + slab.g * 0.5);
            slab = mix(slab, clay * (1.0 - gap * close * 0.42), paver);
          }
          vec3 tar = texture2D(u_asphalt, ${metres('asphalt')}).rgb * (0.95 + broad.r * 0.75 + mid.g * 0.25);
          // Hairline cracks, filled with fresh tar here and there.
          float web = abs(texture2D(uNoise, p * 0.021 + fine.rg * 0.012).b - 0.5);
          float age = smoothstep(0.45, 0.7, texture2D(uNoise, p * 0.0043 + 0.3).g);
          float crack = (1.0 - smoothstep(0.0, 0.006 + fwidth(web), web)) * age;
          tar *= 1.0 - crack * 0.28;
          vec3 bark = texture2D(u_mulch, ${metres('mulch')}).rgb * (0.7 + mid.g * 0.55);

          vec3 ground = grass * cover.a + slab * cover.r + tar * cover.g + bark * cover.b;
          ground = mix(ground, slab * 1.04, kerb);
          ground *= (1.0 - drop * 0.5) * (1.0 - gutter * 0.22);
          ground *= mix(0.4, 1.0, texture2D(uShade, maskUv).r);
          float hard = max(cover.r, cover.g);
          puddle = smoothstep(0.52, 0.68, broad.g + mid.r * 0.4 - 0.16) * hard;
          groundWet = uWetness * mix(0.35, 1.0, hard);
          ground *= 1.0 - groundWet * (0.32 + puddle * 0.22);
          // Snow lies thick on the lawn, thin where people and tyres clear it.
          float drift = fine.g * 0.35 + mid.g * 0.4 + broad.r * 0.25;
          lying = smoothstep(1.0 - uSnow * 1.25, 1.3 - uSnow * 1.25, drift + (cover.a + cover.b) * 0.42 - cover.g * 0.3 - cover.r * 0.2);
          ground = mix(ground, vec3(0.6, 0.64, 0.71) * (0.82 + fine.r * 0.16 + mid.g * 0.14), lying * step(0.001, uSnow));
          diffuseColor.rgb = ground;
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = mix(0.96, mix(0.42, 0.06, puddle), groundWet * max(cover.r, cover.g) * (1.0 - lying * step(0.001, uSnow)));`,
        );
      if (detail)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `{
            float near = 1.0 - smoothstep(18.0, 70.0, length(vViewPosition));
            if (near > 0.0) {
              vec3 bump = texture2D(u_grass_n, ${metres('grass')}).xyz * cover.a
                + texture2D(u_concrete_n, ${metres('concrete')}).xyz * cover.r
                + texture2D(u_asphalt_n, ${metres('asphalt')}).xyz * cover.g
                + texture2D(u_mulch_n, ${metres('mulch')}).xyz * cover.b;
              vec2 lean = (bump.xy / max(0.001, cover.a + cover.r + cover.g + cover.b) - 0.5) * 1.5 * near * (1.0 - groundWet * puddle);
              if (uRain > 0.0 && puddle > 0.0)
                lean += (ringed(p * 3.1, 0.0) + ringed(p * 4.3 + 0.4, 9.0)) * 0.22 * uRain * puddle * near;
              normal = normalize(normal + mat3(viewMatrix) * vec3(lean.x, 0.0, -lean.y));
            }
          }`,
        );
    },
  );
}

/** Thin quads laid on the terrain: road paint, court surfaces, and pitch lines. */
class Decals {
  private readonly position: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];
  private readonly tone = new THREE.Color();

  constructor(private readonly height: (x: number, z: number) => number) {}

  private vertex(x: number, z: number, lift: number): number {
    this.position.push(x, this.height(x, z) + lift, z);
    this.color.push(this.tone.r, this.tone.g, this.tone.b);
    return this.position.length / 3 - 1;
  }

  /** A strip from a to b, bent over the ground every couple of metres. */
  line(a: Point, b: Point, width: number, tint: string, lift = 0.022): void {
    this.tone.set(tint);
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (run < 0.01) return;
    const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
    const steps = Math.max(1, Math.ceil(run / 1.6));
    const half = width / 2;
    for (let i = 0; i <= steps; i += 1) {
      const t = (i / steps) * run;
      const [x, z] = [a[0] + ux * t, a[1] + uz * t];
      const left = this.vertex(x + uz * half, z - ux * half, lift);
      const right = this.vertex(x - uz * half, z + ux * half, lift);
      if (i > 0) this.index.push(left - 2, right - 2, left, right - 2, right, left);
    }
  }

  dashes(points: readonly Point[], width: number, tint: string, dash: number, gap: number): void {
    let along = 0;
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at = (t: number): Point => [
        a[0] + ((b[0] - a[0]) * t) / run,
        a[1] + ((b[1] - a[1]) * t) / run,
      ];
      const period = dash + gap;
      for (let start = -(along % period); start < run; start += period) {
        const from = Math.max(0, start);
        const to = Math.min(run, start + dash);
        if (to > from) this.line(at(from), at(to), width, tint);
      }
      along += run;
    }
  }

  ring(center: Point, radius: number, width: number, tint: string, from = 0, arc = 6.2832): void {
    const steps = Math.max(8, Math.ceil((arc * radius) / 0.8));
    for (let i = 0; i < steps; i += 1) {
      const [a, b] = [from + (i / steps) * arc, from + ((i + 1.04) / steps) * arc];
      this.line(
        [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius],
        [center[0] + Math.cos(b) * radius, center[1] + Math.sin(b) * radius],
        width,
        tint,
        0.03,
      );
    }
  }

  disc(center: Point, radius: number, tint: string, lift: number): void {
    this.tone.set(tint);
    const middle = this.vertex(center[0], center[1], lift);
    const steps = 20;
    for (let i = 0; i <= steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2;
      const [x, z] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      const at = this.vertex(center[0] + x, center[1] + z, lift);
      if (i > 0) this.index.push(middle, at, at - 1);
    }
  }

  /** A filled rectangle, split finely enough to follow the ground. */
  slab(center: Point, axis: Point, length: number, width: number, tint: string, lift: number) {
    this.tone.set(tint);
    const [nu, nv] = [Math.ceil(length / 2), Math.ceil(width / 2)];
    const start = this.position.length / 3;
    for (let j = 0; j <= nv; j += 1)
      for (let i = 0; i <= nu; i += 1) {
        const u = (i / nu - 0.5) * length;
        const v = (j / nv - 0.5) * width;
        this.vertex(
          center[0] + axis[0] * u - axis[1] * v,
          center[1] + axis[1] * u + axis[0] * v,
          lift,
        );
        if (i === 0 || j === 0) continue;
        const d = start + j * (nu + 1) + i;
        const [a, b, c] = [d - nu - 2, d - nu - 1, d - 1];
        this.index.push(a, c, b, b, c, d);
      }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    const normal = new Float32Array(this.position.length);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

const WHITE = '#d9d8d0';
const YELLOW = '#c99a2b';

function paintField(decals: Decals, area: Area): void {
  const { center, axis, length, width } = orientedBox(area.ring);
  const at = (u: number, v: number): Point => [
    center[0] + axis[0] * u - axis[1] * v,
    center[1] + axis[1] * u + axis[0] * v,
  ];
  const outline = (u: number, v: number, l: number, w: number, line: number): void => {
    const corners = [
      at(u - l / 2, v - w / 2),
      at(u + l / 2, v - w / 2),
      at(u + l / 2, v + w / 2),
      at(u - l / 2, v + w / 2),
    ];
    corners.forEach((corner, i) => decals.line(corner, corners[(i + 1) % 4], line, WHITE, 0.03));
  };
  const facing = Math.atan2(axis[1], axis[0]);
  if (area.sport === 'soccer') {
    const [l, w] = [length * 0.93, width * 0.9];
    outline(0, 0, l, w, 0.12);
    decals.line(at(0, -w / 2), at(0, w / 2), 0.12, WHITE, 0.03);
    const box = Math.min(9.15, w * 0.16);
    decals.ring(at(0, 0), box, 0.12, WHITE);
    for (const side of [-1, 1]) {
      outline(side * (l / 2 - l * 0.075), 0, l * 0.15, w * 0.6, 0.12);
      outline(side * (l / 2 - l * 0.0275), 0, l * 0.055, w * 0.28, 0.12);
    }
  } else if (area.sport === 'basketball') {
    decals.slab(center, axis, length, width, '#4c5f58', 0.012);
    const [l, w] = [length * 0.94, width * 0.93];
    decals.slab(center, axis, l, w, '#7d4a37', 0.018);
    outline(0, 0, l, w, 0.06);
    const half = length > 20;
    if (half) {
      decals.line(at(0, -w / 2), at(0, w / 2), 0.06, WHITE, 0.03);
      decals.ring(at(0, 0), 1.8, 0.06, WHITE);
    }
    for (const side of half ? [-1, 1] : [1]) {
      outline(side * (l / 2 - 2.9), 0, 5.8, 3.6, 0.06);
      decals.ring(at(side * (l / 2 - 5.8), 0), 1.8, 0.06, WHITE);
      decals.ring(
        at(side * (l / 2 - 1.6), 0),
        Math.min(6.75, w * 0.46),
        0.06,
        WHITE,
        facing + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
        Math.PI,
      );
    }
  } else if (area.sport === 'tennis') {
    decals.slab(center, axis, length, width, '#3e5e48', 0.012);
    decals.slab(center, axis, 23.8, 11, '#35506e', 0.018);
    outline(0, 0, 23.8, 11, 0.06);
    outline(0, 0, 23.8, 8.2, 0.06);
    outline(0, 0, 12.8, 8.2, 0.06);
    decals.line(at(-6.4, 0), at(6.4, 0), 0.06, WHITE, 0.03);
  } else if (area.sport === 'volleyball') {
    decals.slab(center, axis, length, width, '#c4b08a', 0.012);
    outline(0, 0, Math.min(16, length * 0.86), Math.min(8, width * 0.86), 0.06);
  } else if (area.sport === 'baseball') {
    const plate = homePlate(area.ring);
    if (!plate) return;
    for (const way of [plate.left, plate.right])
      decals.line(plate.at, [plate.at[0] + way[0] * 85, plate.at[1] + way[1] * 85], 0.1, WHITE);
  }
}

/** Road paint, parking bays, crossings, and sports surfaces, in one draw call. */
/** Manholes in the lanes and drains along the kerbs, at even distances along each road. */
function coverRoads(decals: Decals, campus: Campus): void {
  for (const road of campus.roads) {
    if (road.kind === 'aisle' || road.width < 5) continue;
    let along = 0;
    for (let i = 1; i < road.points.length; i += 1) {
      const [a, b] = [road.points[i - 1], road.points[i]];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (run < 0.5) continue;
      const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
      const at = (t: number, aside: number): Point => [
        a[0] + ux * t - uz * aside,
        a[1] + uz * t + ux * aside,
      ];
      for (let t = 27 - (along % 58); t < run; t += 58) {
        if (t < 0.5) continue;
        const cover = at(t, road.width * 0.24);
        decals.disc(cover, 0.42, '#6f6d68', 0.02);
        decals.disc(cover, 0.34, '#33312f', 0.024);
      }
      for (let t = 9 - (along % 43); t < run; t += 43) {
        if (t < 1 || t > run - 1) continue;
        for (const side of [-1, 1]) {
          const edge = side * (road.width / 2 - 0.42);
          decals.slab(at(t, edge), [ux, uz], 0.9, 0.42, '#55534e', 0.02);
          for (let k = -3; k <= 3; k += 1)
            decals.slab(at(t + k * 0.115, edge), [ux, uz], 0.055, 0.34, '#0e0e0e', 0.026);
        }
      }
      along += run;
    }
  }
}

/** Stalls close to a front door that are kept for people who need them. */
function keepStalls(decals: Decals, campus: Campus): void {
  const kept = new Set<number>();
  for (const { door, name } of campus.buildings) {
    if (!name || (door.nx === 0 && door.nz === 0)) continue;
    campus.stalls
      .map(({ x, z }, i) => ({ i, away: Math.hypot(x - door.x, z - door.z) }))
      .filter(({ away }) => away < 60)
      .sort((a, b) => a.away - b.away)
      .slice(0, 2)
      .forEach(({ i }) => kept.add(i));
  }
  for (const i of kept) {
    const { x, z, turn } = campus.stalls[i];
    const [ux, uz] = [Math.sin(turn), Math.cos(turn)];
    const at = (ahead: number, aside: number): Point => [
      x + ux * ahead + uz * aside,
      z + uz * ahead - ux * aside,
    ];
    decals.slab(at(-1.5, 0), [ux, uz], 1.3, 1.3, '#1f5a9c', 0.02);
    // A seated figure over a wheel.
    decals.ring(at(-1.62, 0.02), 0.27, 0.075, WHITE, 0, 6.2832);
    decals.disc(at(-1.05, -0.1), 0.09, WHITE, 0.03);
    decals.line(at(-1.2, -0.1), at(-1.58, -0.06), 0.09, WHITE, 0.034);
    decals.line(at(-1.58, -0.06), at(-1.58, 0.24), 0.08, WHITE, 0.034);
    decals.line(at(-1.58, 0.24), at(-1.88, 0.36), 0.08, WHITE, 0.034);
  }
}

export function createMarkings(id: CampusId, rich: boolean): THREE.Mesh {
  const campus = getCampus(id);
  const decals = new Decals(campus.height);
  for (const { x, z, turn } of campus.stalls) {
    // Bays are 2.7 by 5.2 metres; the car noses along the turn.
    const [ux, uz] = [Math.sin(turn), Math.cos(turn)];
    for (const side of [-1.35, 1.35])
      decals.line(
        [x + uz * side - ux * 2.5, z - ux * side - uz * 2.5],
        [x + uz * side + ux * 2.5, z - ux * side + uz * 2.5],
        0.1,
        WHITE,
      );
  }
  for (const road of campus.roads) {
    if (road.width < 7 || road.kind === 'residential') continue;
    if (road.width >= 11) {
      for (const [offset, tint] of [
        [-0.16, YELLOW],
        [0.16, YELLOW],
      ] as const)
        decals.dashes(shift(road.points, offset), 0.11, tint, 20, 0);
      for (const side of [-1, 1])
        decals.dashes(shift(road.points, (side * road.width) / 4), 0.11, WHITE, 3, 9);
    } else decals.dashes(road.points, 0.11, YELLOW, 20, 0);
  }
  coverRoads(decals, campus);
  keepStalls(decals, campus);
  for (const path of campus.paths) {
    if (path.kind !== 'crossing') continue;
    for (let i = 1; i < path.points.length; i += 1) {
      const [a, b] = [path.points[i - 1], path.points[i]];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run];
      let before: boolean | null = null;
      for (let t = 0.4; t < run - 0.2; t += 1.1) {
        const [x, z] = [a[0] + ux * t, a[1] + uz * t];
        const road = onRoad(id, x, z);
        // Rough pads where the pavement ends, for feet and canes to notice.
        if (before !== null && before !== road) {
          const back = t - 0.55 + (road ? -0.4 : 0.4);
          const pad: Point = [a[0] + ux * back, a[1] + uz * back];
          decals.slab(pad, [ux, uz], 0.62, 2.2, '#8a4a38', 0.022);
        }
        before = road;
        if (!road) continue;
        decals.line([x + uz * 1.4, z - ux * 1.4], [x - uz * 1.4, z + ux * 1.4], 0.55, WHITE);
      }
    }
  }
  for (const area of campus.areas) if (area.kind === 'pitch') paintField(decals, area);
  const options = {
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  };
  const mesh = new THREE.Mesh(
    decals.build(),
    rich
      ? new THREE.MeshStandardMaterial({ ...options, roughness: 0.8 })
      : new THREE.MeshLambertMaterial(options),
  );
  mesh.receiveShadow = true;
  mesh.name = 'markings';
  return mesh;
}

/** The same line, moved sideways. */
function shift(points: readonly Point[], offset: number): Point[] {
  return points.map(([x, z], i): Point => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [x + ((b[1] - a[1]) / run) * offset, z - ((b[0] - a[0]) / run) * offset];
  });
}

/** Ponds lie flat at the lowest point of their bank. */
export function createPonds(id: CampusId, material: THREE.Material): THREE.Mesh[] {
  const campus = getCampus(id);
  return campus.areas
    .filter((area) => area.kind === 'water')
    .map(({ ring }) => {
      const level =
        ring.map(([x, z]) => campus.height(x, z)).sort((a, b) => a - b)[
          Math.floor(ring.length * 0.25)
        ] + 0.12;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          ring.flatMap(([x, z]) => [x, level, z]),
          3,
        ),
      );
      geometry.setIndex(fillRing(ring));
      geometry.computeVertexNormals();
      return new THREE.Mesh(geometry, material);
    });
}

/** How the lawn's colour drifts from place to place. The ground and the blades on it share this. */
const LAWN = `
  uniform float uDry;
  vec3 lawn(vec3 grass, vec3 broad, vec3 mid, float worn, float grit) {
    grass *= mix(vec3(0.72, 0.84, 0.85), vec3(1.12, 1.16, 1.1), broad.r * 0.75 + mid.g * 0.35);
    // Dry patches here and there.
    grass = mix(grass, grass * vec3(1.42, 1.12, 0.9), smoothstep(0.55, 0.85, mid.r) * 0.5);
    grass = mix(grass, vec3(0.2, 0.15, 0.095) * (0.7 + grit * 0.7), worn * 0.5);
    // Bermuda grass sleeps through the winter.
    float straw = dot(grass, vec3(0.35, 0.5, 0.15));
    return mix(grass, vec3(1.9, 1.52, 0.86) * straw, uDry * (0.7 + 0.3 * mid.g));
  }`;
/** Average colour of the lawn picture, for blades that stand up out of it. */
const LAWN_MEAN = 'vec3(0.075, 0.112, 0.026)';

interface BladeRing {
  mesh: THREE.InstancedMesh;
  cell: number;
  from: number;
  to: number;
}

/**
 * Short grass that follows the camera. Each instance is a square of lawn holding many blades, and
 * the shader leaves out the blades that would stand on paving, so density never costs memory.
 */
export class GrassField {
  readonly mesh = new THREE.Group();
  private readonly rings: BladeRing[];
  private readonly eye = { value: new THREE.Vector2() };
  private readonly material: THREE.Material;
  private lastX = Infinity;
  private lastZ = Infinity;

  constructor(
    private readonly id: CampusId,
    private readonly mask: GroundMask,
    noise: THREE.Texture,
    density: 'medium' | 'high' | 'ultra',
  ) {
    const campus = getCampus(id);
    const { width, depth, minX, minZ } = extent(campus);
    const [near, far] = { medium: [6, 13], high: [9, 24], ultra: [13, 36] }[density];
    this.material = this.bladeMaterial(noise, new THREE.Vector4(minX, minZ, width, depth));
    this.rings = [
      this.ring(0.5, density === 'medium' ? 60 : 110, 0.0042, 0.05, 0, near),
      this.ring(1, density === 'medium' ? 70 : 130, 0.011, 0.052, near, far),
    ];
    this.mesh.name = 'grass';
    this.rings.forEach(({ mesh }) => this.mesh.add(mesh));
  }

  private ring(
    cell: number,
    blades: number,
    wide: number,
    tall: number,
    from: number,
    to: number,
  ): BladeRing {
    const geometry = new THREE.BufferGeometry();
    const position: number[] = [];
    const shade: number[] = [];
    const root: number[] = [];
    const rng = createRng(Math.round(cell * 100) + blades);
    for (let i = 0; i < blades; i += 1) {
      const [x, z] = [(rng() - 0.5) * cell, (rng() - 0.5) * cell];
      const a = rng() * Math.PI * 2;
      const [wx, wz] = [Math.cos(a) * wide, Math.sin(a) * wide];
      const h = tall * (0.45 + rng() * 0.8);
      const bend = rng() * Math.PI * 2;
      const lean = h * (0.3 + rng() * 0.9);
      position.push(x - wx, 0, z - wz, x + wx, 0, z + wz);
      position.push(x + Math.cos(bend) * lean, h, z + Math.sin(bend) * lean);
      const tone = 0.8 + rng() * 0.45;
      const straw = rng() > 0.92 ? 1 : 0;
      for (const level of [0.62, 0.62, 1.4]) {
        shade.push(level * tone, straw);
        root.push(x, z);
      }
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        position.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    geometry.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 2));
    geometry.setAttribute('aRoot', new THREE.Float32BufferAttribute(root, 2));
    const side = Math.ceil(to / cell) * 2 + 1;
    const mesh = new THREE.InstancedMesh(geometry, this.material, side * side);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    return { mesh, cell, from, to };
  }

  private bladeMaterial(noise: THREE.Texture, area: THREE.Vector4): THREE.Material {
    return patch(
      new THREE.MeshStandardMaterial({
        roughness: 1,
        envMapIntensity: 0.7,
        side: THREE.DoubleSide,
      }),
      'grass-blades',
      (shader) => {
        Object.assign(shader.uniforms, {
          uNoise: { value: noise },
          uMask: { value: this.mask.texture },
          uShade: { value: this.mask.shade },
          uArea: { value: area },
          uEye: this.eye,
          uReach: { value: this.rings.at(-1)?.to ?? 20 },
        });
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            ${LAWN}
            uniform float uTime; uniform float uWind; uniform float uSnow; uniform float uReach;
            uniform sampler2D uNoise; uniform sampler2D uMask; uniform sampler2D uShade;
            uniform vec4 uArea; uniform vec2 uEye;
            attribute vec2 aShade; attribute vec2 aRoot; varying vec3 vBlade;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec2 root = (instanceMatrix * vec4(aRoot.x, 0.0, aRoot.y, 1.0)).xz;
            vec2 onMap = (root - uArea.xy) / uArea.zw;
            vec3 laid = textureLod(uMask, onMap, 0.0).rgb;
            float own = fract(sin(dot(root, vec2(12.99, 78.23))) * 437.5);
            // Blades stop at paving and beds, and thin out into the distance.
            float stands = step(max(laid.r, max(laid.g, laid.b)), 0.3 + own * 0.12)
              * smoothstep(0.0, 0.3, 1.0 - distance(root, uEye) / uReach + own * 0.2 - 0.1);
            // Snow buries most of them; one in six still pokes through.
            stands *= 1.0 - uSnow * mix(1.0, 0.5, step(0.84, own));
            vec3 broad = textureLod(uNoise, root * 0.0061, 0.0).rgb;
            vec3 mid = textureLod(uNoise, root * 0.047, 0.0).rgb;
            float lift = transformed.y * (0.75 + mid.g * 0.6);
            transformed.xz = mix(aRoot, transformed.xz, stands);
            transformed.y = lift * stands;
            transformed.x += sin(uTime * 1.9 + root.x * 0.5 + root.y * 0.4) * 0.16 * transformed.y * uWind;
            vBlade = lawn(${LAWN_MEAN}, broad, mid, 0.0, 0.5) * aShade.x;
            vBlade = mix(vBlade, vBlade.g * vec3(1.45, 1.15, 0.6), aShade.y);
            vBlade *= mix(0.4, 1.0, textureLod(uShade, onMap, 0.0).r);
            vBlade = mix(vBlade, vec3(0.5, 0.5, 0.48), uSnow * 0.8);`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
          .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
          // Blades are lit like the lawn beneath them, whichever side faces the camera.
          .replace(
            '#include <normal_fragment_begin>',
            'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
          );
      },
    );
  }

  update(x: number, z: number): void {
    this.eye.value.set(x, z);
    if (Math.abs(x - this.lastX) + Math.abs(z - this.lastZ) < 0.5) return;
    this.lastX = x;
    this.lastZ = z;
    const { height } = getCampus(this.id);
    for (const { mesh, cell, from, to } of this.rings) {
      const matrix = mesh.instanceMatrix.array as Float32Array;
      const half = Math.ceil(to / cell);
      const [ox, oz] = [Math.round(x / cell), Math.round(z / cell)];
      let count = 0;
      for (let i = -half; i <= half; i += 1)
        for (let j = -half; j <= half; j += 1) {
          const [px, pz] = [(ox + i) * cell, (oz + j) * cell];
          const away = Math.hypot(px - x, pz - z);
          if (away > to || away <= from) continue;
          const r = cell * 0.45;
          if (
            !this.mask.isGrass(px, pz) &&
            !this.mask.isGrass(px - r, pz - r) &&
            !this.mask.isGrass(px + r, pz - r) &&
            !this.mask.isGrass(px - r, pz + r) &&
            !this.mask.isGrass(px + r, pz + r)
          )
            continue;
          const slopeX = (height(px + r, pz) - height(px - r, pz)) / (2 * r);
          const slopeZ = (height(px, pz + r) - height(px, pz - r)) / (2 * r);
          // A quarter turn picked from the place, so that the squares do not repeat.
          const turn = Math.abs((ox + i) * 7 + (oz + j) * 13) % 4;
          const [c, s] = [
            [1, 0],
            [0, 1],
            [-1, 0],
            [0, -1],
          ][turn];
          matrix.set(
            [
              ...[c, c * slopeX + s * slopeZ, s, 0, 0, 1, 0, 0],
              ...[-s, c * slopeZ - s * slopeX, c, 0, px, height(px, pz), pz, 1],
            ],
            count * 16,
          );
          count += 1;
        }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.material.dispose();
    for (const { mesh } of this.rings) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}
