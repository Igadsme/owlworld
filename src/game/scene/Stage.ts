import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Settings } from '../../../shared/core/settings';
import { isCar, type VehicleKind } from '../../../shared/traffic/kinds';
import {
  flash,
  goldenHour,
  seasonAt,
  strikeAt,
  sunHour,
  weatherAt,
  worldTime,
  type Season,
  type WeatherKind,
  daylight,
} from '../../../shared/env/clock';
import { activeEvents } from '../../../shared/env/events';
import type { Vec3 } from '../../../shared/core/movement';
import { getNpc, getNpcs, type Npc } from '../../../shared/npc/npcs';
import { npcPose } from '../../../shared/npc/routine';
import { buildingOf, campusOf, getCampus, isOutdoors } from '../../../shared/world/campus';
import type { CampusId, ZoneId } from '../../../shared/world/types';
import type { AudioScene } from '../audio/AudioEngine';
import { openPeople } from '../character/material';
import { type PhotoMark, useGameStore } from '../../state/store';
import { clockShift, type GameClient } from '../client/GameClient';
import {
  createMaterials,
  noiseTexture,
  worldUniforms,
  type WorldMaterials,
} from '../render/materials';
import type { Finish } from '../render/pipeline';
import { CampusScene, pause, type SceneAssets } from '../world/campusScene';
import {
  disposeMeshes,
  loadFurniture,
  loadPropMeshes,
  parkCars,
  photographTrees,
  type PropMeshes,
} from '../world/instances';
import { roomUniforms } from '../render/indoors';
import { LeafFall } from '../world/leaffall';
import { ceilingAt, InteriorScene } from '../world/interior';
import { fromInterior, OutsideView } from '../world/outside';
import { SkyRig } from '../world/sky';
import { CameraRig, flyover } from './CameraRig';
import { PhotoRig } from './PhotoRig';
import { Labels } from './Labels';
import { BallView, LooseBallField, Beacon, BlobShadows, PickupField, RouteRibbon } from './Markers';
import { People } from './People';
import { loadCars } from '../world/cars';
import { Vehicles } from './Vehicles';

export type StageOptions = Pick<Settings, 'graphicsQuality' | 'shadows' | 'textures'>;
type Progress = (fraction: number, label: string) => void;

/** Lets test builds hold the weather still. Never set in production builds. */
/** Where test pictures are taken from, such as the air above a campus. */
export const eyeOverride: { value: { from: Vec3; to: Vec3 } | undefined } = { value: undefined };
export const weatherOverride: { value: WeatherKind | undefined } = { value: undefined };
export const seasonOverride: { value: Season | undefined } = { value: undefined };
const currentSeason = (now: number): Season => seasonOverride.value ?? seasonAt(now);
/** Straw-coloured lawns, and leaves lying on them. */
const LAWN: Record<Season, [dry: number, litter: number]> = {
  spring: [0.08, 0],
  summer: [0, 0],
  autumn: [0.3, 1],
  winter: [0.85, 0.12],
};

const DRAW_DISTANCE = { low: 460, medium: 720, high: 1150, ultra: 1550 } as const;
/** How much further back, and higher, the camera sits behind each vehicle. */
const RIDE_CAMERA: Record<VehicleKind, number> = {
  shuttle: 7,
  sedan: 2.6,
  suv: 2.9,
  pickup: 3.2,
  cart: 1.8,
  bike: 0.4,
  scooter: 0.2,
};
const RIDE_LIFT: Record<VehicleKind, number> = {
  shuttle: 1.3,
  sedan: 0.45,
  suv: 0.45,
  pickup: 0.5,
  cart: 0.3,
  bike: 0,
  scooter: 0.35,
};
const PANORAMA = { low: 0, medium: 256, high: 512, ultra: 1024 } as const;
/** The view through the windows is taken again after this many hours on campus. */
const VIEW_AGE = 0.35;
const DAYLIGHT = new THREE.Color('#f3f1ea');

/**
 * Owns everything on screen. One campus is in memory at a time, and stays there while the player
 * is inside one of its buildings, so stepping back out is immediate and the windows have a view.
 */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.12, 2000);
  readonly rig = new CameraRig();
  private readonly photo = new PhotoRig();
  /** Whoever the player talks to, or last talked to. */
  private readonly face = new THREE.Vector3();
  private readonly materials: WorldMaterials;
  private readonly noise = noiseTexture();
  private readonly sky: SkyRig;
  private readonly leaves = new LeafFall();
  readonly people: People;
  private readonly vehicles: Vehicles;
  private readonly blobs: BlobShadows | null;
  private readonly labels: Labels | null;
  private readonly pickups: PickupField;
  private readonly beacon: Beacon;
  private readonly ribbon = new RouteRibbon();
  private readonly ball: BallView;
  private readonly loose: LooseBallField;
  private readonly outside: OutsideView;
  private readonly rooms: THREE.WebGLRenderTarget | null = null;
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly ahead = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  /** The player's face, which photo mode keeps sharp. */
  private readonly subject = new THREE.Vector3();
  private assets: SceneAssets | null = null;
  private furniture: PropMeshes = new Map();
  /** Scanned things that only stand indoors. They come after the campus, or at the first door. */
  private objects: Promise<void> | null = null;
  private stocked = false;
  private campus: CampusScene | null = null;
  private interior: InteriorScene | null = null;
  /** Zone being built. Nothing is drawn until it is done. */
  private building: ZoneId | null = null;
  private zone: ZoneId | null = null;
  private lastClient: GameClient | null = null;
  private viewed: { hour: number; floor: number } | null = null;
  private seconds = 0;
  private dt = 0;
  /** Counts the times the view jumped to another place. */
  private cut = 0;
  private readonly lastEye = new THREE.Vector3();
  private slowTimer = 0;
  private warm = 0;
  private settle = 0;
  private disposed = false;
  loaded = false;

  constructor(
    private readonly options: StageOptions,
    labelLayer: HTMLElement | null,
    private readonly renderer: THREE.WebGLRenderer | null = null,
  ) {
    const { graphicsQuality: quality, shadows, textures } = options;
    const rich = quality !== 'low';
    this.materials = createMaterials({
      rich,
      detail: textures === 'high',
      ...(renderer ? { anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) } : {}),
    });
    this.sky = new SkyRig(this.noise, this.materials.textures.clouds(), shadows, {
      rich,
      ultra: quality === 'ultra',
    });
    this.sky.reach = DRAW_DISTANCE[quality];
    this.blobs = shadows === 'off' ? new BlobShadows() : null;
    this.people = new People(shadows, this.blobs, quality === 'low' ? 7 : 16);
    this.vehicles = new Vehicles(this.materials, shadows !== 'off');
    this.people.crankAt = (client, x, z) =>
      client.position[0] === x && client.ride
        ? this.vehicles.crankOf(client.ride.vehicle)
        : this.vehicles.crankNear(client, x, z);
    this.labels = labelLayer ? new Labels(labelLayer) : null;
    this.pickups = new PickupField(this.materials.glow);
    this.beacon = new Beacon(this.materials.glow);
    this.ball = new BallView(this.materials.main);
    this.loose = new LooseBallField(this.materials.main);
    this.outside = new OutsideView(renderer ? PANORAMA[quality] : 0);
    if (renderer && rich) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      this.rooms = pmrem.fromScene(room, 0.04);
      room.dispose();
      pmrem.dispose();
    }
    this.scene.add(
      this.sky.group,
      this.leaves.mesh,
      this.people.group,
      this.vehicles.group,
      this.pickups.group,
      this.beacon.group,
      this.ribbon.mesh,
      this.ball.mesh,
      this.loose.group,
    );
    if (this.blobs) this.scene.add(this.blobs.mesh);
  }

  /** Fetches the shared models and pictures, then builds the campus to start on. */
  async load(start: CampusId, onProgress: Progress): Promise<void> {
    onProgress(0.03, 'Unlocking the gates');
    const [library, furniture, kit, cars] = await Promise.all([
      loadPropMeshes((fraction) => onProgress(0.03 + fraction * 0.27, 'Planting trees')),
      loadFurniture(this.materials.rich, 'furniture'),
      openPeople({
        rich: this.materials.rich,
        renderer: this.renderer,
      }),
      loadCars(),
    ]);
    if (this.materials.rich) parkCars(library, cars);
    this.vehicles.cars = cars;
    this.people.kit = kit;
    this.furniture = furniture;
    const { textures } = this.materials;
    let photos = null;
    if (this.renderer) {
      for (const name of ['leaf-oak', 'leaf-ash', 'leaf-pine'] as const) textures.leaf(name);
      for (const name of ['bark-oak', 'bark-pine'] as const) textures.colour(name);
      await textures.ready();
      if (!this.disposed) photos = photographTrees(this.renderer, library, this.materials);
    }
    this.assets = { materials: this.materials, noise: this.noise, library, photos };
    if (this.disposed) {
      this.releaseAssets();
      return;
    }
    await this.raise(start, (fraction, label) => onProgress(0.32 + fraction * 0.4, label));
    if (this.disposed) return;
    await this.wakeNpcs(start, (fraction) =>
      onProgress(0.73 + fraction * 0.22, 'Waking up the students'),
    );
    onProgress(0.96, 'Straightening your collar');
    await textures.ready();
    this.loaded = true;
    void this.stock();
  }

  /** Fetches what only rooms need. A building still opens when this fails, with less in it. */
  private stock(): Promise<void> {
    this.objects ??= loadFurniture(this.materials.rich, 'objects')
      .then((objects) => {
        if (this.disposed) return disposeMeshes(objects);
        for (const [name, meshes] of objects) this.furniture.set(name, meshes);
      })
      .catch((error: unknown) => console.warn('Some furniture did not load.', error))
      .finally(() => (this.stocked = true));
    return this.objects;
  }

  /** Everyone's first walk of the day is planned here instead of during play. */
  private async wakeNpcs(id: CampusId, onProgress: (fraction: number) => void): Promise<void> {
    const npcs = this.locals(id);
    const now = Date.now() + clockShift.value;
    let started = performance.now();
    for (let i = 0; i < npcs.length; i += 1) {
      if (this.disposed) return;
      npcPose(npcs[i], now);
      if (performance.now() - started < 40) continue;
      onProgress(i / npcs.length);
      await pause();
      started = performance.now();
    }
  }

  private locals(id: CampusId): Npc[] {
    return getNpcs().filter((npc) => npc.campus === id);
  }

  private async raise(id: CampusId, onProgress: Progress): Promise<void> {
    if (this.campus?.id === id || !this.assets) return;
    this.campus?.dispose();
    this.campus = null;
    const next = new CampusScene(id, this.assets, this.options);
    if (!(await next.build(onProgress)) || this.disposed) {
      next.dispose();
      return;
    }
    this.campus = next;
    this.scene.add(next.group);
    this.sky.forgetLight();
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** Starts building a zone. Returns true once it stands. */
  private ensure(zone: ZoneId): boolean {
    if (this.zone === zone) return true;
    if (this.building) return false;
    const id = campusOf(zone);
    const indoors = !isOutdoors(zone);
    if (this.campus?.id === id && (this.stocked || !indoors)) {
      this.open(zone);
      return true;
    }
    this.building = zone;
    const report: Progress = (fraction, label) =>
      useGameStore.setState({ loading: { fraction: fraction * 0.8, label } });
    this.people.clearZone();
    void Promise.all([this.raise(id, report), indoors ? this.stock() : null])
      .then(() =>
        this.wakeNpcs(id, (fraction) => report(1 + fraction * 0.25, 'Waking up the students')),
      )
      .then(() => this.materials.textures.ready())
      .catch((error: unknown) => {
        console.error(error);
        useGameStore
          .getState()
          .failScene('The campus did not load', 'Your progress is saved. Please try again.');
      })
      .finally(() => {
        this.building = null;
        useGameStore.setState({ loading: { fraction: 1, label: 'Ready' } });
      });
    return false;
  }

  private open(zone: ZoneId): void {
    this.zone = zone;
    this.interior?.dispose();
    this.interior = null;
    this.viewed = null;
    this.people.clearZone();
    this.rig.cut();
    this.cut += 1;
    const indoors = !isOutdoors(zone);
    if (this.campus) this.campus.group.visible = !indoors;
    this.scene.background = indoors ? new THREE.Color('#0d0f12') : null;
    this.scene.fog = indoors ? null : this.sky.fog;
    if (indoors) {
      this.interior = new InteriorScene(
        zone,
        { materials: this.materials, furniture: this.furniture, view: this.outside.material },
        { graphicsQuality: this.options.graphicsQuality, shadows: this.options.shadows !== 'off' },
      );
      this.scene.add(this.interior.group);
      this.scene.environment = this.rooms?.texture ?? null;
      this.scene.environmentIntensity = 0.62;
    } else this.sky.forgetLight();
    const { interior } = this;
    this.people.shows = interior ? (y) => interior.shows(y) : () => true;
    this.settle = 2;
  }

  /** Puts leaves and lawns in season, and returns the hour the sun keeps. */
  private dress(campus: CampusScene, hour: number, now: number): number {
    const season = currentSeason(now);
    campus.dress(season);
    [worldUniforms.uDry.value, worldUniforms.uLitter.value] = LAWN[season];
    return sunHour(hour, season);
  }

  /** Photographs the campus around the building for its windows. */
  private lookOutside(client: GameClient, hour: number, now: number): void {
    const { campus, interior, renderer } = this;
    const building = buildingOf(client.zone);
    if (!campus || !interior || !building) return;
    const [x, y, z] = client.position;
    const floor = Math.floor(y / interior.interior.floorHeight + 0.1);
    const age = this.viewed ? Math.abs(hour - this.viewed.hour) : Infinity;
    if (this.viewed?.floor === floor && Math.min(age, 24 - age) < VIEW_AGE) return;
    this.viewed = { hour, floor };
    const light = this.dress(campus, hour, now);
    const weather = weatherAt(now, weatherOverride.value);
    const eye = fromInterior(building, [x, y + 1.7, z]);
    this.sky.update(light, weather, eye, eye, false);
    this.outside.tint(this.sky.skyColor, this.sky.fill.groundColor);
    roomUniforms.uDaylight.value
      .copy(this.sky.skyColor)
      .lerp(DAYLIGHT, 0.5)
      .multiplyScalar(daylight(light) * (0.95 - weather.cloud * 0.35));
    if (renderer && this.outside.panoramic) {
      const hidden = this.scene.children.filter(
        (child) => child !== this.sky.group && child !== campus.group && child.visible,
      );
      hidden.forEach((child) => (child.visible = false));
      const { background, environment } = this.scene;
      this.scene.background = null;
      this.scene.fog = this.sky.fog;
      campus.group.visible = true;
      roomUniforms.uRoom.value.z = 0;
      this.sky.forgetLight();
      this.sky.light(renderer, this.scene, light, weather);
      const { position } = this.camera;
      const back = position.clone();
      position.copy(eye);
      this.camera.updateMatrixWorld();
      campus.surround(this.camera);
      campus.hide(building);
      this.outside.capture(renderer, this.scene, eye, building);
      position.copy(back);
      roomUniforms.uRoom.value.z = 1;
      campus.group.visible = false;
      this.scene.fog = null;
      this.scene.background = background;
      this.scene.environment = environment;
      this.scene.environmentIntensity = 0.62;
      hidden.forEach((child) => (child.visible = true));
    }
  }

  /** Menu background: the campus on its own, no player. */
  updateMenu(dt: number, still: boolean, id: CampusId = 'kennesaw'): void {
    this.dt = dt;
    this.seconds += still ? 0 : dt;
    worldUniforms.uTime.value += still ? 0 : dt;
    if (this.zone !== id || this.lastClient) {
      this.lastClient = null;
      this.vehicles.group.visible = false;
      this.people.dispose();
      this.labels?.clear();
      for (const extra of [this.beacon.group, this.ribbon.mesh, this.ball.mesh])
        extra.visible = false;
      this.pickups.sync([], 0, () => 0);
      this.loose.update(null, () => null);
      if (!this.ensure(id)) return;
    }
    flyover(this.camera, id, this.seconds);
    const { spawn } = getCampus(id).anchors;
    this.focus.set(spawn[0], getCampus(id).height(spawn[0], spawn[1]), spawn[1]);
    // The menu always shows a friendly hour, whatever time it is on campus.
    const weather = weatherAt(0, 'clear');
    if (this.campus) this.dress(this.campus, 16.4, Date.now());
    this.sky.update(16.4, weather, this.focus, this.camera.position, false);
    if (this.renderer) this.sky.light(this.renderer, this.scene, 16.4, weather);
    this.campus?.update(this.camera, this.camera.position.x, this.camera.position.z);
  }

  /** Brings the picture up to date. Returns false while the zone is still being built. */
  update(client: GameClient, dt: number, viewport: { width: number; height: number }): boolean {
    const store = useGameStore.getState();
    const { settings } = store;
    this.dt = dt;
    if (client !== this.lastClient) this.zone = null;
    if (!this.ensure(client.zone)) return false;
    this.lastClient = client;
    this.seconds += dt;
    worldUniforms.uTime.value += dt;
    const now = client.now();
    const { hour } = worldTime(now);
    const { interior } = this;
    const [x, y, z] = client.position;
    const ceiling = interior ? ceilingAt(client.zone, x, y, z) : null;
    const { photo } = store;
    const riding = client.ride ? client.kindOf(client.ride.vehicle) : undefined;
    if (photo) {
      this.photo.begin(this.camera);
      const { input } = client;
      const move = input.movement();
      const rise = Number(input.held('jump')) - Number(input.held('run'));
      this.photo.update(
        this.camera,
        client.position,
        { x: move.x, y: rise, z: move.z },
        client.camera,
        client.collision,
        {
          dt,
          fov: photo.fov,
          drift: photo.drift,
          shot: photo.shot,
          marks: photo.marks,
          tilt: ((photo.tilt ?? 0) * Math.PI) / 180,
          ceiling,
          selfie: photo.selfie ? client.facing : undefined,
        },
      );
    } else {
      if (this.photo.running) {
        this.photo.end();
        this.rig.cut();
      }
      this.rig.update(
        this.camera,
        client.position,
        {
          ...client.camera,
          distance: settings.cameraDistance + (riding ? RIDE_CAMERA[riding] : 0),
        },
        client.collision,
        {
          dt,
          seated: store.seated || client.ride !== null,
          ...(riding ? { lift: RIDE_LIFT[riding] } : {}),
          sprinting: client.predictor.state.movement === 'running' && client.speed > 4,
          reducedMotion: settings.reducedMotion,
          ceiling,
          // On low settings the windows of a car are not clear, so nobody can look out.
          view: isCar(riding) && !this.materials.rich ? 'third' : settings.cameraView,
          side: settings.cameraSide,
          fov: settings.fieldOfView,
          speed: client.speed,
          landed: client.sinceLanding,
          partner: this.partnerOf(client),
        },
      );
    }
    if (eyeOverride.value) {
      this.camera.position.set(...eyeOverride.value.from);
      this.camera.lookAt(...eyeOverride.value.to);
      this.camera.updateMatrixWorld();
    }
    worldUniforms.uClear.value = photo || eyeOverride.value ? 0 : this.rig.closeness;
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse,
      ),
    );
    if (interior) {
      interior.update(x, y, z, client.openDoors, dt, store.panel === 'lift');
      this.lookOutside(client, hour, now);
    }
    this.focus.set(x, y, z);
    this.subject.set(x, y + 1.5, z);
    const weather = weatherAt(now, photo?.weather ?? weatherOverride.value);
    const shown = photo?.hour ?? hour;
    const light = this.campus
      ? this.dress(this.campus, shown, now)
      : sunHour(shown, currentSeason(now));
    // Flashing light can hurt; whoever asked for less motion only hears the thunder.
    this.sky.strike = settings.reducedMotion
      ? 0
      : flash(strikeAt(now, weather.kind === 'storm'), now);
    this.camera.getWorldDirection(this.ahead).setY(0);
    this.sky.update(
      light,
      weather,
      this.focus,
      this.camera.position,
      interior !== null,
      this.ahead,
    );
    this.leaves.mesh.visible = false;
    if (!interior && this.camera.position.y < y + 25)
      this.leaves.update(
        currentSeason(now),
        weather,
        this.camera.position,
        y,
        this.sky.sun,
        this.sky.fill,
        this.sky.toSun,
      );
    if (!interior && this.renderer) this.sky.light(this.renderer, this.scene, light, weather);
    this.vehicles.update(client, dt, this.camera.position, this.seconds);
    this.people.wet = !interior && weather.rain > 0.3;
    this.people.bright = !interior && weather.cloud < 0.3 && goldenHour(light) > 0.45;
    this.people.update(
      client,
      dt,
      this.camera.position,
      photo ? this.camera.position.distanceTo(this.focus) : this.rig.closeness,
      this.frustum,
    );
    if (photo) this.labels?.clear();
    else this.labels?.update(this.people.labels, this.camera, viewport.width, viewport.height);

    const heightAt = (px: number, pz: number): number => client.collision.groundHeight(px, pz, y);
    this.pickups.sync(client.visiblePickups(), this.seconds, heightAt);
    const { route } = client;
    this.beacon.update(
      route && !photo ? { x: route.goal[0], y: route.goalY, z: route.goal[1] } : null,
      this.seconds,
    );
    this.ribbon.update((!photo && route?.points) || null, heightAt, route?.rise ?? null);
    this.ball.update(
      isOutdoors(client.zone) && client.clock.now() - client.ball.latest < 1500
        ? client.ball.sample(client.remoteTime)
        : null,
    );
    this.loose.update(client.zone, (index) => client.looseAt(index));
    if (!interior) {
      if (this.settle > 0) this.campus?.settle(this.camera, x, z);
      else this.campus?.update(this.camera, x, z);
    }
    this.slowTimer -= dt;
    if (this.slowTimer <= 0) {
      this.slowTimer = 0.5;
      this.campus?.decor.update(activeEvents(now).map((event) => event.id));
      // Plan one person's next walk at a time, well before they set off.
      const npcs = this.locals(campusOf(client.zone));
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
    return true;
  }

  /** The face of the person the player talks to. */
  private partnerOf(client: GameClient): [number, number, number] | null {
    const { dialogue } = useGameStore.getState();
    const npc = dialogue && getNpc(dialogue.npc);
    const pose = npc && client.npcPoseNow(npc);
    if (!pose || pose.zone !== client.zone) return null;
    this.face.set(pose.x, pose.y + (pose.motion === 'sit' ? 1.2 : 1.58), pose.z);
    return this.face.toArray();
  }

  /** Where the camera of photo mode is. */
  photoMark(client: GameClient): PhotoMark {
    return this.photo.mark(client.camera);
  }

  /** How the picture should be developed right now. */
  finish(): Finish {
    const { photo, settings } = useGameStore.getState();
    const { position } = this.camera;
    // Nobody moves this far between two pictures, so the view has jumped.
    if (position.distanceTo(this.lastEye) > 6) this.cut += 1;
    this.lastEye.copy(position);
    const outdoors = this.interior === null;
    return {
      sun: this.sky.toSun,
      sunColor: this.sky.sun.color,
      air: outdoors ? this.sky.glow : 0,
      exposure: 2 ** (photo?.exposure ?? 0),
      look: photo?.look ?? 'natural',
      focus: photo
        ? this.camera.position.distanceTo(this.subject)
        : this.camera.position.distanceTo(this.face),
      // The world behind somebody softens while they talk.
      aperture: photo
        ? (photo.aperture ?? 0)
        : this.rig.talking > 0.05
          ? this.rig.talking * 0.3
          : 0,
      dt: this.dt,
      cut: this.cut,
      drag: settings.motionBlur && !settings.reducedMotion && !photo ? 1 : 0,
      spare: this.rig.closeness + 0.9,
    };
  }

  /** What the ear needs to know about the scene, beyond where the player stands. */
  heard(
    client: GameClient,
  ): Pick<AudioScene, 'yaw' | 'clear' | 'vehicles' | 'walkers' | 'talkers'> {
    const [x, y, z] = client.position;
    const ear = [x, y + 1.6, z] as const;
    const vehicles = isOutdoors(client.zone)
      ? [...client.vehicles.keys()].flatMap((index) => {
          const at = client.vehicleNow(index);
          const kind = client.kindOf(index);
          return at && kind ? [{ index, kind, x: at.x, y: at.y, z: at.z, speed: at.speed }] : [];
        })
      : [];
    return {
      yaw: client.camera.yaw,
      clear: (...at) => client.collision.raycast(ear, at),
      vehicles,
      walkers: this.people.walkers,
      talkers: this.people.talkers,
    };
  }

  get stats(): { npcs: number; expected: number; props: number } {
    return {
      npcs: this.people.visibleNpcs,
      expected: this.people.expected,
      props: this.campus?.visibleProps ?? 0,
    };
  }

  clearLabels(): void {
    this.labels?.clear();
  }

  private releaseAssets(): void {
    if (this.assets) disposeMeshes(this.assets.library);
    this.assets?.photos?.dispose();
    disposeMeshes(this.furniture);
    this.people.kit?.dispose();
    this.people.kit = null;
    this.assets = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.labels?.clear();
    this.people.dispose();
    this.vehicles.dispose();
    this.leaves.dispose();
    this.pickups.dispose();
    this.beacon.dispose();
    this.ribbon.dispose();
    this.ball.dispose();
    this.loose.dispose();
    this.blobs?.dispose();
    this.interior?.dispose();
    this.campus?.dispose();
    this.releaseAssets();
    this.outside.dispose();
    this.rooms?.dispose();
    this.sky.dispose();
    this.noise.dispose();
    this.materials.dispose();
    this.scene.clear();
  }
}
