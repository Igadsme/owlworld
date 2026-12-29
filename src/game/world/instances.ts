import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CLOTH_COLORS } from '../../../shared/core/appearance';
import { CAMPUS_BOUNDS, PROPS } from '../../../shared/world/campus';
import type { Prop, PropKind } from '../../../shared/world/types';
import type { WorldMaterials } from '../render/materials';

export type PropMeshes = Map<string, THREE.Mesh[]>;

/** Loads the compressed prop library. Keys look like `bench_LOD0`. */
export async function loadPropMeshes(onProgress?: (fraction: number) => void): Promise<PropMeshes> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync('/assets/props.glb', (event) => {
    if (event.total > 0) onProgress?.(event.loaded / event.total);
  });
  const result: PropMeshes = new Map();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.children.forEach((node) => {
    const meshes: THREE.Mesh[] = [];
    node.traverse((child) => {
      if (child instanceof THREE.Mesh) meshes.push(child);
    });
    result.set(node.name, meshes);
  });
  if (result.size === 0) throw new Error('The prop library is empty.');
  return result;
}

const FOLIAGE: Partial<Record<PropKind, [string, string]>> = {
  'tree-oak': ['#4f7f35', '#7fa147'],
  'tree-maple': ['#b5622e', '#dba23f'],
  'tree-pine': ['#2f5f43', '#4c7d55'],
  bush: ['#4c7a38', '#7d9a45'],
  planter: ['#55853f', '#7ba14c'],
};
const PAINT = [0, 1, 2, 3, 7, 8, 9, 5, 13].map((index) => CLOTH_COLORS[index]);

interface Placement {
  matrix: THREE.Matrix4;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: THREE.Color;
}

/** How far each prop is drawn at full detail, and at all. */
const range = (kind: PropKind): { near: number; far: number; radius: number } => {
  if (kind.startsWith('tree-')) return { near: 42, far: 400, radius: 6 };
  if (kind === 'lamp' || kind === 'banner') return { near: 30, far: 190, radius: 4 };
  if (kind === 'car' || kind === 'goal' || kind === 'bus-shelter' || kind === 'bleacher')
    return { near: 40, far: 240, radius: 7 };
  return { near: 26, far: 120, radius: 2.5 };
};

/**
 * Draws every copy of a prop with one instanced mesh per detail level. Visibility is recomputed on
 * the CPU a few times a second: a few hundred sphere tests are far cheaper than drawing them all.
 */
export class PropField {
  readonly group = new THREE.Group();
  private readonly sets: {
    placements: Placement[];
    near: number;
    far: number;
    levels: THREE.InstancedMesh[][];
  }[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly lastPosition = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastQuaternion = new THREE.Quaternion();
  visible = 0;

  constructor(library: PropMeshes, materials: WorldMaterials, shadows: boolean, distance: number) {
    const byKind = new Map<PropKind, Prop[]>();
    for (const prop of [...PROPS, ...horizonTrees()])
      byKind.set(prop.kind, [...(byKind.get(prop.kind) ?? []), prop]);
    for (const [kind, props] of byKind) {
      const { near, far, radius } = range(kind);
      const placements = props.map((prop) => this.place(kind, prop, radius));
      const levels = [0, 1].map((level) =>
        (library.get(`${kind}_LOD${level}`) ?? []).map((source) => {
          const name = (source.material as THREE.Material).name;
          const isFoliage = kind in FOLIAGE;
          const material =
            name === 'glow'
              ? materials.glow
              : name === 'tint'
                ? isFoliage
                  ? materials.foliage
                  : materials.tint
                : materials.main;
          const geometry = source.geometry.clone();
          const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
          // Quantised positions are stored under a node scale, so it is folded into each matrix.
          mesh.userData.scale = source.getWorldScale(new THREE.Vector3()).x;
          mesh.userData.tinted = name === 'tint';
          if (name === 'tint')
            mesh.instanceColor = new THREE.InstancedBufferAttribute(
              new Float32Array(placements.length * 3),
              3,
            );
          mesh.count = 0;
          mesh.frustumCulled = false;
          mesh.castShadow = shadows && level === 0 && name !== 'glow';
          mesh.receiveShadow = shadows && !isFoliage;
          this.group.add(mesh);
          return mesh;
        }),
      );
      this.sets.push({
        placements,
        near: near * distance,
        far: far * Math.min(1, distance + 0.25),
        levels,
      });
    }
  }

  private place(kind: PropKind, prop: Prop, radius: number): Placement {
    const matrix = new THREE.Matrix4()
      .makeRotationY(prop.rotation)
      .scale(new THREE.Vector3(prop.scale, prop.scale, prop.scale))
      .setPosition(prop.x, 0, prop.z);
    const pair = FOLIAGE[kind];
    const color = pair
      ? new THREE.Color(pair[0]).lerp(new THREE.Color(pair[1]), prop.tint)
      : new THREE.Color(PAINT[Math.floor(prop.tint * PAINT.length) % PAINT.length]);
    return { matrix, x: prop.x, y: radius * 0.5, z: prop.z, radius: radius * prop.scale, color };
  }

  update(camera: THREE.Camera, force = false): void {
    const moved =
      this.lastPosition.distanceToSquared(camera.position) > 0.6 ||
      this.lastQuaternion.angleTo(camera.quaternion) > 0.03;
    if (!moved && !force) return;
    this.lastPosition.copy(camera.position);
    this.lastQuaternion.copy(camera.quaternion);
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const { x: cx, y: cy, z: cz } = camera.position;
    const scaled = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    this.visible = 0;
    for (const set of this.sets) {
      const counts = [0, 0];
      for (const item of set.placements) {
        const distance = Math.hypot(item.x - cx, item.y - cy, item.z - cz);
        if (distance > set.far) continue;
        // Nearby objects behind the camera stay in: they may still cast a visible shadow.
        this.sphere.center.set(item.x, item.y, item.z);
        this.sphere.radius = item.radius + (distance < 30 ? 10 : 2);
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const level = distance < set.near ? 0 : 1;
        for (const mesh of set.levels[level]) {
          const s = mesh.userData.scale as number;
          mesh.setMatrixAt(counts[level], scaled.copy(item.matrix).scale(scale.set(s, s, s)));
          if (mesh.userData.tinted) mesh.setColorAt(counts[level], item.color);
        }
        counts[level] += 1;
      }
      this.visible += counts[0] + counts[1];
      set.levels.forEach((meshes, level) => {
        for (const mesh of meshes) {
          mesh.count = counts[level];
          mesh.visible = counts[level] > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      });
    }
  }

  dispose(): void {
    for (const set of this.sets)
      for (const mesh of set.levels.flat()) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
  }
}

/** A tree line just past the walkable edge, so the campus never ends in empty space. */
function horizonTrees(): Prop[] {
  const trees: Prop[] = [];
  const { minX, maxX, minZ, maxZ } = CAMPUS_BOUNDS;
  let seed = 1;
  const random = (): number => {
    const n = Math.sin((seed += 1) * 91.17) * 47453.2;
    return n - Math.floor(n);
  };
  const plant = (x: number, z: number): void => {
    const roll = random();
    trees.push({
      kind: roll < 0.5 ? 'tree-pine' : roll < 0.85 ? 'tree-oak' : 'tree-maple',
      x: x + (random() - 0.5) * 5,
      z: z + (random() - 0.5) * 5,
      rotation: random() * 6.28,
      scale: 1.15 + random() * 0.8,
      tint: random(),
    });
  };
  for (const [ring, step] of [
    [8, 7],
    [20, 9],
  ]) {
    for (let x = minX - ring; x <= maxX + ring; x += step) {
      plant(x, minZ - ring);
      plant(x, maxZ + ring);
    }
    for (let z = minZ - ring + step; z < maxZ + ring; z += step) {
      plant(minX - ring, z);
      plant(maxX + ring, z);
    }
  }
  return trees;
}
