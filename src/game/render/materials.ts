import { roomLit } from './indoors';
import * as THREE from 'three';
import { createRng } from '../../../shared/core/math';
import { TextureLibrary, type LeafName, type SurfaceName } from './textures';

/** Values every world shader reads. One object, updated once per frame by the environment. */
export const worldUniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWetness: { value: 0 },
  uWind: { value: 1 },
  uRain: { value: 0 },
  /** 0..1 how much of the light comes from the whole sky instead of the sun. */
  uOvercast: { value: 0 },
  /** Snow lying on whatever faces the sky. */
  uSnow: { value: 0 },
  /** How far the lawns have turned to straw, and how many leaves lie on them. */
  uDry: { value: 0 },
  uLitter: { value: 0 },
  /** Metres from the camera to whoever it follows. Leaves in between open up. 0 leaves them alone. */
  uClear: { value: 0 },
};

/**
 * 1 while the scene is drawn for reflections. Shiny surfaces then leave one plus their share of
 * mirrored light in the alpha channel, for the pass that follows the rays. Leaves and hair use the
 * range below one for how much of a pixel they cover.
 */
export const mirrorUniform = { value: 0 };
/** Adds light to what is behind, and leaves the note on reflections alone. */
export const GLOWING = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;
const mirrored = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.uniforms.uMirror = mirrorUniform;
  shader.fragmentShader = `uniform float uMirror;\n${shader.fragmentShader}`.replace(
    '#include <opaque_fragment>',
    `#include <opaque_fragment>
    #ifdef OPAQUE
    if (uMirror > 0.0) {
      float mirrorEdge = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
      float mirrorSmooth = 1.0 - smoothstep(0.12, 0.62, material.roughness);
      gl_FragColor.a = 1.0 + mirrorSmooth * mix(max(material.specularColor.g, 0.04), 1.0, mirrorEdge);
    }
    #endif`,
  );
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
    if (material instanceof THREE.MeshStandardMaterial) {
      roomLit(shader);
      mirrored(shader);
    }
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** White in the middle, fading to black at the rim, as a soft box. */
function duskTexture(): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const fade = (i: number): number => {
    const away = Math.abs((i + 0.5) / size - 0.5) * 2;
    const t = Math.min(1, Math.max(0, (1 - away) / 0.34));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1)
      data.fill(fade(x) * fade(y) * 255, (y * size + x) * 4, (y * size + x) * 4 + 4);
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Lays snow on whatever faces the sky. */
const snowed = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.fragmentShader = `uniform float uSnow;\n${shader.fragmentShader}`.replace(
    '#include <color_fragment>',
    `#include <color_fragment>
    if (uSnow > 0.0) {
      float upward = dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), smoothstep(0.55, 0.85, upward) * uSnow);
    }`,
  );
};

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
  /** Windows of a building, with a room behind each: `u` in metres, one storey is four units of `v`. */
  pane: Glossy;
  glow: Solid;
  /** Car paint: multiplied by a colour for each instance. */
  tint: Glossy;
  /** The soft dark under a parked or driving vehicle, on a flat square. */
  shade: THREE.Material;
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

/** Rooms drawn behind flat glass: the view ray is followed to the walls, floor, or ceiling. */
const ROOMS = `
  float paneHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 roomBehind(vec2 at, vec3 ray) {
    const vec3 SIZE = vec3(5.4, 3.35, 6.5);
    vec2 cell = floor(at / vec2(5.4, 4.0));
    vec3 p = vec3(at - cell * vec2(5.4, 4.0), 0.0);
    p.y = min(p.y, SIZE.y - 0.01);
    float seed = paneHash(cell + 7.0);
    float other = paneHash(cell + 41.0);
    vec3 safe = sign(ray) * max(abs(ray), vec3(1e-4));
    vec3 far3 = (step(0.0, safe) * SIZE - p) / safe;
    float reach = min(far3.x, min(far3.y, far3.z));
    vec3 hit = p + safe * reach;
    vec3 wall = mix(vec3(0.62, 0.58, 0.5), vec3(0.5, 0.55, 0.57), seed);
    vec3 seen;
    float lamp = 0.0;
    if (reach == far3.y) {
      if (safe.y > 0.0) {
        vec2 tile = fract(hit.xz / vec2(1.8, 2.2)) - 0.5;
        lamp = step(abs(tile.x), 0.16) * step(abs(tile.y), 0.36);
        seen = vec3(0.7);
      } else seen = mix(vec3(0.24, 0.2, 0.16), vec3(0.2, 0.22, 0.25), other);
    } else if (reach == far3.z) {
      seen = wall;
      vec2 board = abs(hit.xy - vec2(1.4 + 2.4 * other, 1.6));
      if (board.x < 1.1 && board.y < 0.6) seen = seed > 0.5 ? vec3(0.85) : vec3(0.1, 0.16, 0.15);
      float door = abs(hit.x - 4.6);
      if (door < 0.45 && hit.y < 2.15) seen = vec3(0.3, 0.19, 0.11);
    } else seen = wall * 0.82;
    // Furniture and people stand a few steps in, as dark shapes on one upright plane.
    float plane = (1.3 + 1.9 * other) / safe.z;
    if (plane < reach) {
      vec3 near = p + safe * plane;
      float slot = floor(near.x / 0.9);
      float kind = paneHash(vec2(slot, cell.x * 3.1 + cell.y));
      float x = abs(fract(near.x / 0.9) - 0.5) * 0.9;
      float height = kind < 0.45 ? 0.76 : kind < 0.62 ? 1.95 : 0.0;
      float width = kind < 0.45 ? 0.45 : 0.4;
      bool body = kind > 0.9 && x < 0.23 && near.y < 1.42;
      bool head = kind > 0.9 && length(vec2(x, near.y - 1.6)) < 0.12;
      if ((x < width && near.y < height && near.y > 0.0) || body || head) {
        seen = kind < 0.62 ? vec3(0.2, 0.15, 0.1) : vec3(0.13 + kind * 0.1, 0.14, 0.2);
        lamp = 0.0;
        reach = plane;
        hit = near;
      }
    }
    float deep = exp(-hit.z * 0.28);
    float day = 1.0 - uNight;
    float used = step(paneHash(cell + 91.0), mix(0.55, 0.62, uNight));
    vec3 bulb = mix(vec3(1.0, 0.78, 0.52), vec3(0.92, 0.97, 1.0), step(0.45, seed));
    vec3 light = vec3(0.5, 0.54, 0.58) * day * (0.1 + 0.55 * deep) + bulb * used * mix(0.16, 1.35, uNight);
    vec3 room = seen * light + bulb * lamp * used * mix(0.7, 3.0, uNight);
    // Blinds hang in some of the windows, each pulled down to its own height.
    vec2 bay = vec2(floor(at.x / 1.8), cell.y);
    float drop = paneHash(bay + 17.0);
    float edge = drop < 0.6 ? 9.0 : 3.1 - 2.3 * fract(drop * 7.3);
    if (p.y > edge) {
      float slat = 0.8 + 0.2 * sin(at.y * 90.0) * clamp(1.0 - fwidth(at.y) * 25.0, 0.0, 1.0);
      room = vec3(0.6, 0.57, 0.5) * slat * (0.42 * day + 0.03 + bulb * used * uNight * 0.7);
    }
    return room;
  }`;

const paneVaryings = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nvarying vec2 vPane;\nvarying vec3 vPaneAt;\nvarying vec3 vPaneOut;',
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vPane = uv;
      vPaneAt = (modelMatrix * vec4(position, 1.0)).xyz;
      vPaneOut = normalize(mat3(modelMatrix) * normal);`,
    );
};

function rooms(shader: THREE.WebGLProgramParametersWithUniforms): void {
  paneVaryings(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform float uNight;
      varying vec2 vPane;
      varying vec3 vPaneAt;
      varying vec3 vPaneOut;
      ${ROOMS}`,
    )
    .replace('#include <color_fragment>', 'vec3 through = vColor;\ndiffuseColor.rgb = vec3(0.012);')
    .replace(
      '#include <normal_fragment_maps>',
      `// No two sheets of glass hang quite true, so each mirrors the sky at its own angle.
      vec2 sheet = floor(vPane / vec2(1.25, 2.0));
      vec3 lean = vec3(paneHash(sheet) - 0.5, paneHash(sheet + 5.0) - 0.5, paneHash(sheet + 9.0) - 0.5);
      normal = normalize(normal + (viewMatrix * vec4(lean, 0.0)).xyz * 0.035);`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `vec3 outward = normalize(vPaneOut);
      vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), outward) + vec3(1e-5, 0.0, 0.0));
      vec3 look = normalize(vPaneAt - cameraPosition);
      vec3 ray = vec3(dot(look, across), look.y, max(0.02, -dot(look, outward)));
      float facing = clamp(ray.z, 0.0, 1.0);
      totalEmissiveRadiance = roomBehind(vPane, ray) * through * (1.0 - 0.9 * pow(1.0 - facing, 4.0));`,
    )
    .replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>
      // The sky map has no trees or neighbours in it, so the horizon it mirrors is darkened here.
      vec3 bounce = reflect(look, outward);
      float bearing = atan(bounce.x, bounce.z) * 9.0 + vPaneAt.x * 0.02 + vPaneAt.z * 0.02;
      float crowns = 0.12 + 0.05 * sin(bearing) + 0.035 * sin(bearing * 2.7 + 1.0) + 0.02 * sin(bearing * 7.1);
      radiance *= mix(vec3(0.16, 0.2, 0.13), vec3(1.0), smoothstep(crowns - 0.015, crowns + 0.03, bounce.y));`,
    );
}

/** Low quality: a dark pane by day, and whole rooms that glow or do not after dark. */
function simpleRooms(shader: THREE.WebGLProgramParametersWithUniforms): void {
  paneVaryings(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec2 vPane;')
    .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor * 0.16;')
    .replace(
      '#include <emissivemap_fragment>',
      `vec2 cell = floor(vPane / vec2(5.4, 4.0));
      float used = step(fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453), 0.42);
      totalEmissiveRadiance = vec3(1.0, 0.78, 0.5) * used * uNight * 0.8;`,
    );
}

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
  'brick-tan': 0.9,
  precast: 0.85,
  stone: 0.86,
  panel: 0.42,
  metal: 0.45,
  vinyl: 0.3,
  terrazzo: 0.2,
  oak: 0.36,
  walnut: 0.5,
  leather: 0.5,
  'floor-concrete': 0.36,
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
  const window = patch(
    glossy(
      { vertexColors: true, emissive: '#ffffff' },
      { roughness: 0.04, metalness: 0, envMapIntensity: 1.5 },
      sheen,
    ),
    `pane-${rich}`,
    rich ? rooms : simpleRooms,
  );
  const glow = patch(
    solid({ vertexColors: true, emissive: '#ffffff' }),
    `glow-${rich}`,
    nightGlow('vColor.rgb', '2.2'),
  );
  const tint = patch<Glossy>(
    rich
      ? new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          roughness: 0.4,
          metalness: 0.3,
          clearcoat: 1,
          clearcoatRoughness: 0.07,
          envMapIntensity: 1.1,
        })
      : new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: '#444444' }),
    `tint-${rich}`,
    snowed,
  );
  const dusk = duskTexture();
  const shade = new THREE.MeshBasicMaterial({
    color: '#05070a',
    alphaMap: dusk,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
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
      return patch(
        solid(
          { vertexColors: true, map: textures.colour(name) },
          {
            roughness: ROUGHNESS[name] ?? 0.88,
            metalness: name === 'metal' ? 0.35 : name === 'panel' ? 0.15 : 0,
            ...(relief ? { normalMap: relief } : {}),
          },
        ),
        `surface-${rich}`,
        snowed,
      );
    });
  const leaf = (name: LeafName): Solid =>
    cached(name, () => {
      const material = patch(
        solid(
          {
            vertexColors: true,
            map: textures.leaf(name),
            alphaTest: 0.4,
            alphaToCoverage: rich,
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
          shader.fragmentShader =
            `uniform float uSnow;\nuniform float uClear;\n${shader.fragmentShader}`
              .replace(
                '#include <map_fragment>',
                // One step sharper than usual: the smoothing of edges can take it, and leaves stay leaves.
                'diffuseColor *= texture2D(map, vMapUv, -1.3);',
              )
              .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.82, 0.88),
                smoothstep(0.35, 1.0, dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)) * uSnow * 0.28);`,
              )
              .replace(
                '#include <alphatest_fragment>',
                `if (uClear > 0.0 && vViewPosition.z < uClear) {
                // A hole in the crown, so a branch never hides the player.
                float open = 1.0 - smoothstep(0.55, 1.0, length(vViewPosition.xy) / (0.9 + vViewPosition.z * 0.32));
                open *= 1.0 - smoothstep(uClear - 0.8, uClear, vViewPosition.z);
                float speck = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
                if (speck < open * 1.02) discard;
              }
              #ifdef ALPHA_TO_COVERAGE
              // Up close a leaf has a sharp edge. Far away the smaller copies of the picture average
              // leaf and gap, and the share of leaf becomes the share of the pixel that is covered.
              float leafEdge = max(fwidth(diffuseColor.a) * 0.5, 0.001);
              float leafSharp = smoothstep(0.45 - leafEdge, 0.45 + leafEdge, diffuseColor.a);
              vec2 leafStep = fwidth(vMapUv) * 1024.0;
              float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vColor.rg * 91.0, vec2(0.06711056, 0.00583715))));
              diffuseColor.a = mix(leafSharp, clamp(diffuseColor.a * 1.15 + (grain - 0.5) * 0.35, 0.0, 1.0),
                smoothstep(8.0, 40.0, max(leafStep.x, leafStep.y)));
              if (diffuseColor.a < 0.12) discard;
              #else
              if (diffuseColor.a < alphaTest) discard;
              #endif`,
              )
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
              // Leaves pass on yellow-green light: a little from anywhere, much more towards the sun.
              float towards = max(0.0, dot(normalize(vViewPosition), -directionalLights[0].direction));
              vec3 passed = diffuseColor.rgb * vec3(1.2, 1.15, 0.45) * directionalLights[0].color;
              reflectedLight.directDiffuse += passed * (0.03 + 0.34 * pow(towards, 3.0));
              // The sky reaches the inside of a crown through gaps, so darker leaves get less of it.
              reflectedLight.indirectDiffuse *= 0.45 + 0.75 * vColor.g;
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
    main: patch(solid({ vertexColors: true }, { roughness: 0.78 }), `main-${rich}`, snowed),
    glass,
    pane: window,
    glow,
    tint,
    shade,
    water,
    surface,
    leaf,
    bark,
    dispose: () => {
      for (const material of made) material.dispose();
      shade.dispose();
      dusk.dispose();
      textures.dispose();
    },
  };
}
