import * as THREE from 'three';
import { clamp, damp, smoothstep, wrapAngle } from '../../../shared/core/math';
import type { VehicleSnapshot } from '../../../shared/protocol/binary';
import { getFleet, getPosts, lightAt, type Light } from '../../../shared/traffic/fleet';
import { isCar, VEHICLES, type VehicleKind } from '../../../shared/traffic/kinds';
import { STATE } from '../../../shared/traffic/Traffic';
import { campusOf, getCampus, isOutdoors } from '../../../shared/world/campus';
import type { CampusId } from '../../../shared/world/types';
import { BIKE } from '../character/poses';
import type { GameClient } from '../client/GameClient';
import { GeoBuilder } from '../render/geo';
import type { Cars } from '../world/cars';
import { GLOWING, textTexture, worldUniforms, type WorldMaterials } from '../render/materials';
import {
  buildVehicle,
  CAR_PAINT,
  disposeVehicle,
  type Door,
  type VehicleModel,
  type VehiclePart,
} from '../world/vehicles';

const LIGHTS: Record<Light, string> = { red: '#ff2a1c', yellow: '#ffb01f', green: '#2bff8a' };

type Lamp = 'white' | 'red' | 'left' | 'right' | 'ceiling';

/** Splits lamps into those on the left and those on the right. */
function sides(geometry: THREE.BufferGeometry): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const { position } = geometry.attributes;
  const index = geometry.index
    ? [...geometry.index.array]
    : Array.from({ length: position.count }, (_, i) => i);
  const halves: [number[], number[]] = [[], []];
  for (let i = 0; i < index.length; i += 3)
    halves[position.getX(index[i]) < 0 ? 0 : 1].push(...index.slice(i, i + 3));
  const half = (corners: number[]): THREE.BufferGeometry => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
      part.setAttribute(name, attribute);
    return part.setIndex(corners);
  };
  return [half(halves[0]), half(halves[1])];
}

/** One vehicle on screen, with its rolling, turning, and opening parts. */
class VehicleView {
  readonly group = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly wheels: { spin: THREE.Object3D; pivot: THREE.Object3D; steers: boolean }[] = [];
  private readonly doors: { group: THREE.Group; door: Door; open: number }[] = [];
  private readonly lamps = new Map<Lamp, THREE.MeshStandardMaterial>();
  private readonly halves: THREE.BufferGeometry[] = [];
  private readonly steering: THREE.Object3D | null = null;
  private readonly cranks: THREE.Object3D | null = null;
  private readonly glow: THREE.Mesh | null = null;
  private steer = 0;
  private roll = 0;
  private dive = 0;
  private lastYaw: number | null = null;
  private lastSpeed = 0;
  /** Metres rolled, which turns the wheels and the pedals. */
  travel = 0;

  constructor(
    readonly kind: VehicleKind,
    private readonly model: VehicleModel,
    kit: VehicleKit,
    shadows: boolean,
  ) {
    const lamp = (name: Lamp, colour: string): THREE.Material => {
      const known = this.lamps.get(name);
      if (known) return known;
      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.25,
        emissive: colour,
        emissiveIntensity: 0,
      });
      this.lamps.set(name, material);
      return material;
    };
    const materials: Record<VehiclePart, () => THREE.Material> = {
      paint: () => kit.world.tint,
      trim: () => kit.plain,
      glass: () =>
        (kind === 'shuttle' && model.body.has('lamp')) || kind === 'cart'
          ? kit.glass
          : model.steering
            ? kit.pane
            : kit.world.glass,
      white: () => lamp('white', '#fff3d8'),
      red: () => lamp('red', '#ff1a14'),
      amber: () => lamp('left', '#ff9a1a'),
      lamp: () => lamp('ceiling', '#fff1d6'),
      sign: () => kit.sign,
    };
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
      const made = new THREE.Mesh(geometry, material);
      made.castShadow = shadows && material !== kit.glass && material !== kit.pane;
      made.receiveShadow = shadows;
      return made;
    };
    const add = (to: THREE.Group, part: VehiclePart, geometry: THREE.BufferGeometry): void => {
      const made = mesh(geometry, materials[part]());
      if (part === 'glass') made.renderOrder = 2;
      to.add(made);
    };
    for (const [part, geometry] of model.body) {
      if (part !== 'amber') {
        add(this.tilt, part, geometry);
        continue;
      }
      // Each side blinks for itself.
      const [left, right] = sides(geometry);
      this.halves.push(left, right);
      this.tilt.add(mesh(left, lamp('left', '#ff9a1a')), mesh(right, lamp('right', '#ff9a1a')));
    }
    for (const { at, steers, mirrored } of model.wheels) {
      const pivot = new THREE.Group();
      pivot.position.fromArray(at);
      const spin = new THREE.Group();
      const tyre = mesh(model.wheel, kit.plain);
      if (mirrored) tyre.rotation.y = Math.PI;
      spin.add(tyre);
      pivot.add(spin);
      this.group.add(pivot);
      this.wheels.push({ spin, pivot, steers });
    }
    for (const door of model.doors) {
      const group = new THREE.Group();
      for (const [part, geometry] of door.body) add(group, part, geometry);
      if (door.hinge) group.position.fromArray(door.hinge.at);
      this.tilt.add(group);
      this.doors.push({ group, door, open: 0 });
    }
    if (model.steering) {
      const { at, tilt, geometry } = model.steering;
      const axis = new THREE.Group();
      axis.position.fromArray(at);
      axis.rotation.x = tilt;
      const turning = new THREE.Group();
      turning.add(mesh(geometry, kit.plain));
      axis.add(turning);
      this.tilt.add(axis);
      this.steering = turning;
    }
    if (model.cranks) {
      const group = new THREE.Group();
      group.position.fromArray(model.cranks.at);
      group.add(mesh(model.cranks.geometry, kit.plain));
      this.tilt.add(group);
      this.cranks = group;
    }
    if (kind !== 'bike' && kind !== 'scooter') {
      const { length, width } = VEHICLES[kind];
      const shade = new THREE.Mesh(kit.pool, kit.world.shade);
      shade.position.y = 0.04;
      shade.scale.set(width + 0.65, 1, length + 0.65);
      shade.renderOrder = 1;
      this.group.add(shade);
      const pool = new THREE.Mesh(kit.pool, kit.beam);
      pool.position.set(0, 0.07, -length / 2 - 6.4);
      pool.scale.set(kind === 'shuttle' ? 6.4 : 5, 1, 13);
      pool.renderOrder = 3;
      this.group.add(pool);
      this.glow = pool;
    }
    this.group.add(this.tilt);
  }

  update(
    at: VehicleSnapshot,
    dt: number,
    height: (x: number, z: number) => number,
    night: number,
    seconds: number,
  ): void {
    const spec = VEHICLES[this.kind];
    const { group, tilt } = this;
    const sin = Math.sin(at.yaw);
    const cos = Math.cos(at.yaw);
    // The four corners decide how it lies on the ground.
    const reach = spec.wheelbase / 2;
    const wide = spec.width * 0.4;
    const ground = (right: number, forward: number): number =>
      height(at.x + cos * right - sin * forward, at.z - sin * right - cos * forward);
    const front = ground(0, reach);
    const back = ground(0, -reach);
    const left = ground(-wide, 0);
    const right = ground(wide, 0);
    group.position.set(at.x, (front + back) / 2, at.z);
    const thin = this.kind === 'bike' || this.kind === 'scooter';
    group.rotation.set(
      Math.atan2(front - back, reach * 2),
      at.yaw,
      thin ? 0 : Math.atan2(right - left, wide * 2),
      'YXZ',
    );
    const step = Math.max(1e-3, dt);
    const turning = this.lastYaw === null ? 0 : wrapAngle(at.yaw - this.lastYaw) / step;
    const pull = (at.speed - this.lastSpeed) / step;
    this.lastYaw = at.yaw;
    this.lastSpeed = at.speed;
    const ease = damp(7, dt);
    const wanted =
      Math.abs(at.speed) > 0.4
        ? clamp(Math.atan((turning * spec.wheelbase) / at.speed), -0.6, 0.6)
        : this.steer;
    this.steer += (wanted - this.steer) * ease;
    // Cars lean out of a bend, two-wheelers into it.
    const lean = clamp(turning * at.speed, -8, 8);
    const parked = thin && (at.state & STATE.occupied) === 0;
    this.roll += ((thin ? (parked ? 0.14 : lean * 0.085) : -lean * 0.008) - this.roll) * ease;
    this.dive += (clamp(pull, -6, 6) * (thin ? 0 : 0.005) - this.dive) * ease;
    tilt.rotation.set(this.dive, 0, this.roll);
    this.travel += at.speed * dt;
    for (const { spin, pivot, steers } of this.wheels) {
      if (steers) pivot.rotation.y = this.steer;
      if (thin) pivot.rotation.z = this.roll;
      spin.rotation.x = -this.travel / this.model.radius;
    }
    if (this.steering) this.steering.rotation.y = this.steer * (isCar(this.kind) ? 4 : 1);
    if (this.cranks) this.cranks.rotation.x = -this.crank * Math.PI * 2;
    for (const it of this.doors) {
      const { hinge, slide = 0 } = it.door;
      const mine =
        !hinge ||
        (((at.state & STATE.doorRight) !== 0) === hinge.side > 0 &&
          ((at.state & STATE.doorBack) !== 0) === hinge.back);
      const wanted = (at.state & STATE.doors) !== 0 && mine ? 1 : 0;
      const pace = dt * (hinge ? 2.4 : 1.4);
      it.open += clamp(wanted - it.open, -pace, pace);
      const eased = smoothstep(0, 1, it.open);
      if (hinge) it.group.rotation.y = hinge.side * eased * -1.05;
      else it.group.position.set(Math.min(1, it.open * 4) * 0.07, 0, slide * eased * 0.56);
    }
    const blink = seconds % 0.8 < 0.42;
    for (const side of ['left', 'right'] as const) {
      const amber = this.lamps.get(side);
      if (amber) amber.emissiveIntensity = (at.state & STATE[side]) !== 0 && blink ? 2.4 : 0;
    }
    const ceiling = this.lamps.get('ceiling');
    if (ceiling) ceiling.emissiveIntensity = 0.5 + night * 1.6;
    const red = this.lamps.get('red');
    if (red) red.emissiveIntensity = (at.state & STATE.braking) !== 0 ? 2.2 : 0.75 * night;
    const running = VEHICLES[this.kind].seats.length > 1 && !parked;
    const white = this.lamps.get('white');
    if (white) white.emissiveIntensity = running ? 0.35 + night * 2.6 : 0;
    if (this.glow)
      this.glow.visible = night > 0.25 && Math.abs(at.speed) + (at.state & STATE.occupied) > 0.1;
  }

  /** Turns of the cranks. */
  get crank(): number {
    return this.travel / BIKE.metresPerTurn;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const lamp of this.lamps.values()) lamp.dispose();
    for (const half of this.halves) half.dispose();
  }
}

/** Materials and pictures that all vehicles share. */
interface VehicleKit {
  world: WorldMaterials;
  /** Seats, floors, tyres: what stays under a roof keeps clear of snow. */
  plain: THREE.Material;
  /** Clear enough to see who is inside. */
  glass: THREE.Material;
  /** Tinted, and seen from both sides: the windows of a car. */
  pane: THREE.Material;
  sign: THREE.Material;
  beam: THREE.Material;
  pool: THREE.BufferGeometry;
}

function lightPool(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 64, 128);
    for (const x of [22, 42]) {
      const beam = ctx.createRadialGradient(x, 96, 2, x, 74, 54);
      beam.addColorStop(0, 'rgba(255,240,205,0.75)');
      beam.addColorStop(1, 'rgba(255,240,205,0)');
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, 64, 128);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Everything on wheels near the player, and what stands beside the road for it. */
export class Vehicles {
  readonly group = new THREE.Group();
  private readonly models = new Map<string, VehicleModel>();
  private readonly views = new Map<number, VehicleView>();
  private readonly kit: VehicleKit;
  private readonly textures: THREE.Texture[];
  /** The modelled cars. None appear before they have loaded. */
  cars: Cars | null = null;
  private roadside: Roadside | null = null;
  private campus: CampusId | null = null;

  constructor(
    private readonly world: WorldMaterials,
    private readonly shadows: boolean,
  ) {
    const sign = textTexture(
      [{ text: 'CAMPUS SHUTTLE', size: 52, color: '#ffb53a', weight: 800 }],
      {
        width: 512,
        height: 72,
        background: '#0a0a0c',
      },
    );
    const beam = lightPool();
    this.textures = [sign, beam];
    this.kit = {
      world,
      plain: world.rich
        ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })
        : new THREE.MeshLambertMaterial({ vertexColors: true }),
      glass: new THREE.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.34,
        roughness: 0.06,
        metalness: 0,
        envMapIntensity: 1.6,
        depthWrite: false,
      }),
      pane: new THREE.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.42,
        roughness: 0.04,
        metalness: 0,
        envMapIntensity: 1.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      sign: new THREE.MeshBasicMaterial({ map: sign }),
      beam: new THREE.MeshBasicMaterial({
        map: beam,
        ...GLOWING,
        transparent: true,
        depthWrite: false,
        opacity: 0.17,
      }),
      pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    };
  }

  private model(kind: VehicleKind, paint: string): VehicleModel | null {
    if ((isCar(kind) || kind === 'shuttle') && !this.cars) return null;
    const key = kind === 'shuttle' ? kind : `${kind}:${paint}`;
    let model = this.models.get(key);
    if (!model) {
      model = isCar(kind)
        ? this.cars!.model(kind, paint, this.world.rich ? 0 : 1)
        : kind === 'shuttle'
          ? this.cars!.shuttle(this.world.rich ? 0 : 1)
          : buildVehicle(kind, paint);
      this.models.set(key, model);
    }
    return model;
  }

  update(client: GameClient, dt: number, eye: THREE.Vector3, seconds: number): void {
    const { zone } = client;
    const outdoors = isOutdoors(zone);
    this.group.visible = outdoors;
    if (!outdoors) return;
    const id = campusOf(zone);
    if (id !== this.campus) this.settle(id);
    const night = worldUniforms.uNight.value;
    const { height } = getCampus(id);
    const { vehicles } = getFleet(id);
    for (const [index, view] of this.views)
      if (!client.vehicles.has(index)) {
        view.dispose();
        this.views.delete(index);
      }
    let built = 0;
    for (const index of client.vehicles.keys()) {
      const at = client.vehicleNow(index);
      const vehicle = vehicles[index];
      if (!at || !vehicle) continue;
      let view = this.views.get(index);
      if (!view) {
        // One new vehicle a frame keeps play smooth.
        if (built > 0) continue;
        built += 1;
        const paint =
          vehicle.kind === 'cart'
            ? '#f0ede4'
            : vehicle.kind === 'bike'
              ? '#e0a02a'
              : vehicle.kind === 'scooter'
                ? '#2f7f86'
                : CAR_PAINT[Math.floor(vehicle.paint * CAR_PAINT.length)];
        const model = this.model(vehicle.kind, paint);
        if (!model) continue;
        view = new VehicleView(vehicle.kind, model, this.kit, this.shadows);
        view.group.name = `vehicle:${index}`;
        this.views.set(index, view);
        this.group.add(view.group);
      }
      view.group.visible = Math.hypot(at.x - eye.x, at.z - eye.z) < 260;
      if (view.group.visible) view.update(at, dt, height, night, seconds);
    }
    this.roadside?.update(client.now());
  }

  /** Turns of the cranks of a bicycle, for the feet of whoever rides it. */
  crankOf(index: number): number | undefined {
    const view = this.views.get(index);
    return view?.kind === 'bike' ? view.crank : undefined;
  }

  /** The bicycle under somebody else. */
  crankNear(client: GameClient, x: number, z: number): number | undefined {
    for (const [index, view] of this.views) {
      if (view.kind !== 'bike') continue;
      const at = client.vehicleNow(index);
      if (at && Math.hypot(at.x - x, at.z - z) < 0.9) return view.crank;
    }
    return undefined;
  }

  private settle(id: CampusId): void {
    this.campus = id;
    for (const view of this.views.values()) view.dispose();
    this.views.clear();
    this.roadside?.dispose();
    this.roadside = new Roadside(id, this.world, this.shadows);
    this.group.add(this.roadside.group);
  }

  dispose(): void {
    for (const view of this.views.values()) view.dispose();
    this.views.clear();
    for (const model of this.models.values()) disposeVehicle(model);
    this.models.clear();
    this.roadside?.dispose();
    this.roadside = null;
    this.campus = null;
    for (const texture of this.textures) texture.dispose();
    for (const material of [
      this.kit.plain,
      this.kit.glass,
      this.kit.pane,
      this.kit.sign,
      this.kit.beam,
    ])
      material.dispose();
    this.kit.pool.dispose();
    this.group.removeFromParent();
  }
}

/** Shuttle stop flags, stop signs, and traffic lights. */
class Roadside {
  readonly group = new THREE.Group();
  private readonly heads: {
    material: THREE.MeshBasicMaterial;
    light: Light;
    read: (now: number) => Light;
  }[] = [];
  private readonly made: { dispose: () => void }[] = [];

  constructor(id: CampusId, world: WorldMaterials, shadows: boolean) {
    const { height } = getCampus(id);
    const metal = new GeoBuilder();
    const disc = new THREE.CircleGeometry(0.1, 20);
    this.made.push(disc);
    const flag = (texture: THREE.Texture, w: number, h: number): THREE.Mesh => {
      const plane = new THREE.PlaneGeometry(w, h);
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.45,
        transparent: true,
        alphaTest: 0.5,
        emissiveMap: texture,
        emissive: '#ffffff',
        emissiveIntensity: 0.08,
      });
      this.made.push(texture, plane, material);
      const mesh = new THREE.Mesh(plane, material);
      this.group.add(mesh);
      return mesh;
    };
    const stopSign = signTexture(true);
    const signBack = signTexture(false);
    for (const post of getPosts(id)) {
      const y = height(post.x, post.z);
      const { x, z, yaw } = post;
      if (post.kind === 'stop' && post.stop) {
        metal
          .cylinder(0.035, 0.035, 2.75, '#3c4146', { x, y, z }, 12)
          .cylinder(0.1, 0.13, 0.05, '#3c4146', { x, y, z }, 14);
        const face = flag(
          textTexture(
            [
              { text: 'SHUTTLE', size: 40, color: '#f0b32c', weight: 800 },
              { text: post.stop.name, size: 46, color: '#fbf6ea', weight: 700 },
            ],
            { width: 384, height: 160, background: '#23303f', radius: 18 },
          ),
          0.82,
          0.34,
        );
        // Read by people walking along the kerb, from both sides.
        face.rotation.y = yaw;
        face.position.set(x + Math.cos(yaw) * 0.45, y + 2.52, z - Math.sin(yaw) * 0.45);
        const back = face.clone();
        back.rotation.y = yaw + Math.PI;
        const depth = 0.012;
        face.position.x += Math.sin(yaw) * depth;
        face.position.z += Math.cos(yaw) * depth;
        back.position.x -= Math.sin(yaw) * depth;
        back.position.z -= Math.cos(yaw) * depth;
        this.group.add(back);
      } else if (post.kind === 'halt') {
        metal.cylinder(0.03, 0.03, 2.5, '#8d9296', { x, y, z }, 10);
        const face = flag(stopSign, 0.75, 0.75);
        face.rotation.y = yaw;
        face.position.set(x + Math.sin(yaw) * 0.04, y + 2.2, z + Math.cos(yaw) * 0.04);
        // From behind it is a plain metal plate.
        const back = flag(signBack, 0.75, 0.75);
        back.rotation.y = yaw + Math.PI;
        back.position.copy(face.position);
      } else if (post.kind === 'signal' && post.signal) {
        const { signal, reach } = post;
        const dx = -Math.cos(yaw);
        const dz = Math.sin(yaw);
        metal
          .cylinder(0.09, 0.13, 5.9, '#4a4f54', { x, y, z }, 14)
          .cylinder(
            0.05,
            0.08,
            reach + 1.2,
            '#4a4f54',
            { x, y: y + 5.6, z, ry: yaw, rz: Math.PI / 2 },
            12,
          );
        for (const out of [reach - 0.4, 0.55]) {
          const hx = x + dx * out;
          const hz = z + dz * out;
          const hy = y + (out > 1 ? 4.85 : 3.1);
          metal.at(hx, hy, hz, yaw, () => {
            metal.soft(0.36, 1.02, 0.2, '#1a1c1e', { y: -0.1 }, 0.04);
            for (let i = 0; i < 3; i += 1)
              metal.cylinder(
                0.13,
                0.13,
                0.16,
                '#111214',
                { y: 0.1 + i * 0.31, z: 0.1, rx: Math.PI / 2 },
                14,
              );
          });
          (['green', 'yellow', 'red'] as const).forEach((light, i) => {
            const material = new THREE.MeshBasicMaterial({ color: '#1c1c1c' });
            const lamp = new THREE.Mesh(disc, material);
            lamp.rotation.y = yaw;
            lamp.position.set(
              hx + Math.sin(yaw) * 0.265,
              hy + 0.1 + i * 0.31,
              hz + Math.cos(yaw) * 0.265,
            );
            this.group.add(lamp);
            this.made.push(material);
            this.heads.push({ material, light, read: (now) => lightAt(signal, yaw, now) });
          });
        }
      }
    }
    const geometry = metal.build();
    const mesh = new THREE.Mesh(geometry, world.main);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    this.made.push(geometry);
    this.group.add(mesh);
  }

  update(now: number): void {
    for (const { material, light, read } of this.heads) {
      if (read(now) === light) material.color.set(LIGHTS[light]).multiplyScalar(2.4);
      else material.color.set(LIGHTS[light]).multiplyScalar(0.05);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const item of this.made) item.dispose();
  }
}

/** An eight-sided plate: the red face of a stop sign, or its bare back. */
function signTexture(front: boolean): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const octagon = (radius: number, colour: string): void => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const a = (Math.PI * (i + 0.5)) / 4;
        ctx.lineTo(128 + Math.cos(a) * radius, 128 + Math.sin(a) * radius);
      }
      ctx.closePath();
      ctx.fill();
    };
    octagon(126, front ? '#f4f3ee' : '#8b9094');
    if (front) {
      octagon(116, '#b3202a');
      ctx.fillStyle = '#f4f3ee';
      ctx.font = '800 78px "Bricolage Grotesque Variable", "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('STOP', 128, 134);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
