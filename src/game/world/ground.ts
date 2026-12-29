import * as THREE from 'three';
import {
  AMPHITHEATER,
  AREAS,
  BUILDINGS,
  CAMPUS_BOUNDS,
  COURT,
  PATHS,
  PLAZAS,
  ROADS,
  SOCCER,
} from '../../../shared/world/campus';
import { GeoBuilder } from '../render/geo';
import { patch, worldUniforms } from '../render/materials';

const WIDTH = CAMPUS_BOUNDS.maxX - CAMPUS_BOUNDS.minX;
const DEPTH = CAMPUS_BOUNDS.maxZ - CAMPUS_BOUNDS.minZ;
/** Mask pixels per metre. The shader sharpens edges, so this can stay small. */
const DENSITY = 6;

export interface GroundMask {
  texture: THREE.CanvasTexture;
  /** True where lawn grows. */
  isGrass: (x: number, z: number) => boolean;
}

/** Paints which surface covers each spot: red paths, green roads, blue brick plazas. */
export function paintGroundMask(): GroundMask {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * DENSITY;
  canvas.height = DEPTH * DENSITY;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let pixels: Uint8ClampedArray | null = null;
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(DENSITY, DENSITY);
    ctx.translate(-CAMPUS_BOUNDS.minX, -CAMPUS_BOUNDS.minZ);
    ctx.lineCap = 'round';
    const line = (from: [number, number], to: [number, number], width: number): void => {
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.lineTo(...to);
      ctx.stroke();
    };
    ctx.strokeStyle = '#f00';
    ctx.fillStyle = '#f00';
    for (const path of PATHS) line(path.from, path.to, path.width);
    for (const building of BUILDINGS)
      ctx.fillRect(
        building.x - building.width / 2 - 1.3,
        building.z - building.depth / 2 - 1.3,
        building.width + 2.6,
        building.depth + 2.6,
      );
    ctx.fillRect(
      COURT.x - COURT.width / 2 - 2.5,
      COURT.z - COURT.length / 2 - 2.5,
      COURT.width + 5,
      COURT.length + 5,
    );
    ctx.fillStyle = '#00f';
    for (const plaza of PLAZAS) {
      ctx.beginPath();
      ctx.arc(plaza.x, plaza.z, plaza.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(AMPHITHEATER.x - 5, AMPHITHEATER.z, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f00';
    for (const road of ROADS) line(road.from, road.to, road.width + 2.4);
    ctx.strokeStyle = '#0f0';
    ctx.fillStyle = '#0f0';
    for (const road of ROADS) line(road.from, road.to, road.width);
    for (const area of AREAS)
      if (area.kind === 'parking')
        ctx.fillRect(area.minX, area.minZ, area.maxX - area.minX, area.maxZ - area.minZ);
    ctx.restore();
    pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  return {
    texture,
    isGrass: (x, z) => {
      if (!pixels) return false;
      const px = Math.floor((x - CAMPUS_BOUNDS.minX) * DENSITY);
      const pz = Math.floor((z - CAMPUS_BOUNDS.minZ) * DENSITY);
      if (px < 1 || pz < 1 || px >= canvas.width - 1 || pz >= canvas.height - 1) return false;
      const i = (pz * canvas.width + px) * 4;
      return pixels[i] + pixels[i + 1] + pixels[i + 2] < 60;
    },
  };
}

/** One draw call for the whole ground: the shader blends lawn, path, asphalt, and brick. */
export function createGround(
  mask: THREE.Texture,
  noise: THREE.Texture,
  detail: boolean,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2);
  const material = patch(
    new THREE.MeshPhongMaterial({ color: '#ffffff', shininess: 70, specular: '#000000' }),
    `ground-${detail}`,
    (shader) => {
      shader.uniforms.uMask = { value: mask };
      shader.uniforms.uNoise = { value: noise };
      shader.uniforms.uOrigin = {
        value: new THREE.Vector2(CAMPUS_BOUNDS.minX, CAMPUS_BOUNDS.minZ),
      };
      shader.uniforms.uSize = { value: new THREE.Vector2(WIDTH, DEPTH) };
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
          ${detail ? '#define GROUND_DETAIL' : ''}
          uniform sampler2D uMask;
          uniform sampler2D uNoise;
          uniform vec2 uOrigin;
          uniform vec2 uSize;
          uniform float uWetness;
          varying vec3 vGround;
          float groundWet = 0.0;
          float lineGrid(vec2 p, float width) {
            vec2 g = abs(fract(p) - 0.5);
            vec2 w = fwidth(p) * 1.2 + width;
            vec2 e = smoothstep(0.5 - w, vec2(0.5), g);
            return max(e.x, e.y);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `
          vec2 p = vGround.xz;
          vec2 maskUv = (p - uOrigin) / uSize;
          vec3 cover = texture2D(uMask, maskUv).rgb;
          float inside = step(0.0, maskUv.x) * step(maskUv.x, 1.0) * step(0.0, maskUv.y) * step(maskUv.y, 1.0);
          cover = smoothstep(0.38, 0.62, cover * inside);
          vec3 broad = texture2D(uNoise, p * 0.006).rgb;
          vec3 mid = texture2D(uNoise, p * 0.045).rgb;
          vec3 fine = texture2D(uNoise, p * 0.32).rgb;

          vec3 grass = mix(vec3(0.118, 0.262, 0.066), vec3(0.262, 0.41, 0.108), broad.r * 0.8 + mid.g * 0.35);
          grass = mix(grass, vec3(0.37, 0.44, 0.15), smoothstep(0.58, 0.8, mid.r) * 0.35);
          grass *= 0.8 + fine.g * 0.42;
          // Mowing stripes on the central green
          float lawn = step(-36.0, p.x) * step(p.x, 36.0) * step(-22.0, p.y) * step(p.y, 42.0);
          grass *= 1.0 + lawn * 0.08 * sign(sin((p.x + p.y) * 0.7));

          vec3 path = mix(vec3(0.62, 0.53, 0.41), vec3(0.72, 0.64, 0.52), mid.g);
          vec3 road = mix(vec3(0.088, 0.096, 0.11), vec3(0.14, 0.148, 0.16), mid.g);
          vec3 plaza = vec3(0.50, 0.235, 0.16);
          #ifdef GROUND_DETAIL
          path *= 0.9 + fine.b * 0.17;
          path = mix(path, path * 0.68, lineGrid(p / 1.6, 0.006) * 0.75);
          road *= 0.82 + fine.b * 0.42;
          vec2 b = p * vec2(2.2, 4.4);
          b.x += step(1.0, mod(b.y, 2.0)) * 0.5;
          float brickTone = fract(sin(dot(floor(b), vec2(12.98, 78.23))) * 437.5);
          plaza *= 0.8 + brickTone * 0.45;
          plaza = mix(plaza, vec3(0.6, 0.48, 0.36), lineGrid(b, 0.03) * 0.8);
          #endif

          vec3 ground = mix(grass, path, cover.r);
          ground = mix(ground, plaza, cover.b);
          ground = mix(ground, road, cover.g);
          float hard = max(max(cover.r, cover.g), cover.b);
          float puddle = smoothstep(0.5, 0.66, broad.g + mid.r * 0.4 - 0.16) * hard;
          groundWet = uWetness * mix(0.3, 1.0, hard);
          ground *= 1.0 - groundWet * (0.3 + puddle * 0.25);
          groundWet *= 0.35 + puddle;
          diffuseColor.rgb = ground;
          `,
        )
        .replace(
          '#include <specularmap_fragment>',
          '#include <specularmap_fragment>\nspecularStrength = groundWet;',
        )
        .replace(
          '#include <lights_phong_fragment>',
          '#include <lights_phong_fragment>\nmaterial.specularColor = vec3(0.42) * groundWet;',
        );
    },
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}

/** Painted markings and sports surfaces that sit just above the ground. */
export function createMarkings(): THREE.Mesh {
  const g = new GeoBuilder();
  const flat = (x: number, z: number, w: number, d: number, tint: string, y = 0.012): void => {
    g.box(w, 0.004, d, tint, { x, y, z });
  };
  const ring = (
    x: number,
    z: number,
    radius: number,
    tint: string,
    from = 0,
    arc = Math.PI * 2,
  ): void => {
    const steps = Math.ceil((arc * radius) / 0.7);
    for (let i = 0; i < steps; i += 1) {
      const a = from + ((i + 0.5) / steps) * arc;
      g.box(0.11, 0.004, (arc * radius) / steps + 0.05, tint, {
        x: x + Math.cos(a) * radius,
        y: 0.02,
        z: z + Math.sin(a) * radius,
        ry: -a,
      });
    }
  };
  const white = '#f3f1e6';
  const yellow = '#e2b13c';

  // Pitch
  const { x: sx, z: sz, length, width } = SOCCER;
  for (let i = 0; i < 10; i += 1)
    flat(
      sx - length / 2 + (i + 0.5) * (length / 10),
      sz,
      length / 10,
      width,
      i % 2 ? '#5d9440' : '#6aa24a',
      0.006,
    );
  const outline = (x: number, z: number, w: number, d: number): void => {
    flat(x, z - d / 2, w, 0.12, white, 0.016);
    flat(x, z + d / 2, w, 0.12, white, 0.016);
    flat(x - w / 2, z, 0.12, d, white, 0.016);
    flat(x + w / 2, z, 0.12, d, white, 0.016);
  };
  outline(sx, sz, length, width);
  flat(sx, sz, 0.12, width, white, 0.016);
  ring(sx, sz, 5, white);
  flat(sx, sz, 0.4, 0.4, white, 0.017);
  for (const side of [-1, 1]) {
    outline(sx + side * (length / 2 - 4.5), sz, 9, 20);
    outline(sx + side * (length / 2 - 1.75), sz, 3.5, 11);
  }

  // Basketball court
  flat(COURT.x, COURT.z, COURT.width + 3, COURT.length + 3, '#35607e', 0.01);
  flat(COURT.x, COURT.z, COURT.width, COURT.length, '#c66a45', 0.016);
  const lift = (draw: () => void): void => {
    g.at(0, 0.008, 0, 0, draw);
  };
  lift(() => {
    outline(COURT.x, COURT.z, COURT.width, COURT.length);
    flat(COURT.x, COURT.z, COURT.width, 0.1, white, 0.016);
    ring(COURT.x, COURT.z, 1.8, white);
    for (const side of [-1, 1]) {
      const end = COURT.z + (side * COURT.length) / 2;
      flat(COURT.x, end - side * 2.9, 4.9, 5.8, '#35607e', 0.013);
      outline(COURT.x, end - side * 2.9, 4.9, 5.8);
      ring(COURT.x, end - side * 1.6, 6.6, white, side > 0 ? Math.PI : 0, Math.PI);
    }
  });

  // Road centre lines and parking bays
  for (const road of ROADS) {
    const dx = road.to[0] - road.from[0];
    const dz = road.to[1] - road.from[1];
    const run = Math.hypot(dx, dz);
    if (run < 40) continue;
    for (let along = 4; along < run - 4; along += 6)
      flat(
        road.from[0] + (dx / run) * along,
        road.from[1] + (dz / run) * along,
        dx !== 0 ? 2.6 : 0.16,
        dx !== 0 ? 0.16 : 2.6,
        yellow,
      );
  }
  for (const lot of AREAS) {
    if (lot.kind !== 'parking') continue;
    for (const row of [lot.minZ + 5, lot.minZ + 17.5, lot.maxZ - 17.5, lot.maxZ - 5])
      for (let x = lot.minX + 2.5; x < lot.maxX - 1; x += 3) flat(x, row, 0.12, 5, white);
  }
  // Zebra crossings where the promenades meet the south road
  for (const x of [0, -116, 118])
    for (let i = -3; i <= 3; i += 1) flat(x + i * 0.9, 105, 0.5, 8, white, 0.014);

  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** Short grass blades that follow the camera and wrap around it, so density never costs memory. */
export class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly cell = 0.52;
  private readonly side: number;
  private lastX = Infinity;
  private lastZ = Infinity;

  constructor(
    private readonly mask: GroundMask,
    density: 'medium' | 'high',
  ) {
    this.side = density === 'high' ? 84 : 52;
    const blade = new THREE.BufferGeometry();
    const vertices: number[] = [];
    const tips: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 + i;
      const cx = Math.sin(a) * 0.14;
      const cz = Math.cos(a) * 0.14;
      const lean = 0.09;
      const h = 0.13 + (i % 3) * 0.05;
      vertices.push(
        cx - 0.025,
        0,
        cz,
        cx + 0.025,
        0,
        cz,
        cx + Math.sin(a) * lean,
        h,
        cz + Math.cos(a) * lean,
      );
      tips.push(0, 0, 1);
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    blade.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        vertices.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    blade.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(
        tips.flatMap((t) => [0.55 + t * 0.6, 0.55 + t * 0.6, 0.55 + t * 0.5]),
        3,
      ),
    );
    const material = patch(
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      'grass-blades',
      (shader) => {
        shader.vertexShader =
          `uniform float uTime;\nuniform float uWind;\n${shader.vertexShader}`.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
          float phase = instanceMatrix[3].x * 0.5 + instanceMatrix[3].z * 0.4;
          transformed.x += sin(uTime * 1.9 + phase) * 0.22 * transformed.y * uWind;`,
          );
        // Blades are lit like the lawn beneath them, whichever side faces the camera.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
        );
      },
    );
    this.mesh = new THREE.InstancedMesh(blade, material, this.side * this.side);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(this.side * this.side * 3),
      3,
    );
  }

  update(x: number, z: number): void {
    if (Math.abs(x - this.lastX) + Math.abs(z - this.lastZ) < 1.5) return;
    this.lastX = x;
    this.lastZ = z;
    const half = this.side / 2;
    const ox = Math.round(x / this.cell);
    const oz = Math.round(z / this.cell);
    const matrix = this.mesh.instanceMatrix.array as Float32Array;
    const tint = this.mesh.instanceColor?.array as Float32Array;
    let count = 0;
    for (let i = -half; i < half; i += 1)
      for (let j = -half; j < half; j += 1) {
        const cx = ox + i;
        const cz = oz + j;
        const n = Math.sin(cx * 127.1 + cz * 311.7) * 43758.5453;
        const r1 = n - Math.floor(n);
        const m = Math.sin(cx * 269.5 + cz * 183.3) * 28001.83;
        const r2 = m - Math.floor(m);
        const px = (cx + r1 * 0.9) * this.cell;
        const pz = (cz + r2 * 0.9) * this.cell;
        const reach = Math.hypot(px - x, pz - z) / (half * this.cell);
        if (reach > 1 || !this.mask.isGrass(px, pz)) continue;
        const size = (0.55 + r1 * 0.75) * Math.min(1, (1 - reach) * 4);
        const c = Math.cos(r2 * 6.28) * size;
        const s = Math.sin(r2 * 6.28) * size;
        matrix.set([c, 0, -s, 0, 0, size, 0, 0, s, 0, c, 0, px, 0, pz, 1], count * 16);
        tint.set([0.3 + r2 * 0.2, 0.55 + r1 * 0.2, 0.13 + r2 * 0.06], count * 3);
        count += 1;
      }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export { worldUniforms };
