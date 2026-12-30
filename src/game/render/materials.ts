import * as THREE from 'three';
import { createRng } from '../../../shared/core/math';
import { TextureLibrary, type LeafName, type SurfaceName } from './textures';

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

export type Solid = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
export type Glossy = THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;

export interface WorldMaterials {
  textures: TextureLibrary;
  /** True when materials are lit per pixel with relief and reflections. */
  rich: boolean;
  /** Plain vertex-coloured surfaces: furniture, trim, props. */
  main: Solid;
  /** Dark reflective window glass. */
  glass: Glossy;
  /** Windows with somebody still inside after dark. */
  lit: Glossy;
  glow: Solid;
  /** Car paint: multiplied by a colour for each instance. */
  tint: Glossy;
  water: Glossy;
  /** Textured surface; vertex colours tint it. Coordinates are in metres. */
  surface: (name: SurfaceName) => Solid;
  leaf: (name: LeafName) => Solid;
  bark: (name: 'bark-oak' | 'bark-pine') => Solid;
  dispose: () => void;
}

const nightGlow =
  (colour: string, strength: string) =>
  (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    shader.fragmentShader = `uniform float uNight;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `totalEmissiveRadiance = ${colour} * uNight * ${strength};`,
    );
  };

/** Leaves and branches lean with the wind, further the higher they are. */
export const SWAY = `#include <begin_vertex>
  #ifdef USE_INSTANCING
  float swayPhase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
  float swayHeight = max(0.0, transformed.y - 0.6);
  transformed.x += (sin(uTime * 1.1 + swayPhase) + sin(uTime * 2.7 + swayPhase * 2.0 + position.y) * 0.35) * 0.0045 * swayHeight * uWind;
  transformed.z += cos(uTime * 0.9 + swayPhase * 1.4 + position.x) * 0.0035 * swayHeight * uWind;
  #endif`;

const ROUGHNESS: Partial<Record<SurfaceName, number>> = {
  brick: 0.9,
  precast: 0.85,
  metal: 0.45,
  vinyl: 0.42,
  terrazzo: 0.3,
  oak: 0.5,
  walnut: 0.5,
  leather: 0.5,
  'floor-concrete': 0.5,
};

/** Low quality lights surfaces per vertex; everything above it uses physically based shading. */
export function createMaterials(options: {
  rich: boolean;
  detail: boolean;
  anisotropy?: number;
}): WorldMaterials {
  const { rich } = options;
  const textures = new TextureLibrary(rich && options.detail, options.anisotropy);
  const made = new Set<THREE.Material>();
  const track = <T extends THREE.Material>(material: T): T => {
    made.add(material);
    return material;
  };
  const solid = (
    shared: THREE.MeshLambertMaterialParameters,
    standard: THREE.MeshStandardMaterialParameters = {},
  ): Solid =>
    track(
      rich
        ? new THREE.MeshStandardMaterial({ roughness: 0.85, ...shared, ...standard })
        : new THREE.MeshLambertMaterial(shared),
    );
  const glossy = (
    shared: THREE.MeshLambertMaterialParameters,
    standard: THREE.MeshStandardMaterialParameters,
    phong: THREE.MeshPhongMaterialParameters,
  ): Glossy =>
    track(
      rich
        ? new THREE.MeshStandardMaterial({ ...shared, ...standard })
        : new THREE.MeshPhongMaterial({ ...shared, ...phong }),
    );

  const pane = { roughness: 0.07, metalness: 0, envMapIntensity: 2 };
  const sheen = { shininess: 90, specular: '#6f8791' };
  const glass = glossy({ vertexColors: true }, pane, sheen);
  const lit = patch(
    glossy({ vertexColors: true, emissive: '#ffffff' }, pane, sheen),
    `lit-${rich}`,
    nightGlow('vec3(1.0, 0.74, 0.42)', '0.85'),
  );
  const glow = patch(
    solid({ vertexColors: true, emissive: '#ffffff' }),
    `glow-${rich}`,
    nightGlow('vColor.rgb', '2.2'),
  );
  const tint = glossy(
    { vertexColors: true },
    { roughness: 0.32, metalness: 0.25, envMapIntensity: 1.1 },
    { shininess: 60, specular: '#444444' },
  );
  const water = patch(
    glossy(
      { color: '#31474a', transparent: true, opacity: 0.9 },
      { roughness: 0.08, metalness: 0, envMapIntensity: 1.4 },
      { shininess: 140, specular: '#cfeef2' },
    ),
    `water-${rich}`,
    (shader) => {
      shader.uniforms.uWaves = { value: textures.waves() };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPosition;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWaterPosition = (modelMatrix * vec4(position, 1.0)).xyz;',
        );
      shader.fragmentShader =
        `uniform float uTime;\nuniform sampler2D uWaves;\nvarying vec3 vWaterPosition;\n${shader.fragmentShader}`.replace(
          '#include <normal_fragment_maps>',
          `vec2 ripple = vWaterPosition.xz * 0.22;
        vec3 wave = texture2D(uWaves, ripple + uTime * vec2(0.012, 0.018)).xyz
          + texture2D(uWaves, ripple * 1.9 - uTime * vec2(0.021, 0.009)).xyz - 1.0;
        normal = normalize(normal + (viewMatrix * vec4(wave.x, 0.0, wave.y, 0.0)).xyz * 0.22);`,
        );
    },
  );

  const surfaces = new Map<string, Solid>();
  const cached = (name: string, make: () => Solid): Solid => {
    let material = surfaces.get(name);
    if (!material) {
      material = make();
      surfaces.set(name, material);
    }
    return material;
  };
  const surface = (name: SurfaceName): Solid =>
    cached(name, () => {
      const relief = textures.relief(name);
      return solid(
        { vertexColors: true, map: textures.colour(name) },
        {
          roughness: ROUGHNESS[name] ?? 0.88,
          metalness: name === 'metal' ? 0.35 : 0,
          ...(relief ? { normalMap: relief } : {}),
        },
      );
    });
  const leaf = (name: LeafName): Solid =>
    cached(name, () => {
      const material = patch(
        solid(
          {
            vertexColors: true,
            map: textures.leaf(name),
            alphaTest: 0.42,
            side: THREE.DoubleSide,
          },
          { roughness: 1, envMapIntensity: 0.5 },
        ),
        `leaf-${rich}`,
        (shader) => {
          shader.vertexShader =
            `uniform float uTime;\nuniform float uWind;\n${shader.vertexShader}`.replace(
              '#include <begin_vertex>',
              SWAY,
            );
          // Both sides of a leaf are lit like the outside of the crown, and light passes through.
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <normal_fragment_begin>',
              'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
            )
            .replace(
              '#include <lights_physical_fragment>',
              '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.0);\nmaterial.specularF90 = 0.0;',
            )
            .replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
              #if NUM_DIR_LIGHTS > 0
              float through = pow(max(0.0, dot(normalize(vViewPosition), -directionalLights[0].direction)), 3.0);
              reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * through * 0.2;
              #endif`,
            );
        },
      );
      return material;
    });
  const bark = (name: 'bark-oak' | 'bark-pine'): Solid =>
    cached(name, () => {
      const relief = textures.relief(name);
      return patch(
        solid({ map: textures.colour(name) }, relief ? { normalMap: relief } : {}),
        `bark-${rich}`,
        (shader) => {
          shader.vertexShader =
            `uniform float uTime;\nuniform float uWind;\n${shader.vertexShader}`.replace(
              '#include <begin_vertex>',
              SWAY,
            );
        },
      );
    });

  return {
    textures,
    rich,
    main: solid({ vertexColors: true }, { roughness: 0.78 }),
    glass,
    lit,
    glow,
    tint,
    water,
    surface,
    leaf,
    bark,
    dispose: () => {
      for (const material of made) material.dispose();
      textures.dispose();
    },
  };
}
