import * as THREE from 'three';
import { createRng } from '../../../shared/core/math';

/** Values every world shader reads. One object, updated once per frame by the environment. */
export const worldUniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWetness: { value: 0 },
  uWind: { value: 1 },
};

/** Tileable value-noise texture used for grass, asphalt, clouds, and water. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const rng = createRng(99);
  const data = new Uint8Array(size * size * 4);
  const layer = (cells: number): ((x: number, y: number) => number) => {
    const grid = Float32Array.from({ length: cells * cells }, () => rng());
    const ease = (t: number): number => t * t * (3 - 2 * t);
    return (x, y) => {
      const gx = (x / size) * cells;
      const gy = (y / size) * cells;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = ease(gx - x0);
      const ty = ease(gy - y0);
      const at = (ix: number, iy: number): number => grid[(iy % cells) * cells + (ix % cells)];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      return top + (bottom - top) * ty;
    };
  };
  const broad = [layer(4), layer(8), layer(16)];
  const fine = [layer(32), layer(64), layer(128)];
  const speck = layer(size);
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      data[i] = 255 * (broad[0](x, y) * 0.5 + broad[1](x, y) * 0.3 + broad[2](x, y) * 0.2);
      data[i + 1] = 255 * (fine[0](x, y) * 0.4 + fine[1](x, y) * 0.35 + fine[2](x, y) * 0.25);
      data[i + 2] = 255 * speck(x, y);
      data[i + 3] = 255;
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Tileable canvas texture sized in metres: `metres` is the width one repeat covers. */
function canvasTexture(
  size: number,
  metres: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / metres, 1 / metres);
  texture.anisotropy = 8;
  return texture;
}

/** Brick courses in near-white tones, so vertex colour decides the actual hue. */
export function brickTexture(size = 512): THREE.CanvasTexture {
  return canvasTexture(size, 2.4, (ctx) => {
    const rng = createRng(7);
    ctx.fillStyle = '#c9beb0';
    ctx.fillRect(0, 0, size, size);
    const rows = 20;
    const columns = 8;
    const h = size / rows;
    const w = size / columns;
    for (let row = 0; row < rows; row += 1)
      for (let column = -1; column < columns; column += 1) {
        const tone = 214 + rng() * 41;
        const seed = ((column + columns) % columns) + row * 13;
        const warm = (seed * 7) % 5 === 0 ? 0.86 : 1;
        ctx.fillStyle = `rgb(${tone * warm},${tone * 0.97 * warm},${tone * 0.94 * warm})`;
        ctx.fillRect(column * w + (row % 2 ? w / 2 : 0) + 1.2, row * h + 1.2, w - 2.4, h - 2.4);
      }
  });
}

export function floorTexture(
  kind: 'wood' | 'tile' | 'carpet' | 'rubber',
  size = 512,
): THREE.CanvasTexture {
  return canvasTexture(size, kind === 'wood' ? 2.4 : 2, (ctx) => {
    const rng = createRng(21);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    if (kind === 'wood') {
      const planks = 12;
      const w = size / planks;
      for (let i = 0; i < planks; i += 1) {
        const tone = 205 + rng() * 46;
        ctx.fillStyle = `rgb(${tone},${tone * 0.98},${tone * 0.95})`;
        ctx.fillRect(i * w, 0, w - 1.4, size);
        const joint = rng() * size;
        ctx.fillStyle = 'rgba(70,40,20,0.35)';
        ctx.fillRect(i * w, joint, w, 1.6);
        ctx.fillRect((i + 1) * w - 1.4, 0, 1.4, size);
        ctx.strokeStyle = 'rgba(90,55,25,0.10)';
        for (let k = 0; k < 4; k += 1) {
          const x = i * w + rng() * w;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.bezierCurveTo(x + 3, size * 0.3, x - 3, size * 0.7, x, size);
          ctx.stroke();
        }
      }
    } else if (kind === 'tile') {
      const n = 4;
      const w = size / n;
      for (let y = 0; y < n; y += 1)
        for (let x = 0; x < n; x += 1) {
          const tone = 232 + rng() * 20 - ((x + y) % 2) * 10;
          ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
          ctx.fillRect(x * w + 1.5, y * w + 1.5, w - 3, w - 3);
        }
    } else {
      const speckles = kind === 'carpet' ? 26000 : 9000;
      for (let i = 0; i < speckles; i += 1) {
        const tone = kind === 'carpet' ? 205 + rng() * 50 : rng() < 0.5 ? 170 : 255;
        ctx.fillStyle = `rgba(${tone},${tone},${tone},0.6)`;
        ctx.fillRect(rng() * size, rng() * size, 2, 2);
      }
    }
  });
}

/** Paints text onto a transparent canvas for signs. Returns the texture and its aspect ratio. */
export function textTexture(
  lines: { text: string; size: number; color: string; weight?: number }[],
  options: {
    width: number;
    height: number;
    background?: string;
    radius?: number;
    align?: CanvasTextAlign;
  },
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = options.width;
  canvas.height = options.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (options.background) {
      ctx.fillStyle = options.background;
      ctx.beginPath();
      ctx.roundRect(0, 0, options.width, options.height, options.radius ?? 0);
      ctx.fill();
    }
    ctx.textAlign = options.align ?? 'center';
    ctx.textBaseline = 'middle';
    const total = lines.reduce((sum, line) => sum + line.size * 1.2, 0);
    let y = (options.height - total) / 2;
    for (const line of lines) {
      ctx.fillStyle = line.color;
      let { size } = line;
      const font = (): string =>
        `${line.weight ?? 700} ${size}px "Bricolage Grotesque Variable", "Trebuchet MS", sans-serif`;
      ctx.font = font();
      const available = options.width * 0.92;
      const measured = ctx.measureText(line.text).width;
      if (measured > available) {
        size *= available / measured;
        ctx.font = font();
      }
      ctx.fillText(line.text, options.width / 2, y + line.size * 0.6);
      y += line.size * 1.2;
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Adds shared uniforms and shader edits to a built-in material, with a stable program key. */
export function patch<T extends THREE.Material>(
  material: T,
  key: string,
  edit: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worldUniforms);
    edit(shader);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

export interface WorldMaterials {
  main: THREE.MeshLambertMaterial;
  brick: THREE.MeshLambertMaterial;
  glass: THREE.MeshPhongMaterial;
  /** Windows with somebody still inside after dark. */
  lit: THREE.MeshPhongMaterial;
  glow: THREE.MeshLambertMaterial;
  foliage: THREE.MeshLambertMaterial;
  tint: THREE.MeshLambertMaterial;
  water: THREE.MeshPhongMaterial;
  dispose: () => void;
}

const nightGlow =
  (strength: string) =>
  (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    shader.fragmentShader = `uniform float uNight;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `totalEmissiveRadiance = vColor.rgb * uNight * ${strength};`,
    );
  };

export function createMaterials(textures: 'low' | 'high'): WorldMaterials {
  const brick = textures === 'high' ? brickTexture() : null;
  const main = new THREE.MeshLambertMaterial({ vertexColors: true });
  const brickMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    ...(brick ? { map: brick } : {}),
  });
  const glassOptions = { vertexColors: true, shininess: 90, specular: '#6f8791' };
  const glass = new THREE.MeshPhongMaterial(glassOptions);
  const lit = patch(
    new THREE.MeshPhongMaterial({ ...glassOptions, emissive: '#ffbf63' }),
    'lit',
    (shader) => {
      shader.fragmentShader = `uniform float uNight;\n${shader.fragmentShader}`.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance = emissive * uNight * 0.92;',
      );
    },
  );
  const glow = patch(
    new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffffff' }),
    'glow',
    nightGlow('1.6'),
  );
  const foliage = patch(
    new THREE.MeshLambertMaterial({ vertexColors: true }),
    'foliage',
    (shader) => {
      shader.vertexShader =
        `uniform float uTime;\nuniform float uWind;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float swayPhase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
        float swayHeight = transformed.y * transformed.y * 0.9;
        transformed.x += sin(uTime * 1.3 + swayPhase) * 0.045 * swayHeight * uWind;
        transformed.z += cos(uTime * 1.07 + swayPhase * 1.4) * 0.035 * swayHeight * uWind;
        #endif`,
        );
    },
  );
  const tint = new THREE.MeshPhongMaterial({
    vertexColors: true,
    shininess: 60,
    specular: '#444444',
  }) as unknown as THREE.MeshLambertMaterial;
  const water = patch(
    new THREE.MeshPhongMaterial({
      color: '#4fa3b5',
      shininess: 140,
      specular: '#cfeef2',
      transparent: true,
      opacity: 0.88,
    }),
    'water',
    (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPosition;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWaterPosition = (modelMatrix * vec4(position, 1.0)).xyz;',
        );
      shader.fragmentShader =
        `uniform float uTime;\nvarying vec3 vWaterPosition;\n${shader.fragmentShader}`.replace(
          '#include <normal_fragment_maps>',
          `vec2 ripple = vWaterPosition.xz * 5.0;
        normal = normalize(normal + vec3(
          sin(ripple.x + uTime * 2.1) + sin(ripple.y * 1.7 - uTime * 1.6),
          0.0,
          cos(ripple.y + uTime * 1.8) + cos(ripple.x * 1.3 + uTime * 1.2)) * 0.09);`,
        );
    },
  );
  const all = [main, brickMaterial, glass, lit, glow, foliage, tint, water];
  return {
    main,
    brick: brickMaterial,
    glass,
    lit,
    glow,
    foliage,
    tint,
    water,
    dispose: () => {
      for (const material of all) material.dispose();
      brick?.dispose();
    },
  };
}
