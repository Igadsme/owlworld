import * as THREE from 'three';
import {
  GLTFLoader,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createRng, hashString, lerp } from '../../../shared/core/math';
import type { Season } from '../../../shared/env/clock';
import { getCampus, isTree, onRoad } from '../../../shared/world/campus';
import type { CampusId, Prop, PropKind } from '../../../shared/world/types';
import { furnish } from '../render/indoors';
import { loadPicture } from '../render/pictures';
import type { WorldMaterials } from '../render/materials';
import type { LeafName } from '../render/textures';
import type { Cars } from './cars';

export type PropMeshes = Map<string, THREE.Mesh[]>;

/** Loads the compressed models. Keys look like `bench_LOD0` and `tree-oak-1_LOD0`. */
export async function loadPropMeshes(onProgress?: (fraction: number) => void): Promise<PropMeshes> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const result: PropMeshes = new Map();
  const parts = [0, 0];
  await Promise.all(
    ['/assets/props.glb', '/assets/trees.glb'].map(async (url, i) => {
      const gltf = await loader.loadAsync(url, (event) => {
        if (event.total <= 0) return;
        parts[i] = event.loaded / event.total;
        onProgress?.((parts[0] + parts[1] * 3) / 4);
      });
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.children.forEach((node) => {
        const meshes: THREE.Mesh[] = [];
        node.traverse((child) => {
          if (child instanceof THREE.Mesh) meshes.push(child);
        });
        result.set(node.name, meshes);
      });
    }),
  );
  if (result.size === 0) throw new Error('The prop library is empty.');
  return result;
}

/** Parked cars get the same bodies as the ones that drive; the simplest model stays for far away. */
export function parkCars(library: PropMeshes, cars: Cars): void {
  for (const kind of ['sedan', 'suv'] as const) {
    const key = `car-${kind}_LOD`;
    const old = library.get(`${key}0`);
    const far = library.get(`${key}1`);
    if (!old || !far) continue;
    library.set(`${key}2`, far);
    for (const level of [0, 1] as const)
      library.set(
        `${key}${level}`,
        [...cars.parked(kind, level)].map(([part, geometry]) => {
          const material = new THREE.MeshStandardMaterial();
          material.name = part;
          return new THREE.Mesh(geometry, material);
        }),
      );
    disposeMeshes(new Map([[key, old]]));
  }
}

/**
 * Loads a model's pictures as ordinary files. The stock loader first tries out WebP support with a
 * `data:` address, which our content security policy forbids.
 */
function pictureFiles(parser: GLTFParser): GLTFLoaderPlugin {
  return {
    name: 'OWLWORLD_pictures',
    loadTexture: async (index) => {
      const json = parser.json as {
        textures: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
        images: { uri: string }[];
      };
      const entry = json.textures[index];
      const { uri } = json.images[entry.extensions?.EXT_texture_webp?.source ?? entry.source ?? 0];
      const texture = await loadPicture(`/assets/${uri}`);
      texture.flipY = false;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      return texture;
    },
  };
}

/** Furniture keeps the photographed materials it was made with. */
export async function loadFurniture(
  rich: boolean,
  pack: 'furniture' | 'objects',
): Promise<PropMeshes> {
  const loader = new GLTFLoader().register(pictureFiles);
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`/assets/${pack}.glb`);
  gltf.scene.updateMatrixWorld(true);
  const plain = new Map<THREE.Material, THREE.Material>();
  const result: PropMeshes = new Map();
  for (const node of gltf.scene.children) {
    const meshes: THREE.Mesh[] = [];
    node.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const source = child.material as THREE.MeshStandardMaterial;
      if (source.map) source.map.anisotropy = 4;
      if (!rich) {
        let simple = plain.get(source);
        if (!simple) {
          simple = new THREE.MeshLambertMaterial({
            map: source.map,
            color: source.color,
            alphaTest: source.alphaTest,
            side: source.side,
            transparent: source.transparent,
            opacity: source.opacity,
          });
          plain.set(source, simple);
        }
        child.material = simple;
      } else furnish(source);
      meshes.push(child);
    });
    result.set(node.name, meshes);
  }
  return result;
}

export function disposeMeshes(library: PropMeshes): void {
  for (const mesh of [...library.values()].flat()) {
    mesh.geometry.dispose();
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.map?.dispose();
    material.dispose();
  }
}

/** Models that stand in for each kind of prop, picked per copy. */
const MODELS: Partial<Record<PropKind, string[]>> = {
  'tree-oak': ['tree-oak-0', 'tree-oak-1'],
  'tree-maple': ['tree-maple-0', 'tree-maple-1'],
  'tree-myrtle': ['tree-myrtle-0'],
  'tree-pine': ['tree-pine-0', 'tree-pine-1'],
  bush: ['bush-0'],
  car: ['car-sedan', 'car-suv'],
};

type Shade = readonly [number, number, number];
/**
 * Two ends of the range each plant's leaves are tinted over, by season. The leaf pictures are
 * summer green, so autumn needs more red than white has.
 */
const SUMMER: Partial<Record<PropKind, [Shade, Shade]>> = {
  'tree-oak': [
    [0.46, 0.5, 0.63],
    [0.7, 0.7, 0.85],
  ],
  'tree-maple': [
    [0.49, 0.52, 0.54],
    [0.74, 0.7, 0.68],
  ],
  'tree-pine': [
    [0.66, 0.7, 0.77],
    [0.88, 0.87, 0.9],
  ],
  'tree-myrtle': [
    [0.49, 0.51, 0.63],
    [0.73, 0.72, 0.81],
  ],
  bush: [
    [0.42, 0.42, 0.56],
    [0.64, 0.61, 0.72],
  ],
};
const FOLIAGE: Record<Season, typeof SUMMER> = {
  summer: SUMMER,
  spring: {
    ...SUMMER,
    'tree-oak': [
      [0.57, 0.63, 0.56],
      [0.84, 0.85, 0.74],
    ],
    'tree-maple': [
      [0.66, 0.63, 0.5],
      [0.99, 0.87, 0.65],
    ],
    // Crape myrtles stand in for the spring blossom of redbuds and cherries.
    'tree-myrtle': [
      [2.3, 1.0, 2.6],
      [3.2, 1.7, 3.6],
    ],
  },
  autumn: {
    ...SUMMER,
    'tree-oak': [
      [1.7, 0.52, 0.2],
      [2.4, 0.95, 0.16],
    ],
    'tree-maple': [
      [2.7, 0.42, 0.18],
      [2.9, 1.15, 0.12],
    ],
    'tree-myrtle': [
      [1.9, 0.5, 0.25],
      [2.3, 0.95, 0.18],
    ],
    bush: [tone('#8a8a5a'), tone('#b0a86c')],
  },
  winter: {
    ...SUMMER,
    'tree-pine': [tone('#7d8d74'), tone('#a4ad8c')],
    bush: [tone('#6d7a5c'), tone('#97a07a')],
  },
};
const isDeciduous = (kind: PropKind): boolean => isTree(kind) && kind !== 'tree-pine';
const PAINT = [
  '#d9dadb',
  '#eceded',
  '#1b1c1e',
  '#8c9094',
  '#53575b',
  '#1f3350',
  '#5e1f22',
  '#2a2c2f',
  '#b9b6ae',
  '#34475a',
  '#e8e9ea',
  '#6f7377',
].map((hex) => new THREE.Color(hex));

function tone(hex: string): Shade {
  const { r, g, b } = new THREE.Color(hex);
  return [r, g, b];
}

interface Placement {
  /** 0..1, picks a shade. */
  tint: number;
  matrix: THREE.Matrix4;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: THREE.Color;
}

interface Range {
  /** Where the middle one of three detail levels begins. */
  close?: number;
  near: number;
  far: number;
  radius: number;
  height: number;
}

/** How far each prop is drawn at full detail, and at all. */
const range = (kind: PropKind): Range => {
  if (kind === 'tree-pine') return { near: 24, far: 80, radius: 11, height: 10 };
  if (isTree(kind)) return { near: 24, far: 80, radius: 8, height: 6 };
  if (kind === 'lamp') return { near: 30, far: 190, radius: 4, height: 2 };
  if (kind === 'car') return { close: 9, near: 30, far: 260, radius: 5, height: 1 };
  if (kind === 'goal' || kind === 'bus-shelter')
    return { near: 34, far: 260, radius: 5, height: 1 };
  if (kind === 'bush') return { near: 18, far: 130, radius: 1.6, height: 0.6 };
  return { near: 24, far: 130, radius: 2.5, height: 1 };
};

/** Width over height of the pictures taken of each tree. */
const CARD = { width: 384, height: 512 };

/** Photographs every tree model once, so that far away each one costs two triangles. */
function photograph(
  renderer: THREE.WebGLRenderer,
  library: PropMeshes,
  materials: WorldMaterials,
  names: string[],
): { texture: THREE.Texture; sizes: Map<string, [number, number]>; dispose: () => void } {
  const target = new THREE.WebGLRenderTarget(CARD.width * names.length, CARD.height, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    colorSpace: THREE.NoColorSpace,
  });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 100);
  const sizes = new Map<string, [number, number]>();
  const clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor('#55603f', 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  names.forEach((name, i) => {
    const group = new THREE.Group();
    const used: THREE.Material[] = [];
    const bare = name.endsWith('-bare');
    const model = library.get(`${name.replace('-bare', '')}_LOD0`) ?? [];
    for (const source of model) {
      const kind = (source.material as THREE.Material).name;
      const flat = new THREE.MeshBasicMaterial({
        map: kind.startsWith('leaf')
          ? materials.textures.leaf(kind as LeafName)
          : materials.textures.colour(kind as 'bark-oak'),
        vertexColors: kind.startsWith('leaf'),
        alphaTest: kind.startsWith('leaf') ? 0.45 : 0,
        side: THREE.DoubleSide,
      });
      // Sharper than the size asks for: a picture made of averages would be a solid blob.
      if (kind.startsWith('leaf'))
        flat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            'diffuseColor *= texture2D(map, vMapUv, -2.5);',
          );
        };
      used.push(flat);
      const mesh = new THREE.Mesh(source.geometry, flat);
      source.getWorldScale(mesh.scale);
      // Left in for the measurements, so that both pictures of a tree have the same frame.
      if (bare && kind.startsWith('leaf')) mesh.layers.set(1);
      group.add(mesh);
    }
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const width = Math.max(-box.min.x, box.max.x) * 2;
    const height = box.max.y;
    sizes.set(name, [width, height]);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = height;
    camera.bottom = 0;
    camera.position.set(0, 0, 50);
    camera.updateProjectionMatrix();
    target.viewport.set(i * CARD.width, 0, CARD.width, CARD.height);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    scene.remove(group);
    used.forEach((material) => material.dispose());
  });
  renderer.setRenderTarget(null);
  renderer.autoClear = autoClear;
  renderer.setClearColor(clear, alpha);
  return { texture: target.texture, sizes, dispose: () => target.dispose() };
}

/** Flat trees that turn to face the camera, lit as if they were round. */
class TreeCards {
  readonly mesh: THREE.InstancedMesh;
  private readonly offsets: THREE.InstancedBufferAttribute;

  constructor(
    texture: THREE.Texture,
    private readonly count: number,
    capacity: number,
    rich: boolean,
  ) {
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.offsets = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute('aCard', this.offsets);
    const look = { alphaTest: 0.4, map: texture, alphaToCoverage: rich };
    const material = rich
      ? new THREE.MeshStandardMaterial({ ...look, roughness: 1, envMapIntensity: 0.5 })
      : new THREE.MeshLambertMaterial(look);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uCards = { value: this.count };
      shader.vertexShader =
        `attribute float aCard; uniform float uCards; varying vec2 vCard;\n${shader.vertexShader}`
          .replace(
            '#include <uv_vertex>',
            // Half of them are mirrored, so that a row of one kind does not look stamped.
            `#include <uv_vertex>
          float turned = step(0.5, fract(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71));
          vMapUv = vec2((aCard + mix(uv.x, 1.0 - uv.x, turned)) / uCards, uv.y);
          vCard = uv * 2.0 - 1.0;`,
          )
          .replace(
            '#include <beginnormal_vertex>',
            `vec3 cardRoot = instanceMatrix[3].xyz;
          vec2 toEye = normalize(cameraPosition.xz - cardRoot.xz);
          vec3 objectNormal = vec3(toEye.x, 0.0, toEye.y);`,
          )
          .replace(
            '#include <defaultnormal_vertex>',
            'vec3 transformedNormal = normalMatrix * objectNormal;',
          )
          .replace(
            '#include <project_vertex>',
            `vec3 cardSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), 1.0);
          vec4 mvPosition = viewMatrix * vec4(cardRoot
            + vec3(toEye.y, 0.0, -toEye.x) * position.x * cardSize.x
            + vec3(0.0, position.y * cardSize.y, 0.0), 1.0);
          gl_Position = projectionMatrix * mvPosition;`,
          );
      shader.fragmentShader = `varying vec2 vCard;\n${shader.fragmentShader}`
        // The picture holds linear colour, so it skips the usual decoding.
        .replace(
          '#include <map_fragment>',
          `vec4 card = texture2D(map, vMapUv, -0.5);
          // Bark keeps its own colour; only leaves are tinted.
          vec3 seen = card.rgb / max(card.a, 0.2);
          float leafy = smoothstep(1.0, 1.15, seen.g / max(seen.r, 0.001));
          diffuseColor.rgb = seen * mix(vec3(1.0), diffuseColor.rgb, leafy);
          diffuseColor.a = card.a;`,
        )
        .replace(
          '#include <alphatest_fragment>',
          `#ifdef ALPHA_TO_COVERAGE
          diffuseColor.a = clamp(diffuseColor.a * 1.2, 0.0, 1.0);
          if (diffuseColor.a < 0.12) discard;
          #else
          if (diffuseColor.a < alphaTest) discard;
          #endif`,
        )
        // Lit as the round crown it stands for.
        .replace(
          '#include <normal_fragment_begin>',
          `vec3 front = normalize(vNormal);
          vec3 above = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec3 normal = normalize(front * sqrt(max(0.05, 1.0 - dot(vCard, vCard) * 0.7))
            + normalize(cross(above, front)) * vCard.x + above * (vCard.y * 0.9 + 0.15));
          vec3 nonPerturbedNormal = normal;`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.0);\nmaterial.specularF90 = 0.0;',
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse *= 1.35;`,
        );
    };
    material.customProgramCacheKey = () => `tree-cards-${rich}`;
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  put(at: number, item: Placement, card: number, size: [number, number], scale: number): void {
    const array = this.mesh.instanceMatrix.array as Float32Array;
    array.fill(0, at * 16, at * 16 + 16);
    array[at * 16] = size[0] * scale;
    array[at * 16 + 5] = size[1] * scale;
    array[at * 16 + 10] = 1;
    array[at * 16 + 12] = item.x;
    array[at * 16 + 13] = item.matrix.elements[13];
    array[at * 16 + 14] = item.z;
    array[at * 16 + 15] = 1;
    this.offsets.array[at] = card;
    this.mesh.setColorAt(at, item.color);
  }

  finish(count: number): void {
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.offsets.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Pictures of the trees, shared by every campus scene that one renderer draws. */
export interface TreePhotos {
  texture: THREE.Texture;
  sizes: Map<string, [number, number]>;
  names: string[];
  dispose: () => void;
}

export function photographTrees(
  renderer: THREE.WebGLRenderer,
  library: PropMeshes,
  materials: WorldMaterials,
): TreePhotos {
  const names = Object.entries(MODELS)
    .filter(([kind]) => isTree(kind as PropKind))
    .flatMap(([kind, models]) =>
      isDeciduous(kind as PropKind) ? [...models, ...models.map((name) => `${name}-bare`)] : models,
    );
  return { ...photograph(renderer, library, materials, names), names };
}

/**
 * Draws every copy of a prop with one instanced mesh per detail level. Visibility is recomputed on
 * the CPU a few times a second: a few thousand sphere tests are far cheaper than drawing them all.
 */
export class PropField {
  readonly group = new THREE.Group();
  private readonly sets: {
    kind: PropKind;
    range: Range;
    tree: boolean;
    model: string;
    placements: Placement[];
    levels: THREE.InstancedMesh[][];
  }[] = [];
  private readonly cards: TreeCards | null = null;
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly lastPosition = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastQuaternion = new THREE.Quaternion();
  private season: Season | null = null;
  visible = 0;

  constructor(
    id: CampusId,
    library: PropMeshes,
    materials: WorldMaterials,
    private readonly photos: TreePhotos | null,
    private readonly options: { shadows: boolean; reach: number; far: number },
  ) {
    this.group.name = 'props';
    const groups = new Map<string, { kind: PropKind; props: Prop[] }>();
    const campus = getCampus(id);
    const bedded = campus.props
      .filter((prop) => prop.kind === 'planter')
      .map((prop): Prop => ({ ...prop, kind: 'bush', y: prop.y + 0.5, scale: 0.62 }));
    let trees = 0;
    for (const prop of [...campus.props, ...bedded, ...horizonTrees(id)]) {
      const models = MODELS[prop.kind] ?? [prop.kind];
      const model = models[Math.floor(prop.tint * 97) % models.length];
      const entry = groups.get(model) ?? { kind: prop.kind, props: [] };
      entry.props.push(prop);
      groups.set(model, entry);
      if (isTree(prop.kind)) trees += 1;
    }
    for (const [model, { kind, props }] of groups) {
      const reach = range(kind);
      const placements = props.map((prop) => this.place(id, prop, reach));
      // Few copies are ever close, so the detailed levels hold only what can be near at once.
      const levels = [0, 1, 2].flatMap((level) => {
        const sources = library.get(`${model}_LOD${level}`);
        if (!sources) return [];
        return [
          sources.map((source) => {
            const name = (source.material as THREE.Material).name;
            const leaf = name.startsWith('leaf-');
            const plant = leaf || name.startsWith('bark-');
            const material = leaf
              ? materials.leaf(name as LeafName)
              : plant
                ? materials.bark(name as 'bark-oak')
                : name === 'glow'
                  ? materials.glow
                  : name === 'tint'
                    ? materials.tint
                    : name === 'shade'
                      ? materials.shade
                      : name === 'glass'
                        ? materials.glass
                        : materials.main;
            const mesh = new THREE.InstancedMesh(source.geometry, material, placements.length);
            // Quantised positions are stored under a node scale, so it is folded into each matrix.
            mesh.userData.scale = source.getWorldScale(new THREE.Vector3()).x;
            mesh.userData.tinted = name === 'tint' || leaf;
            mesh.userData.leaf = leaf;
            if (mesh.userData.tinted)
              mesh.instanceColor = new THREE.InstancedBufferAttribute(
                new Float32Array(placements.length * 3),
                3,
              );
            mesh.count = 0;
            mesh.frustumCulled = false;
            mesh.castShadow =
              options.shadows &&
              name !== 'glow' &&
              name !== 'shade' &&
              (level === 0 || isTree(kind) || (level === 1 && kind === 'car'));
            mesh.receiveShadow = options.shadows;
            this.group.add(mesh);
            return mesh;
          }),
        ];
      });
      this.sets.push({ kind, range: reach, tree: isTree(kind), model, placements, levels });
    }
    if (photos) {
      this.cards = new TreeCards(photos.texture, photos.names.length, trees, materials.rich);
      this.group.add(this.cards.mesh);
    }
  }

  private place(id: CampusId, prop: Prop, reach: Range): Placement {
    const matrix = new THREE.Matrix4().makeRotationY(prop.rotation);
    if (prop.kind === 'car') {
      // Parked cars lean with the ground under their wheels.
      const { height } = getCampus(id);
      const up = new THREE.Vector3(
        height(prop.x - 1, prop.z) - height(prop.x + 1, prop.z),
        2,
        height(prop.x, prop.z - 1) - height(prop.x, prop.z + 1),
      ).normalize();
      matrix.premultiply(
        new THREE.Matrix4().makeRotationFromQuaternion(
          new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up),
        ),
      );
    }
    matrix.scale(new THREE.Vector3(prop.scale, prop.scale, prop.scale));
    matrix.setPosition(prop.x, prop.y - (isTree(prop.kind) ? 0.12 : 0), prop.z);
    const color = SUMMER[prop.kind]
      ? new THREE.Color()
      : PAINT[Math.floor(prop.tint * 1000) % PAINT.length];
    return {
      tint: (prop.tint * 7.3) % 1,
      matrix,
      x: prop.x,
      y: prop.y + reach.height * prop.scale,
      z: prop.z,
      radius: reach.radius * prop.scale,
      color,
    };
  }

  /** Repaints the leaves, or takes them down for the winter. */
  dress(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.lastPosition.x = Infinity;
    for (const { kind, placements } of this.sets) {
      const pair = FOLIAGE[season][kind];
      if (!pair) continue;
      for (const { color, tint } of placements)
        color.setRGB(
          lerp(pair[0][0], pair[1][0], tint),
          lerp(pair[0][1], pair[1][1], tint),
          lerp(pair[0][2], pair[1][2], tint),
        );
    }
  }

  /** `around` draws what lies in every direction, for a panorama. */
  update(camera: THREE.Camera, force = false, around = false): void {
    const moved =
      this.lastPosition.distanceToSquared(camera.position) > 0.6 ||
      this.lastQuaternion.angleTo(camera.quaternion) > 0.03;
    if (!moved && !force && !around) return;
    this.lastPosition.copy(camera.position);
    if (around) this.lastPosition.x = Infinity;
    this.lastQuaternion.copy(camera.quaternion);
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const { reach, far } = this.options;
    const { x: cx, y: cy, z: cz } = camera.position;
    if (!this.season) this.dress('summer');
    const winter = this.season === 'winter';
    const scaled = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    let cards = 0;
    this.visible = 0;
    for (const set of this.sets) {
      const counts = set.levels.map(() => 0);
      const near = set.range.near * reach;
      const close = (set.range.close ?? 0) * reach;
      const last = set.levels.length - 1;
      const middle = set.range.far * (set.tree ? reach : Math.min(1.2, reach));
      const size = this.photos?.sizes.get(set.model);
      const limit = set.tree ? far : middle;
      for (const item of set.placements) {
        const distance = Math.hypot(item.x - cx, item.y - cy, item.z - cz);
        if (distance > limit) continue;
        // Nearby objects behind the camera stay in: they may still cast a visible shadow.
        this.sphere.center.set(item.x, item.y, item.z);
        this.sphere.radius = item.radius + (this.options.shadows && distance < 45 ? 14 : 1.5);
        if (!around && !this.frustum.intersectsSphere(this.sphere)) continue;
        if (set.tree && distance > middle) {
          if (!this.cards || !size || !this.photos) continue;
          this.cards.put(
            cards,
            item,
            this.photos.names.indexOf(
              winter && isDeciduous(set.kind) ? `${set.model}-bare` : set.model,
            ),
            size,
            item.matrix.getMaxScaleOnAxis(),
          );
          cards += 1;
          continue;
        }
        const level = distance >= near ? last : last < 2 || distance < close ? 0 : 1;
        for (const mesh of set.levels[level]) {
          const s = mesh.userData.scale as number;
          mesh.setMatrixAt(counts[level], scaled.copy(item.matrix).scale(scale.set(s, s, s)));
          if (mesh.userData.tinted) mesh.setColorAt(counts[level], item.color);
        }
        counts[level] += 1;
      }
      this.visible += counts.reduce((sum, count) => sum + count, 0);
      set.levels.forEach((meshes, level) => {
        for (const mesh of meshes) {
          mesh.count = counts[level];
          mesh.visible =
            counts[level] > 0 && !(winter && mesh.userData.leaf && isDeciduous(set.kind));
          if (counts[level] === 0) continue;
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, counts[level] * 16);
          mesh.instanceMatrix.needsUpdate = true;
          if (!mesh.instanceColor) continue;
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, counts[level] * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      });
    }
    this.cards?.finish(cards);
    this.visible += cards;
  }

  dispose(): void {
    for (const set of this.sets) for (const mesh of set.levels.flat()) mesh.dispose();
    this.cards?.dispose();
  }
}

/** Woodland past the walkable edge, so the campus never ends in empty space. */
function horizonTrees(id: CampusId): Prop[] {
  const { bounds, terrain, height } = getCampus(id);
  const rng = createRng(hashString(`horizon:${id}`));
  const { minX, maxX, minZ, maxZ } = bounds;
  const edge = {
    minX: terrain.minX - 60,
    maxX: terrain.minX + terrain.columns * terrain.cell + 60,
    minZ: terrain.minZ - 60,
    maxZ: terrain.minZ + terrain.rows * terrain.cell + 60,
  };
  const trees: Prop[] = [];
  const step = 11;
  for (let gx = edge.minX; gx < edge.maxX; gx += step)
    for (let gz = edge.minZ; gz < edge.maxZ; gz += step) {
      const x = gx + rng() * step;
      const z = gz + rng() * step;
      const tint = rng();
      const scale = 0.8 + rng() * 0.6;
      const rotation = rng() * 6.28;
      const inside = x > minX - 6 && x < maxX + 6 && z > minZ - 6 && z < maxZ + 6;
      if (inside || onRoad(id, x, z, 6)) continue;
      trees.push({
        kind: tint < 0.55 ? 'tree-pine' : tint < 0.8 ? 'tree-oak' : 'tree-maple',
        x,
        y: height(x, z),
        z,
        rotation,
        scale,
        tint: rng(),
      });
    }
  return trees;
}
