import * as THREE from 'three';
import type { Season } from '../../../shared/env/clock';
import type { GraphicsQuality, Settings } from '../../../shared/core/settings';
import { getCampus } from '../../../shared/world/campus';
import type { Building, CampusId } from '../../../shared/world/types';
import { batch } from '../render/batch';
import { worldUniforms, type WorldMaterials } from '../render/materials';
import { buildExterior, type BuildingChannel } from './buildings';
import { EventDecor } from './events';
import { createKerbs } from './kerbs';
import { createMarkings, createPonds, createTerrain, GrassField, paintGroundMask } from './ground';
import { PropField, type PropMeshes, type TreePhotos } from './instances';
import { buildLandmarks, createFountainSpray, createLampGlow, createSigns } from './landmarks';

export interface SceneAssets {
  materials: WorldMaterials;
  noise: THREE.Texture;
  library: PropMeshes;
  photos: TreePhotos | null;
}

/** Beyond these distances a building is drawn without its window frames, or not at all. */
const REACH: Record<
  GraphicsQuality,
  { detail: number; far: number; trees: number; props: number }
> = {
  low: { detail: 45, far: 420, trees: 420, props: 0.6 },
  medium: { detail: 90, far: 700, trees: 700, props: 0.9 },
  high: { detail: 150, far: 1100, trees: 1100, props: 1.3 },
  ultra: { detail: 260, far: 1500, trees: 1500, props: 2.2 },
};

interface Block {
  building: Building;
  sphere: THREE.Sphere;
  near: THREE.Group | null;
  /** Its places in the merged picture of all distant buildings. */
  far: { mesh: THREE.BatchedMesh; at: number }[];
}

export const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Everything that stands outdoors on one campus. */
export class CampusScene {
  readonly group = new THREE.Group();
  readonly decor: EventDecor;
  private readonly blocks: Block[] = [];
  private readonly distant: THREE.BatchedMesh[] = [];
  private readonly disposers: (() => void)[] = [];
  private props: PropField | null = null;
  private grass: GrassField | null = null;
  private pending: Block | null = null;
  private disposed = false;

  constructor(
    readonly id: CampusId,
    private readonly assets: SceneAssets,
    private readonly options: Pick<Settings, 'graphicsQuality' | 'shadows'>,
  ) {
    this.group.name = id;
    this.decor = new EventDecor(assets.materials, id);
    this.group.add(this.decor.group);
  }

  /** Builds in slices so that the progress bar moves and the page stays responsive. */
  async build(onProgress: (fraction: number, label: string) => void): Promise<boolean> {
    const { graphicsQuality: quality } = this.options;
    const { materials, noise, library, photos } = this.assets;
    const campus = getCampus(this.id);
    onProgress(0, `Surveying the ${campus.name}`);
    await pause();
    const mask = paintGroundMask(this.id, quality);
    const terrain = createTerrain(this.id, mask, noise, materials);
    const markings = createMarkings(this.id, materials.rich);
    const kerbs = createKerbs(this.id, materials.main);
    const ponds = createPonds(this.id, materials.water);
    this.group.add(terrain.group, markings, kerbs, ...ponds);
    this.disposers.push(mask.dispose, terrain.dispose, () => {
      markings.geometry.dispose();
      kerbs.dispose();
      (markings.material as THREE.Material).dispose();
      ponds.forEach((pond) => pond.geometry.dispose());
    });
    if (quality !== 'low') {
      this.grass = new GrassField(this.id, mask, noise, quality);
      this.group.add(this.grass.mesh);
    }
    const shapes = new Map<BuildingChannel, { block: Block; geometry: THREE.BufferGeometry }[]>();
    let started = performance.now();
    for (let i = 0; i < campus.buildings.length; i += 1) {
      if (this.disposed) return false;
      const building = campus.buildings[i];
      if (performance.now() - started > 40) {
        onProgress(
          0.15 + (i / campus.buildings.length) * 0.55,
          `Opening ${building.name ?? 'the neighbourhood'}`,
        );
        await pause();
        started = performance.now();
      }
      const { bounds, base, height } = building;
      const block: Block = {
        building,
        far: [],
        near: null,
        sphere: new THREE.Sphere(
          new THREE.Vector3(
            (bounds.minX + bounds.maxX) / 2,
            base + height / 2,
            (bounds.minZ + bounds.maxZ) / 2,
          ),
          Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ, height) / 2 + 3,
        ),
      };
      this.blocks.push(block);
      for (const [channel, part] of buildExterior(building, campus.height, false).parts) {
        if (part.empty) continue;
        const list = shapes.get(channel) ?? [];
        list.push({ block, geometry: part.build() });
        shapes.set(channel, list);
      }
    }
    for (const [channel, list] of shapes) {
      const mesh = batch(
        list.map(({ geometry }) => geometry),
        this.material(channel),
      );
      mesh.name = 'distant buildings';
      mesh.castShadow = casts(channel);
      mesh.receiveShadow = true;
      this.distant.push(mesh);
      this.group.add(mesh);
      list.forEach(({ block }, at) => block.far.push({ mesh, at }));
    }
    onProgress(0.72, 'Planting trees');
    await pause();
    if (this.disposed) return false;
    this.props = new PropField(this.id, library, materials, photos, {
      shadows: this.options.shadows !== 'off',
      reach: REACH[quality].props,
      far: REACH[quality].trees,
    });
    this.group.add(this.props.group);
    onProgress(0.9, 'Hanging the signs');
    await pause();
    if (this.disposed) return false;
    const landmarks = buildLandmarks(this.id, materials);
    const signs = createSigns(this.id);
    const lamps = createLampGlow(this.id, worldUniforms.uNight);
    this.group.add(landmarks.group, signs.mesh, lamps);
    this.disposers.push(landmarks.dispose, signs.dispose, () =>
      lamps.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        (child.geometry as THREE.BufferGeometry).dispose();
        (child.material as THREE.Material).dispose();
      }),
    );
    for (const mark of campus.landmarks) {
      if (mark.kind !== 'fountain') continue;
      const spray = createFountainSpray(worldUniforms.uTime, mark.radius);
      spray.position.set(mark.x, campus.height(mark.x, mark.z), mark.z);
      this.group.add(spray);
      this.disposers.push(() => {
        spray.geometry.dispose();
        (spray.material as THREE.Material).dispose();
      });
    }
    onProgress(1, 'Ready');
    return true;
  }

  private material(channel: BuildingChannel): THREE.Material {
    const { materials } = this.assets;
    return channel === 'main' || channel === 'glass' || channel === 'pane' || channel === 'glow'
      ? materials[channel]
      : materials.surface(channel);
  }

  private raise(building: Building): THREE.Group {
    const { height } = getCampus(this.id);
    const group = new THREE.Group();
    group.name = 'building';
    for (const [channel, part] of buildExterior(building, height, true).parts) {
      if (part.empty) continue;
      const mesh = new THREE.Mesh(part.build(), this.material(channel));
      mesh.castShadow = casts(channel);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }

  dress(season: Season): void {
    this.props?.dress(season);
  }

  /** Swaps detail in and out around the viewer. At most one building is refined in a frame. */
  update(camera: THREE.Camera, x: number, z: number): void {
    this.props?.update(camera);
    this.grass?.update(x, z);
    const { detail, far } = REACH[this.options.graphicsQuality];
    let closest = Infinity;
    this.pending = null;
    for (const block of this.blocks) {
      const distance = Math.max(
        0,
        camera.position.distanceTo(block.sphere.center) - block.sphere.radius,
      );
      const near = distance < detail;
      if (near && !block.near && distance < closest) {
        closest = distance;
        this.pending = block;
      }
      if (block.near && distance > detail * 1.6) {
        release(block.near);
        block.near = null;
      }
      const refined = near && block.near !== null;
      if (block.near) block.near.visible = refined;
      showFar(block, !refined && distance < far);
    }
    if (this.pending) this.refine(this.pending);
  }

  private refine(block: Block): void {
    block.near = this.raise(block.building);
    this.group.add(block.near);
    block.near.visible = true;
    showFar(block, false);
  }

  /** Brings everything around a point to full detail at once, behind a loading screen. */
  settle(camera: THREE.Camera, x: number, z: number): void {
    for (let i = 0; i < 40; i += 1) {
      this.update(camera, x, z);
      if (!this.pending) return;
    }
  }

  /** Takes one building away, so that its own windows can look out. */
  hide(building: Building): void {
    for (const block of this.blocks)
      if (block.building === building) {
        showFar(block, false);
        if (block.near) block.near.visible = false;
      }
  }

  /** Puts back everything around the viewer for a picture taken in all directions. */
  surround(camera: THREE.Camera): void {
    this.settle(camera, camera.position.x, camera.position.z);
    this.props?.update(camera, true, true);
  }

  get visibleProps(): number {
    return this.props?.visible ?? 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    for (const block of this.blocks) if (block.near) release(block.near);
    for (const mesh of this.distant) mesh.dispose();
    this.blocks.length = 0;
    this.disposers.forEach((dispose) => dispose());
    this.props?.dispose();
    this.grass?.dispose();
    this.decor.dispose();
    this.group.clear();
  }
}

/** Glass counts too: the rooms behind it are only painted, and sun must not shine through them. */
const casts = (channel: BuildingChannel): boolean => channel !== 'glow';

function showFar(block: Block, visible: boolean): void {
  for (const { mesh, at } of block.far) mesh.setVisibleAt(at, visible);
}

function release(group: THREE.Group): void {
  for (const mesh of group.children) (mesh as THREE.Mesh).geometry.dispose();
  group.removeFromParent();
}
