import * as THREE from 'three';
import { QUESTS } from '../../../shared/activities/quests';
import { damp, hashString, lerp, lerpAngle } from '../../../shared/core/math';
import type { Settings } from '../../../shared/core/settings';
import { getNpcs, type Npc } from '../../../shared/npc/npcs';
import type { NpcPose } from '../../../shared/npc/routine';
import type { AnimationName } from '../../../shared/protocol/binary';
import { getFleet } from '../../../shared/traffic/fleet';
import { isCar, seatPlace, SHUTTLE_DRIVER, type VehicleKind } from '../../../shared/traffic/kinds';
import { termOf } from '../../../shared/env/calendar';
import { worldTime } from '../../../shared/env/clock';
import { campusOf, isOutdoors } from '../../../shared/world/campus';
import { BALLS, ballsIn } from '../../../shared/sim/LooseBalls';
import { randomAppearance, type Appearance } from '../../../shared/core/appearance';
import { useGameStore, type GameStore } from '../../state/store';
import { Boarding, seatAt } from './boarding';
import { STEPS_HEARD, TALK_HEARD, type Talker, type Walker } from '../audio/AudioEngine';
import type { Expression } from '../character/face';
import type { ClipName } from '../character/poses';
import type { PeopleKit } from '../character/material';
import type { GameClient } from '../client/GameClient';
import { ownsUmbrella } from '../character/umbrella';
import { CharacterView, characterModels } from './CharacterView';
import type { LabelInput } from './Labels';
import { Reactions } from './reactions';
import type { BlobShadows } from './Markers';

const CROWD: Record<Settings['crowdDensity'], number> = { off: 0, low: 12, medium: 24, high: 44 };
const CROWD_RANGE = 70;

/** With nothing else to do, two people in five look at a phone. */
const bored = (seed: number): boolean => seed % 5 > 2;

/** What an NPC's body does while they are busy with something. */
export function npcClip(pose: NpcPose, seed = 0): ClipName {
  if (pose.motion === 'walk') return 'walking';
  if (pose.motion === 'sit')
    switch (pose.activity) {
      case 'taking an exam':
        return seed % 3 ? 'sit-write' : 'sit-work';
      case 'studying':
        return (['sit-work', 'sit-read', 'sit-write', 'sit-work'] as const)[seed % 4];
      case 'coding':
      case 'working':
        return 'sit-work';
      case 'eating':
        return 'sit-eat';
      case 'chatting':
        return 'sit-talk';
      case 'sleeping':
        return 'sleep';
      case 'relaxing':
        return bored(seed) ? 'sit-phone' : seed % 5 === 1 ? 'sit-sip' : 'sitting';
      default:
        return 'sitting';
    }
  switch (pose.activity) {
    case 'teaching':
    case 'chatting':
      return 'talk';
    case 'stretching':
      return 'stretch';
    case 'performing':
      return 'perform';
    case 'browsing':
      return 'browse';
    case 'working out':
      return 'jacks';
    case 'queueing':
      return bored(seed) ? 'phone' : 'idle';
    case 'relaxing':
    case 'waiting':
      if (bored(seed)) return seed % 2 ? 'phone' : 'call';
      return seed % 5 === 1 ? 'sip' : 'idle';
    default:
      return 'idle';
  }
}

export function selfClip(client: GameClient, seated: boolean): ClipName {
  const riding = client.ride ? client.serverAnimation : null;
  if (riding === 'driving' || riding === 'cycling' || riding === 'scooting') return riding;
  if (riding) return riding.startsWith('sit') ? riding : 'sitting';
  if (seated) return client.serverAnimation.startsWith('sit') ? client.serverAnimation : 'sitting';
  const { movement, grounded } = client.predictor.state;
  if (!grounded) return movement === 'jumping' ? 'jumping' : 'falling';
  if (client.speed > 0.35) return movement === 'running' ? 'running' : 'walking';
  if (client.sinceLanding < 0.26) return 'landing';
  const busy: AnimationName = client.serverAnimation;
  const moving: AnimationName[] = [
    'idle',
    'walking',
    'running',
    'jumping',
    'falling',
    'driving',
    'cycling',
    'scooting',
  ];
  return moving.includes(busy) || busy.startsWith('sit') ? 'idle' : busy;
}

/** Marks people worth talking to: something new, or somebody a quest needs. */
export function questBadge(npc: Npc, progress: GameStore['progress']): string | undefined {
  if (!npc.named) return undefined;
  for (const quest of QUESTS) {
    const state = progress.quests[quest.id];
    if (state?.status === 'active' && quest.steps[state.step]?.match?.npc === npc.id) return '?';
  }
  return QUESTS.some((quest) => quest.giver === npc.name && !progress.quests[quest.id])
    ? '!'
    : undefined;
}

/** A smile and raised brows at whoever comes close, and narrowed eyes in rain or low sun. */
const FRIENDLY: Partial<Expression> = { smile: 0.55, brows: 0.2 };
const SQUINT: Partial<Expression> = { squint: 0.3, brows: -0.2 };

/** A face behind glass can be told from an empty seat about this far away. */
const DRIVERS_SEEN = 48;
const DRIVER_SEED = 7103;
const DRIVEN = new Set<VehicleKind>(['sedan', 'suv', 'pickup', 'shuttle']);

/** Tells whether somebody who sits at a place sits in a car. */
function inCar(client: GameClient, clip: ClipName, x: number, z: number): boolean {
  if (clip !== 'driving' && !clip.startsWith('sit')) return false;
  for (const index of client.vehicles.keys()) {
    if (!isCar(client.kindOf(index))) continue;
    const at = client.vehicleNow(index);
    if (at && Math.hypot(at.x - x, at.z - z) < 1.2) return true;
  }
  return false;
}

const RIDING = new Set<ClipName>(['driving', 'cycling', 'scooting']);

/**
 * Which side of the path somebody walks on, in metres to their right. Strangers keep right, so that
 * those who meet pass each other, and friends walk side by side.
 */
export function laneOf(npc: Npc, seed: number): number {
  if (!npc.friend) return 0.22 + (seed % 7) * 0.05;
  return npc.id < npc.friend ? 0.08 : 0.72;
}

/** On graduation day the caps come out. */
export const lookOn = (npc: Npc, now: number): Appearance =>
  npc.graduates && termOf(worldTime(now).day) === 'graduation'
    ? { ...npc.appearance, head: 'grad-cap' }
    : npc.appearance;

interface NpcEntry {
  view: CharacterView;
  x: number;
  z: number;
  facing: number;
  speed: number;
  dodge: number;
  /** How far they are to the right of the middle of the path. */
  lane: number;
  seed: number;
}

/** Every body in the current zone: the player, other players, and NPCs. */
export class People {
  readonly group = new THREE.Group();
  private self: CharacterView | null = null;
  private readonly players = new Map<string, CharacterView>();
  private readonly npcs = new Map<string, NpcEntry>();
  private readonly drivers = new Map<number, CharacterView>();
  private crowd: Npc[] = [];
  private crowdTimer = 0;
  private clock = 0;
  private readonly reactions = new Reactions();
  private readonly boarding = new Boarding();
  private frame = 0;
  readonly labels: LabelInput[] = [];
  /** People on foot whose steps may be heard. */
  readonly walkers: Walker[] = [];
  /** Characters whose conversation may be overheard. */
  readonly talkers: Talker[] = [];

  constructor(
    private readonly shadows: Settings['shadows'],
    private readonly blobs: BlobShadows | null,
    private readonly closeRange: number,
  ) {}

  /** Bodies and clothes, once they have arrived. Nobody can be drawn before that. */
  kit: PeopleKit | null = null;
  private fresh = 0;

  /** Turns of the pedals under a rider at a place, or of the player's own bicycle. */
  crankAt: (client: GameClient, x: number, z: number) => number | undefined = () => undefined;

  /** Raining hard enough outside for umbrellas. */
  wet = false;

  /** Low sun outside. */
  bright = false;

  /** Everyone sees the same people under umbrellas, because it follows from who they are. */
  private umbrella(clip: ClipName, id: string): { umbrella?: number } {
    if (!this.wet || (clip !== 'walking' && clip !== 'idle')) return {};
    const seed = hashString(`umbrella:${id}`);
    return ownsUmbrella(seed) ? { umbrella: seed } : {};
  }

  /** Tells whether a height is on a storey that is being drawn. */
  shows: (y: number) => boolean = () => true;

  get visibleNpcs(): number {
    return this.npcs.size;
  }

  /** How many of the crowd are still waiting for their clothes to arrive. */
  get expected(): number {
    let dressed = 0;
    for (const { view } of this.npcs.values()) if (view.dressed) dressed += 1;
    return this.crowd.length - dressed;
  }

  /** Turns the heads of whoever hears a horn. */
  startle(x: number, y: number, z: number): void {
    this.reactions.hear(x, y, z, this.clock);
  }

  /** Whoever sits behind the wheel of the cars that drive themselves. */
  private updateDrivers(client: GameClient, dt: number, eye: THREE.Vector3): void {
    const outdoors = isOutdoors(client.zone);
    const fleet = outdoors ? getFleet(campusOf(client.zone)).vehicles : [];
    const keep = new Set<number>();
    for (const index of client.vehicles.keys()) {
      const vehicle = fleet[index];
      if (vehicle?.lane === undefined || !DRIVEN.has(vehicle.kind)) continue;
      const at = client.vehicleNow(index);
      if (!at) continue;
      const seat = seatPlace(vehicle.kind, vehicle.kind === 'shuttle' ? SHUTTLE_DRIVER : 0, at);
      const distance = Math.hypot(seat.x - eye.x, seat.y - eye.y, seat.z - eye.z);
      if (distance > DRIVERS_SEEN) continue;
      let view = this.drivers.get(index);
      if (!view) {
        const met = this.meet(randomAppearance(DRIVER_SEED + index * 97), index * 0.61);
        if (!met) continue;
        view = met;
        this.drivers.set(index, view);
      }
      keep.add(index);
      const skip = this.lod(view, distance);
      view.setShadow(false);
      view.update({ ...seat, clip: 'driving', speed: 0, car: isCar(vehicle.kind) }, dt, skip);
    }
    for (const [index, view] of this.drivers) {
      if (keep.has(index)) continue;
      view.dispose();
      this.drivers.delete(index);
    }
  }

  clearZone(): void {
    for (const view of this.drivers.values()) view.dispose();
    this.drivers.clear();
    this.reactions.clear();
    for (const view of this.players.values()) view.dispose();
    this.players.clear();
    this.boarding.clear();
    for (const entry of this.npcs.values()) entry.view.dispose();
    this.npcs.clear();
    this.crowdTimer = 0;
  }

  /**
   * Puts someone new on screen. Assembling a person takes a few milliseconds, so apart from the
   * player only one new face is made per frame; the others follow in the next ones.
   */
  private meet(look: Appearance, seed: number): CharacterView | null {
    if (!characterModels.knows(look)) {
      if (this.fresh > 0) return null;
      this.fresh += 1;
    }
    const view = new CharacterView(look, this.kit!, this.shadows !== 'off', seed);
    this.group.add(view.group);
    return view;
  }

  private lod(view: CharacterView, distance: number): boolean {
    view.setDetail(
      distance < this.closeRange * 0.45 ? 0 : distance < this.closeRange * 1.6 ? 1 : 2,
    );
    view.setShadow(distance < 34);
    // Far bodies animate at half or quarter rate; nobody can tell from there.
    if (distance > 45) return this.frame % 4 !== 0;
    return distance > 24 && this.frame % 2 !== 0;
  }

  update(
    client: GameClient,
    dt: number,
    eye: THREE.Vector3,
    cameraDistance: number,
    frustum: THREE.Frustum,
  ): void {
    this.frame += 1;
    this.clock += dt;
    this.labels.length = 0;
    this.walkers.length = 0;
    this.talkers.length = 0;
    if (!this.kit) return;
    this.fresh = 0;
    this.blobs?.begin();
    const store = useGameStore.getState();
    this.updateSelf(client, dt, store, eye, cameraDistance);
    this.updatePlayers(client, dt, store, eye);
    this.updateNpcs(client, dt, store, eye, frustum);
    this.updateDrivers(client, dt, eye);
    this.blobs?.end();
  }

  private updateSelf(
    client: GameClient,
    dt: number,
    store: GameStore,
    eye: THREE.Vector3,
    cameraDistance: number,
  ): void {
    if (!store.self) return;
    if (!this.self) {
      this.self = new CharacterView(store.self.appearance, this.kit!, this.shadows !== 'off');
      this.group.add(this.self.group);
    }
    this.self.setLook(store.self.appearance);
    const [x, y, z] = client.position;
    const own = client.ride && client.kindOf(client.ride.vehicle);
    const pose = this.boarding.show(
      'self',
      { x, y, z, facing: client.facing, clip: selfClip(client, store.seated), speed: client.speed },
      own ? { index: client.ride!.vehicle, kind: own, seat: client.ride!.seat } : null,
      (index) => client.vehicleNow(index),
      dt,
    );
    const { clip } = pose;
    this.reactions.see('self', clip, x, y, z, this.clock);
    this.self.update(
      {
        ...pose,
        ...(this.wet && (clip === 'walking' || clip === 'idle')
          ? { umbrella: hashString(`umbrella:${store.self.id}`) }
          : {}),
        mouth: store.talking ? client.mouthOf() : null,
        ...(store.photo?.selfie
          ? { selfie: true, watch: [eye.x, eye.y, eye.z] as const, feeling: FRIENDLY }
          : {}),
        ball: this.ballOf(client, client.holding),
        ...(client.ride
          ? {
              crank: this.crankAt(client, x, z),
              car: isCar(client.kindOf(client.ride.vehicle)),
            }
          : this.boarding.moving('self')
            ? {}
            : { ground: (gx: number, gz: number) => client.collision.groundHeight(gx, gz, y) }),
      },
      dt,
    );
    // A blocked camera ends up inside the head; better to see the room than the inside of a hat.
    this.self.group.visible = cameraDistance > 1.05;
    if (this.self.group.visible && !client.ride)
      this.blobs?.add(x, client.collision.groundHeight(x, z, y), z);
    if (client.bubble && client.bubble.until < performance.now()) client.bubble = null;
    if (client.bubble)
      this.labels.push({
        key: 'self',
        x,
        y: y + (store.seated || client.ride ? 1.55 : 1.95),
        z,
        name: '',
        tone: 'self',
        bubble: client.bubble.text,
        opacity: 1,
      });
  }

  /** Every vehicle near enough to be drawn, with its place now. */
  private *rides(client: GameClient): Generator<{
    index: number;
    kind: VehicleKind;
    at: { x: number; y: number; z: number; yaw: number };
  }> {
    if (!isOutdoors(client.zone)) return;
    for (const index of client.vehicles.keys()) {
      const kind = client.kindOf(index);
      const at = client.vehicleNow(index);
      if (kind && at) yield { index, kind, at };
    }
  }

  /** The ball somebody carries, as the arms need to know it. */
  private ballOf(
    client: GameClient,
    index: number | null,
  ): readonly [number, number, number, number] | null {
    if (index === null) return null;
    const kind = ballsIn(client.zone)[index]?.kind;
    const at = client.looseAt(index);
    return at && kind ? [at.x, at.y, at.z, BALLS[kind].radius] : null;
  }

  private updatePlayers(
    client: GameClient,
    dt: number,
    store: GameStore,
    eye: THREE.Vector3,
  ): void {
    const friends = new Set(store.friends?.friends.map((friend) => friend.id));
    for (const [id, view] of this.players) {
      const remote = client.remotes.get(id);
      if (remote && client.isPresent(remote)) continue;
      view.dispose();
      this.players.delete(id);
      this.boarding.forget(id);
    }
    for (const [id, remote] of client.remotes) {
      if (!client.isPresent(remote)) continue;
      const sent = remote.motion.sample(client.remoteTime);
      if (!sent) continue;
      const { animation } = sent;
      const sits = animation.startsWith('sit') || RIDING.has(animation);
      const at = this.boarding.show(
        id,
        { ...sent, clip: animation },
        sits ? seatAt(this.rides(client), sent.x, sent.y, sent.z) : null,
        (index) => client.vehicleNow(index),
        dt,
      );
      let view = this.players.get(id);
      if (!view) {
        const met = this.meet(remote.info.appearance, remote.info.entity * 0.37);
        if (!met) continue;
        view = met;
        this.players.set(id, view);
      }
      view.setLook(remote.info.appearance);
      view.group.visible = this.shows(at.y);
      if (!view.group.visible) continue;
      this.reactions.see(id, at.clip, at.x, at.y, at.z, this.clock);
      const distance = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
      const skip = this.lod(view, distance);
      const { y } = at;
      if (distance < STEPS_HEARD + 8 && (at.clip === 'walking' || at.clip === 'running'))
        this.walkers.push({ id, x: at.x, y, z: at.z, speed: at.clip === 'running' ? 5 : 1.8 });
      view.update(
        {
          ...at,
          car: inCar(client, at.clip, at.x, at.z),
          mouth: store.speakers[id] ? client.mouthOf(id) : null,
          ball: distance < 40 ? this.ballOf(client, client.heldNear(at.x, at.y, at.z)) : null,
          ...(this.wet && (at.clip === 'walking' || at.clip === 'idle')
            ? { umbrella: hashString(`umbrella:${id}`) }
            : {}),
          ...(at.clip === 'cycling' ? { crank: this.crankAt(client, at.x, at.z) } : {}),
          ...(distance < 14 && !RIDING.has(at.clip) && !this.boarding.moving(id)
            ? { ground: (gx: number, gz: number) => client.collision.groundHeight(gx, gz, y) }
            : {}),
        },
        dt,
        skip,
      );
      this.blobs?.add(at.x, client.collision.groundHeight(at.x, at.z, at.y), at.z);
      if (remote.bubble && remote.bubble.until < performance.now()) remote.bubble = null;
      if (distance > 46 || (!store.settings.showNameplates && !remote.bubble)) continue;
      this.labels.push({
        key: id,
        x: at.x,
        y: at.y + (at.clip.startsWith('sit') ? 1.6 : 1.98),
        z: at.z,
        name: store.settings.showNameplates ? remote.info.name : '',
        tone: remote.info.staff ? 'staff' : friends.has(id) ? 'friend' : 'player',
        ...(remote.info.staff ? { badge: 'Staff' } : {}),
        ...(remote.bubble ? { bubble: remote.bubble.text } : {}),
        speaking: Boolean(store.speakers[id]),
        opacity: Math.min(1, (46 - distance) / 12),
      });
    }
  }

  private pickCrowd(client: GameClient, limit: number): Npc[] {
    const [x, , z] = client.position;
    const near: { npc: Npc; distance: number }[] = [];
    const campus = campusOf(client.zone);
    for (const npc of getNpcs()) {
      if (npc.campus !== campus) continue;
      const pose = client.npcPoseNow(npc);
      if (pose?.zone !== client.zone || !this.shows(pose.y)) continue;
      const distance = Math.hypot(pose.x - x, pose.z - z);
      if (npc.named || distance < CROWD_RANGE)
        near.push({ npc, distance: npc.named ? -1 : distance });
    }
    near.sort((a, b) => a.distance - b.distance);
    const named = near.filter((entry) => entry.npc.named).length;
    return near.slice(0, named + limit).map((entry) => entry.npc);
  }

  private updateNpcs(
    client: GameClient,
    dt: number,
    store: GameStore,
    eye: THREE.Vector3,
    frustum: THREE.Frustum,
  ): void {
    this.crowdTimer -= dt;
    if (this.crowdTimer <= 0) {
      this.crowdTimer = 0.5;
      this.crowd = this.pickCrowd(client, CROWD[store.settings.crowdDensity]);
    }
    const keep = new Set<string>();
    const [px, , pz] = client.position;
    const sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
    for (const npc of this.crowd) {
      const pose = client.npcPoseNow(npc);
      if (!pose || pose.zone !== client.zone || !this.shows(pose.y)) continue;
      keep.add(npc.id);
      let entry = this.npcs.get(npc.id);
      if (!entry) {
        const view = this.meet(lookOn(npc, client.now()), (this.npcs.size * 0.73) % 5);
        if (!view) continue;
        entry = {
          view,
          x: pose.x,
          z: pose.z,
          facing: pose.facing,
          speed: npc.walkSpeed,
          dodge: 0,
          lane: 0,
          seed: hashString(npc.id),
        };
        this.npcs.set(npc.id, entry);
      }
      const moved = Math.hypot(pose.x - entry.x, pose.z - entry.z);
      if (dt > 0) entry.speed = lerp(entry.speed, Math.min(6, moved / dt), damp(8, dt));
      entry.x = pose.x;
      entry.z = pose.z;
      const talking = store.dialogue?.npc === npc.id;
      const busy = talking || client.duet?.npc === npc.id || pose.activity === 'sleeping';
      const reaction = busy
        ? null
        : this.reactions.answer(entry.seed, pose.x, pose.y, pose.z, this.clock);
      const answer = pose.motion === 'stand' ? reaction?.clip : undefined;
      const wanted =
        (talking || client.duet?.npc === npc.id) && pose.motion !== 'sit'
          ? Math.atan2(-(px - pose.x), -(pz - pose.z))
          : answer && reaction
            ? Math.atan2(-(reaction.toward[0] - pose.x), -(reaction.toward[2] - pose.z))
            : pose.facing;
      entry.facing = lerpAngle(entry.facing, wanted, damp(9, dt));
      // People on a path lean around the player rather than walking through them.
      const dx = pose.x - px;
      const dz = pose.z - pz;
      const gap = Math.hypot(dx, dz);
      const blocked = pose.motion === 'walk' && gap < 1 && !talking;
      entry.dodge = lerp(entry.dodge, blocked ? 0.75 - gap * 0.4 : 0, damp(5, dt));
      const side = Math.sign(dx * Math.cos(entry.facing) - dz * Math.sin(entry.facing)) || 1;
      const lane = pose.motion === 'walk' && entry.speed > 0.7 ? laneOf(npc, entry.seed) : 0;
      // There is less room between the shelves than on a path.
      entry.lane = lerp(entry.lane, isOutdoors(pose.zone) ? lane : lane * 0.4, damp(3, dt));
      const aside = entry.dodge * side + entry.lane;
      const x = pose.x + Math.cos(entry.facing) * aside;
      const z = pose.z - Math.sin(entry.facing) * aside;
      const distance = Math.hypot(x - eye.x, pose.y - eye.y, z - eye.z);
      sphere.center.set(x, pose.y + 0.95, z);
      const offscreen = !frustum.intersectsSphere(sphere);
      const skip = this.lod(entry.view, distance) || offscreen;
      if (pose.motion === 'walk' && gap < STEPS_HEARD)
        this.walkers.push({ id: npc.id, x, y: pose.y, z, speed: entry.speed });
      const clip =
        client.duet?.npc === npc.id
          ? client.duet.kind
          : talking
            ? pose.motion === 'sit'
              ? 'sit-talk'
              : 'talk'
            : (answer ?? npcClip(pose, entry.seed));
      if (gap < TALK_HEARD && (clip === 'talk' || clip === 'sit-talk' || clip === 'call'))
        this.talkers.push({
          id: npc.id,
          seed: entry.seed,
          x,
          y: pose.y + (clip === 'sit-talk' ? 1.15 : 1.55),
          z,
        });
      entry.view.update(
        {
          x,
          y: pose.y,
          z,
          facing: entry.facing,
          clip: clip === 'walking' && entry.speed > 3 ? 'running' : clip,
          speed: entry.speed,
          ...this.umbrella(clip, npc.id),
          ...(distance < 14
            ? { ground: (gx: number, gz: number) => client.collision.groundHeight(gx, gz, pose.y) }
            : {}),
          // People notice whoever comes close, and hold their eye while talking.
          ...(gap < (talking ? 6 : 2.6) && pose.activity !== 'sleeping'
            ? { watch: [px, client.position[1] + 1.6, pz] as const, feeling: FRIENDLY }
            : reaction
              ? { watch: reaction.toward, feeling: FRIENDLY }
              : this.wet || this.bright
                ? { feeling: SQUINT }
                : {}),
        },
        dt,
        skip,
      );
      if (!offscreen) this.blobs?.add(x, client.collision.groundHeight(x, z, pose.y), z);
      if (offscreen || !store.settings.showNameplates || store.phase !== 'PLAYING') continue;
      const badge = questBadge(npc, store.progress);
      const range = badge ? 34 : npc.named ? 16 : 5;
      if (distance > range) continue;
      this.labels.push({
        key: npc.id,
        x,
        y: pose.y + (pose.motion === 'sit' ? 1.6 : 1.98),
        z,
        name: npc.name,
        tone: 'npc',
        ...(badge ? { badge } : {}),
        opacity: Math.min(1, (range - distance) / 3),
      });
    }
    for (const [id, entry] of this.npcs) {
      if (keep.has(id)) continue;
      entry.view.dispose();
      this.npcs.delete(id);
    }
  }

  dispose(): void {
    this.clearZone();
    this.self?.dispose();
    this.self = null;
  }
}
