import * as THREE from 'three';
import type { Settings } from '../../../shared/core/settings';
import { weatherAt, worldTime, type WeatherKind } from '../../../shared/env/clock';
import { activeEvents } from '../../../shared/env/events';
import { getNpcs } from '../../../shared/npc/npcs';
import { npcPose } from '../../../shared/npc/routine';
import { BUILDINGS, FOUNTAIN } from '../../../shared/world/campus';
import { INTERIORS, type InteriorId } from '../../../shared/world/interiors';
import type { ZoneId } from '../../../shared/world/types';
import { useGameStore } from '../../state/store';
import { clockShift, type GameClient } from '../client/GameClient';
import {
  createMaterials,
  noiseTexture,
  worldUniforms,
  type WorldMaterials,
} from '../render/materials';
import { buildBuilding, type BuildingParts } from '../world/buildings';
import { EventDecor } from '../world/events';
import { createGround, createMarkings, GrassField, paintGroundMask } from '../world/ground';
import { loadPropMeshes, PropField } from '../world/instances';
import { buildInterior, type InteriorScene } from '../world/interior';
import {
  buildLandmarks,
  createClockHands,
  createFountainSpray,
  createLampGlow,
  createSigns,
} from '../world/landmarks';
import { SkyRig } from '../world/sky';
import { CameraRig, flyover } from './CameraRig';
import { Labels } from './Labels';
import { BallView, Beacon, BlobShadows, PickupField, RouteRibbon } from './Markers';
import { People } from './People';

export type StageOptions = Pick<Settings, 'graphicsQuality' | 'shadows' | 'textures'>;

/** Lets test builds hold the weather still. Never set in production builds. */
export const weatherOverride: { value: WeatherKind | undefined } = { value: undefined };

const nextFrame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Owns everything on screen. The campus is built once and kept; interiors are built when entered and
 * released when left, so only one of them is ever in memory.
 */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.12, 900);
  readonly rig = new CameraRig();
  private readonly materials: WorldMaterials;
  private readonly noise = noiseTexture();
  private readonly sky: SkyRig;
  private readonly campus = new THREE.Group();
  private readonly disposers: (() => void)[] = [];
  private readonly people: People;
  private readonly blobs: BlobShadows | null;
  private readonly labels: Labels | null;
  private readonly pickups: PickupField;
  private readonly beacon: Beacon;
  private readonly ribbon = new RouteRibbon();
  private readonly ball: BallView;
  private readonly decor: EventDecor;
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly focus = new THREE.Vector3();
  private props: PropField | null = null;
  private grass: GrassField | null = null;
  private clockHands: { set: (hour: number) => void } | null = null;
  private interior: { id: InteriorId; scene: InteriorScene } | null = null;
  private seconds = 0;
  private slowTimer = 0;
  private warm = 0;
  private lastZone: ZoneId | null = null;
  private lastClient: GameClient | null = null;
  private settle = 0;
  private disposed = false;
  loaded = false;

  constructor(
    private readonly options: StageOptions,
    labelLayer: HTMLElement | null,
  ) {
    this.materials = createMaterials(options.textures);
    this.sky = new SkyRig(this.noise, options.shadows);
    this.scene.fog = this.sky.fog;
    this.blobs = options.shadows === 'off' ? new BlobShadows() : null;
    this.people = new People(
      this.materials.main,
      options.shadows,
      this.blobs,
      options.graphicsQuality === 'low' ? 9 : 16,
    );
    this.labels = labelLayer ? new Labels(labelLayer) : null;
    this.pickups = new PickupField(this.materials.glow);
    this.beacon = new Beacon(this.materials.glow);
    this.ball = new BallView(this.materials.main);
    this.decor = new EventDecor(this.materials);
    this.scene.add(
      this.sky.group,
      this.campus,
      this.people.group,
      this.pickups.group,
      this.beacon.group,
      this.ribbon.mesh,
      this.ball.mesh,
    );
    if (this.blobs) this.scene.add(this.blobs.mesh);
    this.campus.add(this.decor.group);
  }

  private addParts(parts: BuildingParts, x = 0, z = 0): void {
    for (const channel of ['main', 'brick', 'glass', 'lit', 'glow'] as const) {
      if (parts[channel].empty) continue;
      const geometry = parts[channel].build();
      const mesh = new THREE.Mesh(geometry, this.materials[channel]);
      mesh.position.set(x, 0, z);
      mesh.castShadow = channel === 'main' || channel === 'brick';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.campus.add(mesh);
      this.disposers.push(() => geometry.dispose());
    }
  }

  /** Builds the campus in slices so the progress bar moves and the page stays responsive. */
  async load(onProgress: (fraction: number, label: string) => void): Promise<void> {
    const { graphicsQuality: quality } = this.options;
    onProgress(0.04, 'Mowing the lawns');
    await nextFrame();
    const mask = paintGroundMask();
    const ground = createGround(mask.texture, this.noise, quality !== 'low');
    const markings = createMarkings();
    this.campus.add(ground, markings);
    this.disposers.push(() => {
      mask.texture.dispose();
      for (const mesh of [ground, markings]) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    if (quality !== 'low') {
      this.grass = new GrassField(mask, quality);
      this.campus.add(this.grass.mesh);
    }
    for (let i = 0; i < BUILDINGS.length; i += 1) {
      if (this.disposed) return;
      const building = BUILDINGS[i];
      onProgress(0.1 + (i / BUILDINGS.length) * 0.4, `Opening ${building.name}`);
      await nextFrame();
      this.addParts(buildBuilding(building), building.x, building.z);
    }
    onProgress(0.52, 'Polishing the bronze owl');
    await nextFrame();
    this.addParts(buildLandmarks());
    const hands = createClockHands(this.materials.main);
    this.clockHands = hands;
    const signs = createSigns();
    const spray = createFountainSpray(worldUniforms.uTime);
    spray.position.set(FOUNTAIN.x, 0, FOUNTAIN.z);
    const lamps = createLampGlow(worldUniforms.uNight);
    const lower = new THREE.CircleGeometry(3.95, 40).rotateX(-Math.PI / 2);
    const upper = new THREE.CircleGeometry(1.65, 28).rotateX(-Math.PI / 2);
    const pools = [
      new THREE.Mesh(lower, this.materials.water),
      new THREE.Mesh(upper, this.materials.water),
    ];
    pools[0].position.set(FOUNTAIN.x, 0.64, FOUNTAIN.z);
    pools[1].position.set(FOUNTAIN.x, 2.12, FOUNTAIN.z);
    this.campus.add(hands.group, signs.group, spray, lamps, ...pools);
    this.disposers.push(hands.dispose, signs.dispose, () => {
      lower.dispose();
      upper.dispose();
      spray.geometry.dispose();
      (spray.material as THREE.Material).dispose();
      lamps.traverse((child) => {
        if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Points)) return;
        (child.geometry as THREE.BufferGeometry).dispose();
        (child.material as THREE.Material).dispose();
      });
    });
    onProgress(0.58, 'Planting trees');
    const library = await loadPropMeshes((fraction) =>
      onProgress(0.58 + fraction * 0.2, 'Planting trees'),
    );
    if (this.disposed) return;
    const reach = quality === 'high' ? 1.4 : quality === 'medium' ? 1 : 0.6;
    this.props = new PropField(library, this.materials, this.options.shadows !== 'off', reach);
    this.campus.add(this.props.group);
    this.disposers.push(() => {
      for (const mesh of [...library.values()].flat()) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    // Everyone's first walk of the day is planned here instead of during play.
    const npcs = getNpcs();
    const now = Date.now() + clockShift.value;
    for (let i = 0; i < npcs.length; i += 1) {
      if (this.disposed) return;
      npcPose(npcs[i], now);
      if (i % 8 !== 0) continue;
      onProgress(0.8 + (i / npcs.length) * 0.16, 'Waking up the students');
      await nextFrame();
    }
    onProgress(0.97, 'Straightening your collar');
    this.loaded = true;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private enterZone(zone: ZoneId): void {
    this.lastZone = zone;
    this.interior?.scene.group.removeFromParent();
    this.interior?.scene.dispose();
    this.interior = null;
    this.people.clearZone();
    this.rig.cut();
    const indoors = zone !== 'campus';
    this.campus.visible = !indoors;
    this.scene.background = indoors ? new THREE.Color('#1d2233') : null;
    if (indoors) {
      const scene = buildInterior(zone, this.materials, this.options.textures === 'high');
      this.interior = { id: zone, scene };
      this.scene.add(scene.group);
    }
    this.settle = 2;
  }

  /** Menu background: the campus on its own, no player. */
  updateMenu(dt: number, still: boolean): void {
    this.seconds += still ? 0 : dt;
    worldUniforms.uTime.value += still ? 0 : dt;
    if (this.lastZone !== 'campus' || this.lastClient) {
      this.lastClient = null;
      this.enterZone('campus');
      this.people.dispose();
      this.labels?.clear();
      for (const extra of [this.beacon.group, this.ribbon.mesh, this.ball.mesh])
        extra.visible = false;
      this.pickups.sync([], 0, () => 0);
    }
    flyover(this.camera, this.seconds);
    this.focus.set(0, 0, 10);
    // The menu always shows a friendly hour, whatever time it is on campus.
    this.sky.update(17.6, weatherAt(0, 'clear'), this.focus, this.camera.position, false);
    this.clockHands?.set(17.6);
    this.props?.update(this.camera);
    this.grass?.update(this.camera.position.x * 0.5, this.camera.position.z * 0.5);
  }

  update(client: GameClient, dt: number, viewport: { width: number; height: number }): void {
    const store = useGameStore.getState();
    const { settings } = store;
    if (client.zone !== this.lastZone || client !== this.lastClient) this.enterZone(client.zone);
    this.lastClient = client;
    this.seconds += dt;
    worldUniforms.uTime.value += dt;
    const now = client.now();
    const { hour } = worldTime(now);
    const indoor = this.interior !== null;
    this.rig.update(
      this.camera,
      client.position,
      { ...client.camera, distance: settings.cameraDistance },
      client.collision,
      {
        dt,
        seated: store.seated,
        sprinting: client.predictor.state.movement === 'running' && client.speed > 4,
        reducedMotion: settings.reducedMotion,
        ceiling: this.interior ? INTERIORS[this.interior.id].height : null,
      },
    );
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse,
      ),
    );
    this.focus.set(client.position[0], client.position[1], client.position[2]);
    this.sky.update(
      hour,
      weatherAt(now, weatherOverride.value),
      this.focus,
      this.camera.position,
      indoor,
    );
    this.people.update(client, dt, this.camera.position, this.rig.closeness, this.frustum);
    this.labels?.update(this.people.labels, this.camera, viewport.width, viewport.height);

    const heightAt = (x: number, z: number): number =>
      client.collision.groundHeight(x, z, client.position[1]);
    this.pickups.sync(client.visiblePickups(), this.seconds, heightAt);
    const target = client.target();
    const here = target?.zone === client.zone ? target : null;
    const goal = client.route?.goal;
    this.beacon.update(
      here
        ? { x: here.x, y: heightAt(here.x, here.z), z: here.z }
        : goal
          ? { x: goal[0], y: 0, z: goal[1] }
          : null,
      this.seconds,
    );
    this.ribbon.update(client.route?.points ?? null, heightAt);
    this.ball.update(
      client.zone === 'campus' && client.clock.now() - client.ball.latest < 1500
        ? client.ball.sample(client.remoteTime)
        : null,
    );

    if (this.interior)
      for (const [id, hinge] of this.interior.scene.doors) {
        const goalAngle = (hinge.userData.closed as number) + (client.openDoors.has(id) ? 1.65 : 0);
        hinge.rotation.y += (goalAngle - hinge.rotation.y) * Math.min(1, dt * 9);
      }
    else {
      this.props?.update(this.camera);
      this.grass?.update(client.position[0], client.position[2]);
    }
    this.slowTimer -= dt;
    if (this.slowTimer <= 0) {
      this.slowTimer = 0.5;
      this.clockHands?.set(hour);
      this.decor.update(activeEvents(now).map((event) => event.id));
      // Plan one person's next walk at a time, well before they set off.
      const npcs = getNpcs();
      this.warm = (this.warm + 1) % npcs.length;
      npcPose(npcs[this.warm], now + 60_000);
    }
    // Two frames after a zone is built, its shaders are compiled and it is safe to walk.
    if (this.settle > 0) {
      this.settle -= 1;
      if (this.settle === 0) {
        client.sceneReady = true;
        if (store.transitioning) store.set({ transitioning: false });
      }
    }
  }

  get stats(): { npcs: number; props: number } {
    return { npcs: this.people.visibleNpcs, props: this.props?.visible ?? 0 };
  }

  clearLabels(): void {
    this.labels?.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.labels?.clear();
    this.people.dispose();
    this.pickups.dispose();
    this.beacon.dispose();
    this.ribbon.dispose();
    this.ball.dispose();
    this.decor.dispose();
    this.blobs?.dispose();
    this.interior?.scene.dispose();
    this.props?.dispose();
    this.grass?.dispose();
    this.disposers.forEach((dispose) => dispose());
    this.sky.dispose();
    this.noise.dispose();
    this.materials.dispose();
    this.scene.clear();
  }
}
