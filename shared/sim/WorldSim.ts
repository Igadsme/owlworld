import type { Appearance } from '../core/appearance';
import { requiredItems } from '../core/appearance';
import type { CollisionWorld } from '../core/collision';
import {
  createCharacterState,
  IDLE_INPUT,
  MOVEMENT,
  recoverCharacter,
  stepCharacter,
  TICK_RATE,
  TICK_SECONDS,
  type CharacterInput,
  type CharacterState,
} from '../core/controller';
import { distance2d, hashString } from '../core/math';
import type { Vec3 } from '../core/movement';
import { DAY_MS, HOUR_MS, worldTime } from '../env/clock';
import { lessonsOn } from '../env/calendar';
import { activeEvents, clubKey, isClub } from '../env/events';
import {
  CLASS_SECONDS,
  CLASSES_NEEDED,
  COURSES,
  courseKey,
  enrolledIn,
  getCourse,
  MAX_COURSES,
} from '../activities/classes';
import {
  MINIGAME_NAMES,
  playMinigame,
  startMinigame,
  type MinigameState,
} from '../activities/minigames';
import { addItem, getItem, removeItem, type Inventory } from '../activities/items';
import { PICKUPS } from '../activities/pickups';
import {
  applyEvent,
  getQuest,
  QUEST_ITEMS,
  startQuest,
  type GameEvent,
  type Progress,
  type ProgressResult,
} from '../activities/quests';
import { type Listener, meetAgain, metKey, type Moment } from '../npc/character';
import { dialogueNode, openingMoment } from '../npc/dialogue';
import { getNpc, getNpcs } from '../npc/npcs';
import { npcPose, type NpcPose } from '../npc/routine';
import {
  BALL_ENTITY,
  LOOSE_BALLS,
  encodeSnapshot,
  type AnimationName,
  type Duet,
  type Emote,
  type EntitySnapshot,
  type VehicleSnapshot,
} from '../protocol/binary';
import {
  PHOTO_WAIT_MS,
  type ClientMessage,
  type Gathering,
  type GatheringKind,
  type PublicPlayer,
  type ServerMessage,
} from '../protocol/messages';
import { campusExit, campusOf, getCampus, isOutdoors, placeAt } from '../world/campus';
import { getInterior } from '../world/interiors';
import { floorAt } from '../nav/route';
import { insideRing } from '../world/polygon';
import type { CampusId, Interactable, MinigameId, ZoneId } from '../world/types';
import { createCollision, getInteractable, getZone, isZoneId, ZONE_IDS } from '../world/zones';
import { besideVehicles, stepDrive } from '../traffic/drive';
import { Traffic, type Walker } from '../traffic/Traffic';
import { isCar, VEHICLES } from '../traffic/kinds';
import { Ball, BALL_CAMPUS } from './Ball';
import { BALL_REACH, ballsIn, hoopsIn, LooseBall, targetHoop, type Body } from './LooseBalls';
import { Gatherings } from './Gatherings';

export const SNAPSHOT_EVERY = 2;
export const VIEW_DISTANCE = 95;
export const MAX_VISIBLE = 60;
/** Vehicles are bigger than people and faster, so they are sent from further away. */
export const VEHICLE_VIEW = 240;
const MAX_VEHICLES = 26;
const HORN_TICKS = 0.8 * TICK_RATE;
/** Between picking a ball up and throwing it, and the other way round. */
const BALL_TICKS = 0.3 * TICK_RATE;

const bodyOf = ({ id, state }: SimPlayer): Body => ({
  id,
  x: state.position[0],
  y: state.position[1],
  z: state.position[2],
  vx: state.velocity[0],
  vz: state.velocity[2],
  facing: state.facing,
});
const MAX_QUEUED_INPUTS = 24;
const INPUT_BURST = 10;
const REACH_SLACK = 1.2;
const EMOTE_TICKS: Record<Emote, number> = {
  wave: 2.4 * TICK_RATE,
  dance: 12 * TICK_RATE,
  cheer: 2.6 * TICK_RATE,
  clap: 3 * TICK_RATE,
  laugh: 2.6 * TICK_RATE,
  point: 2 * TICK_RATE,
  shrug: 1.8 * TICK_RATE,
  eat: 3 * TICK_RATE,
  /** Until they move or do something else, or for a minute. */
  phone: 60 * TICK_RATE,
};
const DUET_TICKS: Record<Duet, number> = {
  handshake: 2.6 * TICK_RATE,
  'high-five': 1.5 * TICK_RATE,
  'fist-bump': 1.6 * TICK_RATE,
  hug: 2.8 * TICK_RATE,
};
/** Metres between two people while they do it. */
export const DUET_GAP: Record<Duet, number> = {
  handshake: 0.86,
  'high-five': 0.82,
  'fist-bump': 1.02,
  hug: 0.4,
};
const DUET_REACH = 3;
const OFFER_TICKS = 12 * TICK_RATE;
const PHOTO_REACH = 12;
/** Metres a second at which people step off a vehicle. */
const SLOW_ENOUGH = 2.5;
const PHOTO_TICKS = 6 * TICK_RATE;
/** Seconds somebody stays before an event or a gathering thanks them. */
const STAY_SECONDS = 20;
const GATHERING_REWARD = 10;
const CLASS_REWARD = 15;
const COURSE_REWARD = 60;
/** NPCs are excluded from seats they will need within this long. */
const SEAT_NOTICE_MS = HOUR_MS * 0.5;

export interface PlayerSave {
  zone: string;
  position: Vec3;
  facing: number;
}

export interface JoinRequest {
  id: string;
  name: string;
  appearance: Appearance;
  guest: boolean;
  staff: boolean;
  progress: Progress;
  inventory: Inventory;
  save?: PlayerSave | null;
  /** Campus picked on the start screen. A saved spot on the other campus is left behind. */
  campus?: CampusId;
}

export interface SimPlayer extends PublicPlayer {
  zone: ZoneId;
  state: CharacterState;
  progress: Progress;
  inventory: Inventory;
  seat: string | null;
  /** Vehicle and seat in it, on the campus of the player's zone. */
  ride: { vehicle: number; seat: number } | null;
  epoch: number;
  ack: number;
}

interface PlayerRecord extends SimPlayer {
  queue: { seq: number; input: CharacterInput }[];
  budget: number;
  idleTicks: number;
  emote: Emote | Duet | null;
  emoteUntil: number;
  seatTicks: number;
  talk: { npc: string; node: string } | null;
  minigame: { game: MinigameId; state: MinigameState } | null;
  attending: Record<string, number>;
  lastPlace: string | null;
  waved: Map<string, number>;
  lastSpot: { x: number; z: number };
  hornAt: number;
  ballAt: number;
  /** Until then they get off as soon as the vehicle is slow enough. */
  leavingUntil: number;
  /** A gesture this player is waiting for somebody to answer. */
  offer: { to: string; kind: Duet; until: number } | null;
  offeredAt: number;
  photoAt: number;
}

export interface SimHooks {
  send: (playerId: string, message: ServerMessage) => void;
  sendBinary: (playerId: string, frame: ArrayBuffer) => void;
  /** Progress, inventory, or appearance changed and should be saved soon. */
  dirty?: (player: SimPlayer) => void;
  /** Append-only history for the activity log. */
  activity?: (player: SimPlayer, kind: string, ref: string) => void;
  /** True when two players must not see or reach each other. */
  hidden?: (a: string, b: string) => boolean;
  /** True when two players are in the same group. */
  grouped?: (a: string, b: string) => boolean;
  /**
   * May have somebody's first words written afresh, in good time or not at all. The game says its
   * own line whenever this is missing or answers null.
   */
  line?: (moment: Moment) => Promise<string | null>;
}

/**
 * One authoritative world instance. It owns movement, zones, doors, seats, quests, minigames, and
 * the ball. It has no I/O of its own, so the server, offline mode, and tests all run this class.
 */
export class WorldSim {
  private readonly players = new Map<string, PlayerRecord>();
  private readonly collisions = new Map<ZoneId, CollisionWorld>();
  private readonly doors = new Map<string, { zone: ZoneId; closeAt: number }>();
  private readonly seats = new Map<string, string>();
  private readonly ball = new Ball();
  private readonly loose = new Map<ZoneId, LooseBall[]>();
  private readonly traffic = new Map<CampusId, Traffic>();
  /** Pedestrians who are not players, refreshed twice a second for the drivers to watch. */
  private readonly strollers = new Map<CampusId, Walker[]>();
  /** Where the people of the campus are, worked out once for each moment somebody asks about. */
  private crowd = { at: NaN, zones: new Map<ZoneId, { id: string; pose: NpcPose }[]>() };
  private readonly gatherings = new Gatherings();
  private nextEntity = 1;
  private lastTouch: string | null = null;
  tick = 0;

  constructor(
    private readonly hooks: SimHooks,
    private readonly clock: () => number = Date.now,
  ) {}

  get population(): number {
    return this.players.size;
  }

  list(): SimPlayer[] {
    return [...this.players.values()];
  }

  get(id: string): SimPlayer | undefined {
    return this.players.get(id);
  }

  private collision(zone: ZoneId): CollisionWorld {
    let world = this.collisions.get(zone);
    if (!world) {
      world = createCollision(zone);
      this.collisions.set(zone, world);
    }
    return world;
  }

  trafficOf(campus: CampusId): Traffic {
    let traffic = this.traffic.get(campus);
    if (!traffic) {
      traffic = new Traffic(campus);
      this.traffic.set(campus, traffic);
    }
    return traffic;
  }

  openDoors(zone: ZoneId): string[] {
    return [...this.doors].filter(([, door]) => door.zone === zone).map(([id]) => id);
  }

  join(request: JoinRequest): SimPlayer {
    this.leave(request.id);
    const placed = this.placement(request.save, request.campus);
    const player: PlayerRecord = {
      entity: this.allocateEntity(),
      id: request.id,
      name: request.name,
      appearance: request.appearance,
      guest: request.guest,
      staff: request.staff,
      progress: request.progress,
      inventory: request.inventory,
      zone: placed.zone,
      state: placed.state,
      seat: null,
      ride: null,
      epoch: 0,
      ack: 0,
      queue: [],
      budget: INPUT_BURST,
      idleTicks: 0,
      emote: null,
      emoteUntil: 0,
      seatTicks: 0,
      talk: null,
      minigame: null,
      attending: {},
      lastPlace: null,
      waved: new Map(),
      lastSpot: { x: placed.state.position[0], z: placed.state.position[2] },
      hornAt: -Infinity,
      ballAt: -Infinity,
      leavingUntil: -Infinity,
      offer: null,
      offeredAt: -Infinity,
      photoAt: -Infinity,
    };
    for (const other of this.players.values())
      if (!this.isHidden(other.id, player.id))
        this.hooks.send(other.id, { t: 'player-join', player: publicView(player) });
    this.players.set(player.id, player);
    return player;
  }

  private allocateEntity(): number {
    const used = new Set([...this.players.values()].map((player) => player.entity));
    do this.nextEntity = (this.nextEntity % (LOOSE_BALLS - 1)) + 1;
    while (used.has(this.nextEntity));
    return this.nextEntity;
  }

  /** Restores a saved position only if it is still a legal place to stand. */
  private placement(
    save?: PlayerSave | null,
    choice?: CampusId,
  ): { zone: ZoneId; state: CharacterState } {
    if (save && isZoneId(save.zone) && (!choice || campusOf(save.zone) === choice)) {
      const zone = getZone(save.zone);
      const [x, y, z] = save.position;
      const { bounds } = zone;
      const inside =
        [x, y, z].every(Number.isFinite) &&
        x > bounds.minX &&
        x < bounds.maxX &&
        z > bounds.minZ &&
        z < bounds.maxZ &&
        y >= -1 &&
        y < 80;
      if (inside) {
        const collision = this.collision(save.zone);
        const ground = collision.groundHeight(x, z, y + 0.1, MOVEMENT.radius * 0.5);
        // Inside, the outline has no far side to be pushed back from.
        const housed = isOutdoors(save.zone) || insideRing(getInterior(save.zone).ring, x, z);
        if (housed && !collision.overlaps(x, ground, z, MOVEMENT.radius, MOVEMENT.height))
          return { zone: save.zone, state: createCharacterState([x, ground, z], save.facing) };
      }
    }
    const campus = getZone(choice ?? 'kennesaw');
    // Spread arrivals over the plaza so newcomers do not stack on one point.
    const slot = this.players.size % 9;
    const x = campus.spawn[0] + ((slot % 3) - 1) * 1.2;
    const z = campus.spawn[2] + (Math.floor(slot / 3) - 1) * 1.2;
    return {
      zone: campus.id,
      state: createCharacterState(
        [x, getCampus(campus.campus).height(x, z), z],
        campus.spawnFacing,
      ),
    };
  }

  /** Players visible to `id`, for the welcome message. */
  roster(id: string): PublicPlayer[] {
    return [...this.players.values()]
      .filter((other) => other.id !== id && !this.isHidden(id, other.id))
      .map(publicView);
  }

  leave(id: string): SimPlayer | null {
    const player = this.players.get(id);
    if (!player) return null;
    this.releaseSeat(player);
    this.releaseRide(player);
    this.dropBall(player);
    this.players.delete(id);
    for (const other of this.players.values()) this.hooks.send(other.id, { t: 'player-leave', id });
    if (this.gatherings.end(id, this.clock())) this.tellGatherings();
    return player;
  }

  /** Re-evaluates visibility after a block or unblock. */
  refreshVisibility(a: string, b: string): void {
    const first = this.players.get(a);
    const second = this.players.get(b);
    if (!first || !second) return;
    const hidden = this.isHidden(a, b);
    for (const [viewer, target] of [
      [first, second],
      [second, first],
    ])
      this.hooks.send(
        viewer.id,
        hidden
          ? { t: 'player-leave', id: target.id }
          : { t: 'player-join', player: publicView(target) },
      );
    if (this.gatherings.size > 0) this.tellGatherings();
  }

  private isHidden(a: string, b: string): boolean {
    return this.hooks.hidden?.(a, b) ?? false;
  }

  distanceBetween(a: string, b: string): number {
    const first = this.players.get(a);
    const second = this.players.get(b);
    if (!first || !second || first.zone !== second.zone) return Infinity;
    const [ax, ay, az] = first.state.position;
    const [bx, by, bz] = second.state.position;
    // Floors muffle sound: vertical separation counts double.
    return Math.sqrt((ax - bx) ** 2 + ((ay - by) * 2) ** 2 + (az - bz) ** 2);
  }

  /** Queues inputs. Stale or duplicate sequence numbers and floods are dropped. */
  receiveInputs(id: string, firstSeq: number, inputs: readonly CharacterInput[]): void {
    const player = this.players.get(id);
    if (!player) return;
    const newest = player.queue.length > 0 ? player.queue[player.queue.length - 1].seq : player.ack;
    inputs.forEach((input, i) => {
      const seq = firstSeq + i;
      if (seq <= newest || seq > newest + 600) return;
      if (player.queue.length >= MAX_QUEUED_INPUTS) player.queue.shift();
      player.queue.push({ seq, input });
    });
  }

  step(): void {
    this.tick += 1;
    const now = this.clock();
    for (const player of this.players.values()) this.stepPlayer(player);
    this.stepBall();
    this.stepLooseBalls();
    if (this.tick % SNAPSHOT_EVERY === 0) this.stepTraffic(now);
    if (this.tick % 15 === 0) this.stepDoors(now);
    if (this.tick % 15 === 0)
      for (const player of this.players.values()) this.stepPresence(player, now);
    if (this.tick % 60 === 0) this.stepGatherings(now);
    if (this.tick % SNAPSHOT_EVERY === 0)
      for (const player of this.players.values())
        this.hooks.sendBinary(player.id, this.snapshotFor(player, now));
  }

  private stepPlayer(player: PlayerRecord): void {
    // One input is earned per tick, so sending faster than real time gains nothing.
    player.budget = Math.min(INPUT_BURST, player.budget + 1);
    if (player.queue.length === 0) {
      player.idleTicks += 1;
      // A silent client still falls; otherwise dropping packets mid-jump would mean flying.
      if (
        player.idleTicks > 8 &&
        !player.seat &&
        (player.ride ? player.ride.seat === 0 : true) &&
        (!player.state.grounded || isMoving(player.state))
      )
        this.applyInput(player, IDLE_INPUT);
      return;
    }
    player.idleTicks = 0;
    while (player.queue.length > 0 && player.budget >= 1) {
      const next = player.queue.shift();
      if (!next) break;
      player.budget -= 1;
      player.ack = next.seq;
      if (!player.seat) this.applyInput(player, next.input);
    }
  }

  private applyInput(player: PlayerRecord, input: CharacterInput): void {
    const zone = getZone(player.zone);
    const world = this.collision(player.zone);
    if (player.ride) return this.drive(player, input, world);
    let next = stepCharacter(player.state, input, world);
    if (isOutdoors(player.zone))
      next = besideVehicles(next, this.trafficOf(player.zone).moving, world, MOVEMENT.radius);
    player.state = recoverCharacter(next, zone.spawn);
    if (player.emote && (input.x !== 0 || input.z !== 0 || input.jump)) player.emote = null;
  }

  /** Only the driver's keys do anything. Passengers go where the vehicle goes. */
  private drive(player: PlayerRecord, input: CharacterInput, world: CollisionWorld): void {
    if (player.ride?.seat !== 0 || !isOutdoors(player.zone)) return;
    const traffic = this.trafficOf(player.zone);
    const it = traffic.get(player.ride.vehicle);
    if (!it || it.kind === 'shuttle') return;
    if (this.tick < player.leavingUntil && Math.abs(it.speed) <= SLOW_ENOUGH)
      return this.alight(player);
    player.state = stepDrive(player.state, input, world, it.kind, player.zone, it.cap);
    const [x, y, z] = player.state.position;
    const { facing, velocity } = player.state;
    const speed = -(velocity[0] * Math.sin(facing) + velocity[2] * Math.cos(facing));
    traffic.steer(it, { x, y, z, yaw: facing, speed, wheel: velocity[1] });
  }

  private stepTraffic(now: number): void {
    const campuses = new Set([...this.players.values()].map((player) => campusOf(player.zone)));
    for (const campus of campuses) {
      const traffic = this.trafficOf(campus);
      if (this.tick % 14 === 0 || !this.strollers.has(campus))
        this.strollers.set(
          campus,
          this.crowdIn(campus, now).map(({ pose: { x, y, z } }) => ({ x, y, z })),
        );
      const people = [...(this.strollers.get(campus) ?? [])];
      for (const player of this.players.values()) {
        if (player.zone !== campus || player.ride) continue;
        const [x, y, z] = player.state.position;
        people.push({ x, y, z });
      }
      traffic.step(SNAPSHOT_EVERY * TICK_SECONDS, now, people);
      for (const player of this.players.values()) {
        if (!player.ride || player.zone !== campus) continue;
        const it = traffic.get(player.ride.vehicle);
        if (!it || (player.ride.seat === 0 && it.kind !== 'shuttle')) continue;
        const spot = traffic.seatOf(it, player.ride.seat);
        player.state = {
          ...createCharacterState([spot.x, spot.y, spot.z], spot.facing),
          velocity: [0, 0, 0],
        };
      }
    }
  }

  /** A driver stands for the middle of the car; others see them on their seat. */
  private driverSeat(player: PlayerRecord): { x: number; y: number; z: number } | null {
    if (player.ride?.seat !== 0) return null;
    const traffic = this.trafficOf(campusOf(player.zone));
    const it = traffic.get(player.ride.vehicle);
    return it && it.kind !== 'shuttle' ? traffic.seatOf(it, 0) : null;
  }

  private board(player: PlayerRecord, index: number): void {
    if (player.ride || !isOutdoors(player.zone)) return;
    const traffic = this.trafficOf(player.zone);
    const it = traffic.get(index);
    const [x, y, z] = player.state.position;
    if (!it || !traffic.canBoard(it, x, y, z)) return;
    // A blocked player must not end up in the same car.
    if (it.riders.some((rider) => rider !== null && this.isHidden(rider, player.id))) return;
    if (player.seat) this.stand(player);
    const seat = traffic.board(it, player.id);
    if (seat < 0) return;
    player.talk = null;
    player.emote = null;
    player.ride = { vehicle: index, seat };
    if (seat === 0 && it.kind !== 'shuttle') this.teleport(player, [it.x, it.y, it.z], it.yaw);
    else {
      const spot = traffic.seatOf(it, seat);
      this.teleport(player, [spot.x, spot.y, spot.z], spot.facing);
    }
    this.emit(player, { type: 'ride', kind: it.kind });
  }

  /** Steps out beside the vehicle, on whichever side is free. */
  private alight(player: PlayerRecord): void {
    if (!player.ride || !isOutdoors(player.zone)) return;
    const traffic = this.trafficOf(player.zone);
    const it = traffic.get(player.ride.vehicle);
    if (!it) return;
    if (it.kind === 'shuttle' ? !it.doors : Math.abs(it.speed) > SLOW_ENOUGH) {
      // Braking already is as good as standing.
      if (it.kind !== 'shuttle') player.leavingUntil = this.tick + TICK_RATE;
      const stop = traffic.nextStop(it);
      this.hooks.send(player.id, {
        t: 'toast',
        kind: 'info',
        title: stop ? `Next stop: ${stop.name}` : 'Still moving',
        body: stop ? 'You can get off when the doors open.' : 'Slow down before you get out.',
      });
      return;
    }
    const collision = this.collision(player.zone);
    const { length, width } = VEHICLES[it.kind];
    const spots: [number, number][] =
      it.kind === 'shuttle'
        ? traffic.doorsOf(it).map((door): [number, number] => [door.x, door.z])
        : [];
    const beside = (right: number, forward: number): void => {
      spots.push([
        it.x + Math.cos(it.yaw) * right - Math.sin(it.yaw) * forward,
        it.z - Math.sin(it.yaw) * right - Math.cos(it.yaw) * forward,
      ]);
    };
    const out = width / 2 + 0.6;
    // Drivers get out on the left, everyone else on the right.
    const side = player.ride.seat % 2 === 0 ? -1 : 1;
    // Beside their own door first.
    const own = isCar(it.kind) ? VEHICLES[it.kind].seats[player.ride.seat].forward : 0;
    for (const forward of [own, own + 0.9, own - 0.9]) {
      beside(side * out, forward);
      beside(-side * out, forward);
    }
    beside(0, -length / 2 - 0.7);
    beside(0, length / 2 + 0.7);
    const { facing } = player.state;
    player.leavingUntil = -Infinity;
    this.releaseRide(player);
    for (const [x, z] of spots) {
      const y = collision.groundHeight(x, z, it.y, MOVEMENT.radius * 0.5);
      if (collision.overlaps(x, y, z, MOVEMENT.radius, MOVEMENT.height)) continue;
      return this.teleport(player, [x, y, z], facing);
    }
    this.respawn(player);
  }

  private releaseRide(player: PlayerRecord): void {
    if (!player.ride) return;
    const traffic = this.trafficOf(campusOf(player.zone));
    const it = traffic.get(player.ride.vehicle);
    if (it) traffic.leave(it, player.id);
    player.ride = null;
  }

  private horn(player: PlayerRecord): void {
    if (player.ride?.seat !== 0 || !isOutdoors(player.zone)) return;
    const it = this.trafficOf(player.zone).get(player.ride.vehicle);
    if (!it || it.kind === 'shuttle' || this.tick - player.hornAt < HORN_TICKS) return;
    player.hornAt = this.tick;
    for (const other of this.players.values())
      if (
        other.zone === player.zone &&
        distance2d(other.state.position[0], other.state.position[2], it.x, it.z) < VIEW_DISTANCE &&
        !this.isHidden(other.id, player.id)
      )
        this.hooks.send(other.id, { t: 'horn', vehicle: it.vehicle.index });
  }

  private stepBall(): void {
    const kickers = [...this.players.values()].filter(
      (player) => player.zone === BALL_CAMPUS && !player.ride,
    );
    const touched = this.ball.step(
      kickers.map((player) => ({
        id: player.id,
        x: player.state.position[0],
        y: player.state.position[1],
        z: player.state.position[2],
        vx: player.state.velocity[0],
        vz: player.state.velocity[2],
      })),
    );
    if (touched) this.lastTouch = touched;
    if (this.ball.takeGoal() && this.lastTouch) {
      const scorer = this.players.get(this.lastTouch);
      if (scorer) {
        this.emit(scorer, { type: 'goal' });
        for (const player of kickers)
          if (this.ball.distanceTo(player.state.position) < 70)
            this.hooks.send(player.id, { t: 'goal', by: scorer.name });
      }
      this.lastTouch = null;
    }
  }

  /** Balls of a zone, made when somebody first comes there. */
  private looseIn(zone: ZoneId): LooseBall[] {
    let balls = this.loose.get(zone);
    if (!balls) {
      balls = ballsIn(zone).map((spec) => new LooseBall(spec));
      this.loose.set(zone, balls);
    }
    return balls;
  }

  private stepLooseBalls(): void {
    const bodies = new Map<ZoneId, Body[]>();
    for (const player of this.players.values()) {
      // Sitting down or driving off takes both hands.
      if (player.ride || player.seat) {
        this.dropBall(player);
        continue;
      }
      const list = bodies.get(player.zone) ?? [];
      list.push(bodyOf(player));
      bodies.set(player.zone, list);
    }
    // Where nobody is, the balls stay as they are.
    for (const [zone, people] of bodies)
      for (const ball of this.looseIn(zone)) {
        const scorer = ball.step(people, this.collision(zone), hoopsIn(zone), this.tick);
        const player = scorer === null ? undefined : this.players.get(scorer);
        if (!player) continue;
        this.emit(player, { type: 'basket' });
        for (const { id } of people)
          this.hooks.send(id, {
            t: 'basket',
            by: player.name,
            metres: Math.round(ball.shotFrom),
          });
      }
  }

  private heldBy(player: PlayerRecord): LooseBall | undefined {
    return this.loose.get(player.zone)?.find(({ holder }) => holder === player.id);
  }

  private dropBall(player: PlayerRecord): void {
    const held = this.heldBy(player);
    if (!held) return;
    held.drop(bodyOf(player), this.collision(player.zone));
    this.hooks.send(player.id, { t: 'holding', ball: null });
  }

  private playBall(player: PlayerRecord): void {
    if (player.ride || player.seat || this.tick - player.ballAt < BALL_TICKS) return;
    const [x, y, z] = player.state.position;
    const held = this.heldBy(player);
    if (held) {
      player.ballAt = this.tick;
      held.throwBy(
        bodyOf(player),
        targetHoop(player.zone, x, z, player.state.facing),
        this.tick,
        this.collision(player.zone),
      );
      this.hooks.send(player.id, { t: 'holding', ball: null });
      return;
    }
    let nearest: LooseBall | null = null;
    let least = BALL_REACH;
    for (const ball of this.looseIn(player.zone)) {
      const distance = distance2d(x, z, ball.x, ball.z);
      if (ball.holder !== null || distance >= least || ball.y < y - 0.6 || ball.y > y + 2.2)
        continue;
      least = distance;
      nearest = ball;
    }
    if (!nearest) return;
    player.ballAt = this.tick;
    nearest.take(player.id, this.tick);
    this.hooks.send(player.id, { t: 'holding', ball: nearest.spec.index });
  }

  private stepDoors(now: number): void {
    const occupied = new Set([...this.players.values()].map((player) => player.zone));
    for (const [id, door] of this.doors) {
      if (now < door.closeAt) continue;
      const target = getInteractable(door.zone, id);
      if (target && this.someoneNear(door.zone, target, 1.6, now)) {
        door.closeAt = now + 2000;
        continue;
      }
      this.setDoor(door.zone, id, false, now);
    }
    // NPCs open doors as they walk up to them.
    for (const zoneId of occupied) {
      if (isOutdoors(zoneId)) continue;
      for (const item of getZone(zoneId).interactables)
        if (
          item.kind === 'door' &&
          !this.doors.has(item.id) &&
          this.npcNear(zoneId, item.x, item.z, 1.8, now, true, item.y)
        )
          this.setDoor(zoneId, item.id, true, now);
    }
  }

  private crowdIn(zone: ZoneId, now: number): { id: string; pose: NpcPose }[] {
    if (this.crowd.at !== now) {
      const zones = new Map<ZoneId, { id: string; pose: NpcPose }[]>();
      for (const npc of getNpcs()) {
        const pose = npcPose(npc, now);
        if (!pose) continue;
        const there = zones.get(pose.zone);
        if (there) there.push({ id: npc.id, pose });
        else zones.set(pose.zone, [{ id: npc.id, pose }]);
      }
      this.crowd = { at: now, zones };
    }
    return this.crowd.zones.get(zone) ?? [];
  }

  private npcNear(
    zone: ZoneId,
    x: number,
    z: number,
    radius: number,
    now: number,
    walking: boolean,
    y?: number,
  ): boolean {
    return this.crowdIn(zone, now).some(
      ({ pose }) =>
        (!walking || pose.motion === 'walk') &&
        (y === undefined || Math.abs(pose.y - y) < 2) &&
        distance2d(pose.x, pose.z, x, z) < radius,
    );
  }

  private someoneNear(
    zone: ZoneId,
    { x, y, z }: { x: number; y: number; z: number },
    radius: number,
    now: number,
  ): boolean {
    for (const player of this.players.values())
      if (
        player.zone === zone &&
        Math.abs(player.state.position[1] - y) < 2 &&
        distance2d(player.state.position[0], player.state.position[2], x, z) < radius
      )
        return true;
    return this.npcNear(zone, x, z, radius, now, true, y);
  }

  private setDoor(zone: ZoneId, id: string, open: boolean, now: number): void {
    if (open) this.doors.set(id, { zone, closeAt: now + 9000 });
    else this.doors.delete(id);
    const { openDoors } = this.collision(zone);
    if (open) openDoors.add(id);
    else openDoors.delete(id);
    for (const player of this.players.values())
      if (player.zone === zone) this.hooks.send(player.id, { t: 'door', id, open });
  }

  /** Twice a second: discovery, event attendance, and time spent seated. */
  private stepPresence(player: PlayerRecord, now: number): void {
    const [x, y, z] = player.state.position;
    if (player.emote && this.tick >= player.emoteUntil) player.emote = null;
    if (isOutdoors(player.zone)) {
      const place = placeAt(player.zone, x, z);
      if (place && place.id !== player.lastPlace && !player.progress.places.includes(place.id)) {
        this.emit(player, { type: 'discover', place: place.id });
        this.hooks.send(player.id, {
          t: 'toast',
          kind: 'info',
          title: place.name,
          body: `New place discovered (${player.progress.places.length})`,
        });
      }
      player.lastPlace = place?.id ?? null;
    }
    for (const event of activeEvents(now)) {
      const { area, club } = event;
      const inside = area
        ? event.campus === player.zone &&
          x > area.minX &&
          x < area.maxX &&
          z > area.minZ &&
          z < area.maxZ
        : event.indoors === player.zone;
      if (!inside || !this.stayed(player, `attended:${event.id}`, STAY_SECONDS, now)) continue;
      const member = club !== undefined && player.progress.stats[clubKey(club)] !== undefined;
      const feathers = event.reward * (member ? 2 : 1);
      this.reward(player, feathers);
      this.hooks.send(player.id, {
        t: 'toast',
        kind: 'event',
        title: event.name,
        body: `Thanks for coming${member ? ', from your club' : ''}. +${feathers} feathers`,
      });
      this.emit(player, { type: 'attend', event: event.id });
    }
    this.stepClass(player, now);
    this.stepCompany(player, now);
    if (player.seat) {
      const before = Math.floor(player.seatTicks / TICK_RATE);
      player.seatTicks += 15;
      const seconds = Math.floor(player.seatTicks / TICK_RATE);
      const seat = getInteractable(player.zone, player.seat);
      if (seat && seconds !== before)
        this.emit(player, { type: 'sit', tag: seat.tag ?? 'seat', seconds });
      if (seconds === 2 && seconds !== before && this.audience(player, 3.2, now) > 0)
        this.emit(player, { type: 'company' });
    }
    if (y < -9) this.respawn(player);
  }

  /**
   * Counts time spent somewhere, half a second at a time. True once a day, when it is enough.
   * The day is kept in the player's progress, so leaving and coming back earns nothing more.
   */
  private stayed(player: PlayerRecord, key: string, needed: number, now: number): boolean {
    const { day } = worldTime(now);
    if (player.progress.stats[key] === day) return false;
    const seconds = (player.attending[key] ?? 0) + 0.5;
    player.attending[key] = seconds < needed ? seconds : 0;
    if (seconds < needed) return false;
    this.setStats(player, { [key]: day });
    return true;
  }

  private setStats(player: PlayerRecord, stats: Record<string, number>): void {
    player.progress = {
      ...player.progress,
      stats: { ...player.progress.stats, ...stats },
    };
  }

  private reward(player: PlayerRecord, feathers: number): void {
    player.progress = { ...player.progress, feathers: player.progress.feathers + feathers };
  }

  /** Sitting in a classroom of the right building while a course the player takes is on. */
  private stepClass(player: PlayerRecord, now: number): void {
    if (!player.seat || isOutdoors(player.zone)) return;
    const { hour, day } = worldTime(now);
    const course = COURSES.find(
      ({ id, zone, days, start, end }) =>
        zone === player.zone &&
        hour >= start &&
        hour < end &&
        lessonsOn(days, day) &&
        player.progress.stats[courseKey(id)] !== undefined,
    );
    if (!course) return;
    const tag = getInteractable(player.zone, player.seat)?.tag;
    if (tag !== 'classroom' && tag !== 'computer') return;
    if (!this.stayed(player, `lesson:${course.id}`, CLASS_SECONDS, now)) return;
    const times = (player.progress.stats[courseKey(course.id)] ?? 0) + 1;
    const finished = times === CLASSES_NEEDED;
    this.setStats(player, { [courseKey(course.id)]: times });
    const feathers = CLASS_REWARD + (finished ? COURSE_REWARD : 0);
    this.reward(player, feathers);
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'event',
      title: finished ? `You finished ${course.name}` : course.name,
      body: `Class ${times}${times <= CLASSES_NEEDED ? ` of ${CLASSES_NEEDED}` : ''}. +${feathers} feathers`,
    });
    this.emit(player, { type: 'lesson', course: course.id, times });
  }

  /** Thanks people for coming to a gathering, and the host for calling it once others came. */
  private stepCompany(player: PlayerRecord, now: number): void {
    const place = { zone: player.zone, position: player.state.position };
    const [there] = this.gatherings.visible(
      (item) => Gatherings.near(item, place) && this.knowsOf(player.id, item),
    );
    if (!there || there.here < 2) return;
    const hosting = there.host === player.id;
    if (!this.stayed(player, hosting ? 'hosted-day' : 'gathered-day', STAY_SECONDS, now)) return;
    this.reward(player, GATHERING_REWARD);
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'social',
      title: hosting ? 'People came' : `${there.name} is glad you came`,
      body: `+${GATHERING_REWARD} feathers`,
    });
    this.emit(player, { type: 'gather', kind: there.kind, hosting });
  }

  private knowsOf(viewer: string, { host, audience }: Gathering): boolean {
    if (host === viewer) return true;
    if (this.isHidden(host, viewer)) return false;
    return audience === 'everyone' || (this.hooks.grouped?.(host, viewer) ?? false);
  }

  /** What a player may know about, for the welcome and whenever something changes. */
  gatheringsFor(id: string): Gathering[] {
    return this.gatherings.visible((item) => this.knowsOf(id, item));
  }

  tellGatherings(): void {
    for (const { id } of this.players.values())
      this.hooks.send(id, { t: 'gatherings', list: this.gatheringsFor(id) });
  }

  private stepGatherings(now: number): void {
    if (this.gatherings.size === 0) return;
    const changed = this.gatherings.step(
      now,
      (host) => {
        const player = this.players.get(host);
        return player ? { zone: player.zone, position: player.state.position } : null;
      },
      (gathering) => {
        let here = 0;
        for (const player of this.players.values())
          if (
            this.knowsOf(player.id, gathering) &&
            Gatherings.near(gathering, { zone: player.zone, position: player.state.position })
          )
            here += 1;
        return here;
      },
    );
    if (changed) this.tellGatherings();
  }

  private gather(
    player: PlayerRecord,
    kind: GatheringKind | null,
    audience: Gathering['audience'],
    now: number,
  ): void {
    if (kind === null) {
      if (this.gatherings.end(player.id, now)) this.tellGatherings();
      return;
    }
    if (player.ride) return;
    const place = { zone: player.zone, position: player.state.position };
    if (this.gatherings.start(player, place, { kind, audience }, now)) return this.tellGatherings();
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'info',
      title: this.gatherings.of(player.id)
        ? 'You are already hosting something'
        : 'Give it a moment before the next one',
    });
  }

  /** Lets everyone close by know that a picture is about to be taken. */
  private photoCall(player: PlayerRecord, now: number): void {
    if (this.tick - player.photoAt < PHOTO_TICKS) return;
    player.photoAt = this.tick;
    for (const other of this.players.values())
      if (
        other.id !== player.id &&
        !this.isHidden(player.id, other.id) &&
        this.distanceBetween(player.id, other.id) < PHOTO_REACH
      )
        this.hooks.send(other.id, {
          t: 'photo-call',
          from: player.id,
          name: player.name,
          inMs: PHOTO_WAIT_MS,
        });
    this.emit(player, { type: 'photo', people: this.audience(player, PHOTO_REACH, now) });
  }

  private joinIn(player: PlayerRecord, what: 'class' | 'club', id: string, on: boolean): void {
    const key =
      what === 'class' ? getCourse(id) && courseKey(id) : isClub(id) ? clubKey(id) : undefined;
    if (!key) return;
    const { stats } = player.progress;
    const held = stats[key];
    if (on === (held !== undefined)) return;
    if (on) {
      const open = enrolledIn(stats).filter(
        (course) => stats[courseKey(course.id)] < CLASSES_NEEDED,
      );
      if (what === 'class' && open.length >= MAX_COURSES) {
        this.hooks.send(player.id, {
          t: 'toast',
          kind: 'warning',
          title: `${MAX_COURSES} classes at a time is plenty`,
          body: 'Finish one or drop one first.',
        });
        return;
      }
      this.setStats(player, { [key]: what === 'class' ? 0 : 1 });
      return this.emit(player, { type: 'join', what, id });
    }
    // A finished course stays on the record.
    if (what === 'class' && held >= CLASSES_NEEDED) return;
    const rest = Object.fromEntries(Object.entries(stats).filter(([name]) => name !== key));
    player.progress = { ...player.progress, stats: rest };
    this.sync(player);
  }

  /** People, real or not, within range of a player. */
  private audience(player: PlayerRecord, radius: number, now: number): number {
    const [x, , z] = player.state.position;
    let count = 0;
    for (const other of this.players.values())
      if (
        other.id !== player.id &&
        other.zone === player.zone &&
        !this.isHidden(other.id, player.id) &&
        distance2d(other.state.position[0], other.state.position[2], x, z) < radius
      )
        count += 1;
    for (const { pose } of this.crowdIn(player.zone, now))
      if (distance2d(pose.x, pose.z, x, z) < radius) count += 1;
    return count;
  }

  animationOf(player: SimPlayer): AnimationName {
    const record = this.players.get(player.id);
    if (record?.ride) {
      const kind = this.trafficOf(campusOf(record.zone)).get(record.ride.vehicle)?.kind;
      if (record.ride.seat > 0 || kind === 'shuttle') return record.emote ? 'sit-wave' : 'sitting';
      return kind === 'bike' ? 'cycling' : kind === 'scooter' ? 'scooting' : 'driving';
    }
    if (record?.seat) {
      if (!record.emote) return 'sitting';
      return record.emote === 'eat'
        ? 'sit-eat'
        : record.emote === 'phone'
          ? 'sit-phone'
          : 'sit-wave';
    }
    if (record?.emote) return record.emote;
    return player.state.movement;
  }

  private snapshotFor(player: PlayerRecord, now: number): ArrayBuffer {
    const [x, , z] = player.state.position;
    const nearby: { distance: number; entity: EntitySnapshot }[] = [];
    for (const other of this.players.values()) {
      if (other.id === player.id || other.zone !== player.zone) continue;
      const [ox, oy, oz] = other.state.position;
      const distance = distance2d(x, z, ox, oz);
      if (distance > VIEW_DISTANCE || this.isHidden(player.id, other.id)) continue;
      const seat = this.driverSeat(other);
      nearby.push({
        distance,
        entity: {
          id: other.entity,
          x: seat?.x ?? ox,
          y: seat?.y ?? oy,
          z: seat?.z ?? oz,
          facing: other.state.facing,
          animation: this.animationOf(other),
        },
      });
    }
    nearby.sort((a, b) => a.distance - b.distance);
    const entities = nearby.slice(0, MAX_VISIBLE).map((item) => item.entity);
    if (player.zone === BALL_CAMPUS && this.ball.distanceTo(player.state.position) < VIEW_DISTANCE)
      entities.push({
        id: BALL_ENTITY,
        x: this.ball.x,
        y: this.ball.y,
        z: this.ball.z,
        facing: 0,
        animation: 'idle',
      });
    for (const ball of this.loose.get(player.zone) ?? [])
      if (distance2d(x, z, ball.x, ball.z) < VIEW_DISTANCE)
        entities.push({
          id: LOOSE_BALLS + ball.spec.index,
          x: ball.x,
          y: ball.y,
          z: ball.z,
          facing: 0,
          animation: 'idle',
        });
    const { state, ride } = player;
    const vehicles: VehicleSnapshot[] = [];
    if (isOutdoors(player.zone)) {
      const near: { it: VehicleSnapshot; distance: number }[] = [];
      for (const it of this.trafficOf(player.zone).seen()) {
        const distance = distance2d(x, z, it.x, it.z);
        if (distance < VEHICLE_VIEW || it.index === ride?.vehicle) near.push({ it, distance });
      }
      near.sort((a, b) => a.distance - b.distance);
      for (const { it } of near.slice(0, MAX_VEHICLES)) vehicles.push(it);
    }
    return encodeSnapshot({
      serverTime: now,
      ack: player.ack,
      self: {
        position: state.position,
        velocity: state.velocity,
        facing: state.facing,
        grounded: state.grounded,
        jumpWasDown: state.jumpWasDown,
        movement: state.movement,
        animation: this.animationOf(player),
        epoch: player.epoch,
        ride: ride && {
          ...ride,
          cap: this.trafficOf(campusOf(player.zone)).get(ride.vehicle)?.cap ?? Infinity,
        },
      },
      entities,
      vehicles,
    });
  }

  /** Handles every gameplay message. Chat, voice, and social messages belong to the host. */
  handle(id: string, message: ClientMessage): void {
    const player = this.players.get(id);
    if (!player) return;
    const now = this.clock();
    switch (message.t) {
      case 'interact':
        return this.interact(player, message.id, now);
      case 'talk':
        return this.talk(player, message.npc, 'start', now);
      case 'choose':
        return this.choose(player, message.index, now);
      case 'end-talk':
        player.talk = null;
        this.hooks.send(player.id, { t: 'dialogue-end' });
        return;
      case 'stand':
        return player.ride ? this.alight(player) : this.stand(player);
      case 'board':
        return this.board(player, message.vehicle);
      case 'horn':
        return this.horn(player);
      case 'ball':
        return this.playBall(player);
      case 'shuttles': {
        const campus = campusOf(player.zone);
        const traffic = this.trafficOf(campus);
        this.hooks.send(player.id, {
          t: 'shuttles',
          campus,
          arrivals: traffic.arrivals(),
          buses: traffic.moving
            .filter((it) => it.kind === 'shuttle')
            .map(({ vehicle, x, z }) => ({
              vehicle: vehicle.index,
              x: Math.round(x),
              z: Math.round(z),
            })),
        });
        return;
      }
      case 'respawn':
        return this.respawn(player);
      case 'lift':
        return this.rideLift(player, message.floor);
      case 'gesture':
        return this.gesture(player, message.kind, message.to, now);
      case 'join':
        return this.joinIn(player, message.what, message.id, message.on);
      case 'gather':
        return this.gather(player, message.kind, message.audience, now);
      case 'photo-call':
        return this.photoCall(player, now);
      case 'emote':
        return this.emote(player, message.emote, now);
      case 'minigame':
        return this.minigameInput(player, message.input, now);
      case 'quit-minigame':
        player.minigame = null;
        return;
      case 'buy':
        return this.buy(player, message.item);
      case 'use':
        return this.use(player, message.item);
      case 'quest':
        return this.questAction(player, message.action, message.id);
      case 'appearance':
        return this.setAppearance(player, message.appearance);
      default:
        return;
    }
  }

  private withinReach(player: PlayerRecord, item: Interactable): boolean {
    const [x, y, z] = player.state.position;
    return (
      distance2d(x, z, item.x, item.z) <= item.radius + REACH_SLACK && Math.abs(y - item.y) < 2.6
    );
  }

  private interact(player: PlayerRecord, id: string, now: number): void {
    if (player.ride) return;
    const pickup = PICKUPS.find((candidate) => candidate.id === id);
    if (pickup) return this.collect(player, pickup.id);
    const item = getInteractable(player.zone, id);
    if (!item || !this.withinReach(player, item)) return;
    if (player.seat && item.kind !== 'seat' && item.kind !== 'computer') this.stand(player);
    switch (item.kind) {
      case 'enter':
      case 'exit':
      case 'shuttle':
        return this.changeZone(player, item);
      case 'lift':
        this.hooks.send(player.id, {
          t: 'open',
          panel: 'lift',
          floor: floorAt(player.zone, item.y),
          floors: getInterior(player.zone).floors,
        });
        return;
      case 'door':
        return this.setDoor(player.zone, item.id, !this.doors.has(item.id), now);
      case 'seat':
        return this.sit(player, item, now);
      case 'food':
        return this.takeFood(player, item);
      case 'shop':
        this.hooks.send(player.id, { t: 'open', panel: 'shop' });
        return;
      case 'board':
        this.hooks.send(player.id, { t: 'open', panel: 'events' });
        this.emit(player, { type: 'interact', tag: item.tag ?? 'board' });
        return;
      default:
        if (item.text)
          this.hooks.send(player.id, { t: 'notice', title: item.label, text: item.text });
        if (item.item) this.give(player, item.item);
        if (item.minigame) this.beginMinigame(player, item.minigame, now);
        if (item.tag) this.emit(player, { type: 'interact', tag: item.tag });
    }
  }

  private changeZone(player: PlayerRecord, item: Interactable): void {
    if (!item.zone) return;
    this.dropBall(player);
    const from = player.zone;
    const target = getZone(item.zone);
    const arrival =
      item.kind === 'shuttle'
        ? shuttleStop(target.campus)
        : isOutdoors(from)
          ? { position: target.spawn, facing: target.spawnFacing }
          : campusExit(from);
    player.zone = item.zone;
    player.talk = null;
    player.minigame = null;
    this.teleport(player, arrival.position, arrival.facing);
    this.hooks.send(player.id, {
      t: 'zone',
      zone: player.zone,
      openDoors: this.openDoors(player.zone),
    });
    if (item.kind === 'shuttle') this.emit(player, { type: 'travel', campus: target.campus });
    else if (!isOutdoors(player.zone)) this.emit(player, { type: 'enter', zone: player.zone });
  }

  /** Moves someone who is standing at a lift to another floor of the same building. */
  private rideLift(player: PlayerRecord, floor: number): void {
    if (isOutdoors(player.zone) || player.seat) return;
    const here = getInteractable(
      player.zone,
      `lift:${floorAt(player.zone, player.state.position[1])}`,
    );
    const there = getInteractable(player.zone, `lift:${floor}`);
    if (!here || !there || here === there || !this.withinReach(player, here)) return;
    this.teleport(player, [there.x, there.y, there.z], there.facing ?? 0);
  }

  private teleport(player: PlayerRecord, position: readonly number[], facing: number): void {
    player.state = createCharacterState(position, facing);
    player.queue = [];
    player.epoch = (player.epoch + 1) % 256;
  }

  private respawn(player: PlayerRecord): void {
    this.releaseSeat(player);
    this.releaseRide(player);
    const zone = getZone(player.zone);
    this.teleport(player, zone.spawn, zone.spawnFacing);
  }

  private sit(player: PlayerRecord, seat: Interactable, now: number): void {
    if (player.seat === seat.id) return;
    const holder = this.seats.get(seat.id);
    const reserved = getNpcs().some((npc) =>
      [now, now + SEAT_NOTICE_MS].some((time) => npcPose(npc, time)?.seatId === seat.id),
    );
    if (holder || reserved) {
      this.hooks.send(player.id, {
        t: 'toast',
        kind: 'warning',
        title: 'Seat taken',
        body: holder ? 'Someone is already sitting there.' : 'There is a bag saving this seat.',
      });
      return;
    }
    this.releaseSeat(player);
    this.seats.set(seat.id, player.id);
    player.seat = seat.id;
    player.seatTicks = 0;
    player.emote = null;
    player.lastSpot = { x: player.state.position[0], z: player.state.position[2] };
    this.teleport(
      player,
      [seat.x, seat.y + (seat.seatHeight ?? 0.46) - 0.46, seat.z],
      seat.facing ?? 0,
    );
  }

  private releaseSeat(player: PlayerRecord): void {
    if (player.seat) this.seats.delete(player.seat);
    player.seat = null;
  }

  private stand(player: PlayerRecord): void {
    if (!player.seat) return;
    const seat = getInteractable(player.zone, player.seat);
    this.releaseSeat(player);
    const collision = this.collision(player.zone);
    const facing = player.state.facing;
    const base = seat?.y ?? 0;
    const [sx, , sz] = player.state.position;
    const candidates: [number, number][] = [
      [sx - Math.sin(facing) * 0.75, sz - Math.cos(facing) * 0.75],
      [player.lastSpot.x, player.lastSpot.z],
    ];
    for (let i = 0; i < 8; i += 1)
      candidates.push([
        sx + Math.sin((i * Math.PI) / 4) * 0.95,
        sz + Math.cos((i * Math.PI) / 4) * 0.95,
      ]);
    for (const [x, z] of candidates) {
      const y = collision.groundHeight(x, z, base, MOVEMENT.radius * 0.5);
      if (collision.overlaps(x, y, z, MOVEMENT.radius, MOVEMENT.height)) continue;
      this.teleport(player, [x, y, z], facing);
      return;
    }
    this.teleport(player, [player.lastSpot.x, base, player.lastSpot.z], facing);
  }

  private emote(player: PlayerRecord, emote: Emote, now: number): void {
    if (!player.state.grounded) return;
    if (player.ride?.seat === 0) return;
    player.emote = emote;
    player.emoteUntil = this.tick + EMOTE_TICKS[emote];
    const audience = this.audience(player, 9, now);
    this.emit(player, { type: 'emote', emote, audience });
    if (emote === 'wave') this.countWaves(player, now);
  }

  /** Standing on the ground with nothing else to do. */
  private isFree(player: PlayerRecord): boolean {
    return (
      player.state.grounded && !player.seat && !player.ride && !player.minigame && !player.talk
    );
  }

  /**
   * Nobody is touched without agreeing: the first message only offers, and the same message back
   * from the other player accepts. People of the campus always say yes when they are standing.
   */
  private gesture(player: PlayerRecord, kind: Duet, to: string, now: number): void {
    if (to === player.id || !this.isFree(player)) return;
    const [x, y, z] = player.state.position;
    const reach = DUET_REACH + REACH_SLACK;
    const npc = getNpc(to);
    if (npc) {
      const pose = npcPose(npc, now);
      if (pose?.zone !== player.zone || pose.motion !== 'stand' || Math.abs(pose.y - y) > 1.5)
        return;
      if (distance2d(x, z, pose.x, pose.z) > reach) return;
      const spot = this.spotFacing(player, pose.x, pose.z, DUET_GAP[kind]);
      if (!spot) return this.noRoom(player);
      this.teleport(player, spot.at, spot.facing);
      this.beginDuet(player, kind, npc.id);
      return;
    }
    const other = this.players.get(to);
    if (!other || other.zone !== player.zone || this.isHidden(player.id, to)) return;
    if (this.distanceBetween(player.id, to) > reach) return;
    if (!this.isFree(other)) {
      this.hooks.send(player.id, { t: 'toast', kind: 'info', title: `${other.name} is busy` });
      return;
    }
    const { offer } = other;
    if (offer?.to !== player.id || this.tick > offer.until) {
      if (this.tick - player.offeredAt < TICK_RATE) return;
      player.offeredAt = this.tick;
      player.offer = { to, kind, until: this.tick + OFFER_TICKS };
      this.hooks.send(to, { t: 'gesture-offer', from: player.id, name: player.name, kind });
      return;
    }
    // Whatever was offered is what happens, whoever asks for something else.
    const gap = DUET_GAP[offer.kind];
    const [ox, , oz] = other.state.position;
    const mx = (x + ox) / 2;
    const mz = (z + oz) / 2;
    const mine = this.spotFacing(player, mx, mz, gap / 2);
    const theirs = this.spotFacing(other, mx, mz, gap / 2);
    if (!mine || !theirs) return this.noRoom(player);
    this.teleport(player, mine.at, mine.facing);
    this.teleport(other, theirs.at, theirs.facing);
    this.beginDuet(player, offer.kind, other.id);
    this.beginDuet(other, offer.kind, player.id);
    other.offer = null;
    player.offer = null;
  }

  private noRoom(player: PlayerRecord): void {
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'info',
      title: 'There is no room for that here',
    });
  }

  private beginDuet(player: PlayerRecord, kind: Duet, partner: string): void {
    player.emote = kind;
    player.emoteUntil = this.tick + DUET_TICKS[kind];
    this.hooks.send(player.id, { t: 'gesture', with: partner, kind });
    this.emit(player, { type: 'gesture' });
  }

  /** A place a step or two away from which somebody faces a point at a distance, if it is free. */
  private spotFacing(
    player: PlayerRecord,
    px: number,
    pz: number,
    gap: number,
  ): { at: Vec3; facing: number } | null {
    const [x, y, z] = player.state.position;
    const away = distance2d(x, z, px, pz);
    const facing = away > 0.05 ? Math.atan2(x - px, z - pz) : player.state.facing;
    const at: [number, number] = [px + Math.sin(facing) * gap, pz + Math.cos(facing) * gap];
    const world = this.collision(player.zone);
    const ground = world.groundHeight(at[0], at[1], y + 0.3, MOVEMENT.radius * 0.5);
    if (Math.abs(ground - y) > 0.6) return null;
    if (world.overlaps(at[0], ground + 0.02, at[1], MOVEMENT.radius * 0.8, MOVEMENT.height))
      return null;
    return { at: [at[0], ground, at[1]], facing };
  }

  /** Each person only counts once per few minutes, so waving at one friend is not a crowd. */
  private countWaves(player: PlayerRecord, now: number): void {
    const [x, , z] = player.state.position;
    const people: { id: string; x: number; z: number }[] = [];
    for (const other of this.players.values())
      if (other.id !== player.id && other.zone === player.zone)
        people.push({ id: other.id, x: other.state.position[0], z: other.state.position[2] });
    for (const { id, pose } of this.crowdIn(player.zone, now))
      people.push({ id, x: pose.x, z: pose.z });
    for (const person of people) {
      if (distance2d(person.x, person.z, x, z) > 9) continue;
      if (now - (player.waved.get(person.id) ?? -Infinity) < 180_000) continue;
      player.waved.set(person.id, now);
      this.emit(player, { type: 'wave' });
    }
  }

  private collect(player: PlayerRecord, id: string): void {
    const pickup = PICKUPS.find((candidate) => candidate.id === id);
    if (!pickup || pickup.zone !== player.zone || player.progress.pickups.includes(id)) return;
    if (pickup.quest && player.progress.quests[pickup.quest]?.status !== 'active') return;
    const [x, y, z] = player.state.position;
    if (distance2d(x, z, pickup.x, pickup.z) > 2 + REACH_SLACK) return;
    if (floorAt(player.zone, y) !== pickup.floor) return;
    if (pickup.item) this.give(player, pickup.item);
    if (pickup.kind === 'feather') {
      player.progress = { ...player.progress, feathers: player.progress.feathers + 5 };
      this.hooks.send(player.id, { t: 'toast', kind: 'item', title: 'Golden feather found' });
    }
    this.emit(player, { type: 'collect', pickup: id, kind: pickup.kind });
    // Quest steps may be found out of order: replay anything already in the bag.
    this.replayPickups(player);
  }

  private replayPickups(player: PlayerRecord): void {
    for (let i = 0; i < 3; i += 1) {
      const quest = getQuest('lost-and-found');
      const state = player.progress.quests['lost-and-found'];
      if (!quest || state?.status !== 'active') return;
      const wanted = quest.steps[state.step]?.match?.pickup;
      if (typeof wanted !== 'string' || !player.progress.pickups.includes(wanted)) return;
      this.commit(
        player,
        applyEvent(player.progress, player.inventory, {
          type: 'collect',
          pickup: wanted,
          kind: 'lost',
        }),
      );
    }
  }

  private give(player: PlayerRecord, itemId: string): void {
    const item = getItem(itemId);
    if (!item) return;
    const before = player.inventory[itemId] ?? 0;
    player.inventory = addItem(player.inventory, itemId);
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'item',
      title: item.name,
      body:
        before < (player.inventory[itemId] ?? 0)
          ? 'Added to your backpack'
          : 'You already have plenty',
    });
    this.sync(player);
  }

  private takeFood(player: PlayerRecord, item: Interactable): void {
    if (item.item) this.give(player, item.item);
    this.emit(player, { type: 'interact', tag: item.tag ?? 'food' });
  }

  private use(player: PlayerRecord, itemId: string): void {
    const item = getItem(itemId);
    if (!item || (player.inventory[itemId] ?? 0) < 1) return;
    if (item.kind === 'food') {
      const rest = removeItem(player.inventory, itemId);
      if (!rest) return;
      player.inventory = rest;
      player.emote = 'eat';
      player.emoteUntil = this.tick + EMOTE_TICKS.eat;
      this.emit(player, {
        type: 'eat',
        item: itemId,
        seated: player.seat !== null,
        zone: player.zone,
      });
    } else this.hooks.send(player.id, { t: 'notice', title: item.name, text: item.blurb });
  }

  private buy(player: PlayerRecord, itemId: string): void {
    const item = getItem(itemId);
    if (!item || item.price === undefined) return;
    const atRegister = getZone(player.zone).interactables.some(
      (entry) =>
        entry.kind === 'shop' && this.withinReach(player, { ...entry, radius: entry.radius + 2 }),
    );
    if (!atRegister) return;
    const fail = (body: string): void =>
      this.hooks.send(player.id, { t: 'toast', kind: 'warning', title: item.name, body });
    if ((player.inventory[itemId] ?? 0) >= item.maxStack) return fail('You already own this.');
    if (player.progress.feathers < item.price) return fail('Not enough feathers yet.');
    player.progress = { ...player.progress, feathers: player.progress.feathers - item.price };
    this.hooks.activity?.(player, 'purchase', itemId);
    this.give(player, itemId);
  }

  private setAppearance(player: PlayerRecord, appearance: Appearance): void {
    if (requiredItems(appearance).some((item) => !player.inventory[item])) {
      this.hooks.send(player.id, {
        t: 'toast',
        kind: 'warning',
        title: 'Not unlocked yet',
        body: 'You need to own that item before wearing it.',
      });
      return;
    }
    player.appearance = appearance;
    this.hooks.dirty?.(player);
    const update: ServerMessage = { t: 'player-update', player: publicView(player) };
    for (const other of this.players.values())
      if (!this.isHidden(other.id, player.id)) this.hooks.send(other.id, update);
  }

  private questAction(player: PlayerRecord, action: 'start' | 'track', id: string): void {
    if (action === 'start') return this.beginQuest(player, id);
    if (player.progress.quests[id]?.status !== 'active') return;
    player.progress = {
      ...player.progress,
      tracked: player.progress.tracked === id ? null : id,
    };
    this.sync(player);
  }

  private beginQuest(player: PlayerRecord, id: string): void {
    const result = startQuest(player.progress, player.inventory, id);
    const quest = getQuest(id);
    if (!result || !quest) return;
    this.hooks.send(player.id, {
      t: 'toast',
      kind: 'quest',
      title: quest.name,
      body: 'Added to your journal',
    });
    this.commit(player, result);
    // Credit places already discovered, so a new quest never sends anyone somewhere twice.
    const step = quest.steps[player.progress.quests[id]?.step ?? 0];
    const place = step?.on === 'discover' ? step.match?.place : undefined;
    if (typeof place === 'string' && player.progress.places.includes(place))
      this.commit(
        player,
        applyEvent(player.progress, player.inventory, { type: 'discover', place }),
      );
  }

  private talk(player: PlayerRecord, npcId: string, nodeId: string, now: number): void {
    const npc = getNpc(npcId);
    const pose = npc && npcPose(npc, now);
    if (!npc || !pose || pose.zone !== player.zone) return;
    const [x, y, z] = player.state.position;
    // Clients hold a chatting NPC in place, so the leash is generous while a talk is open.
    const leash = player.talk?.npc === npcId ? 40 : 5.5;
    if (distance2d(x, z, pose.x, pose.z) > leash || Math.abs(y - pose.y) > 2.6) return;
    const opening = player.talk?.npc !== npcId;
    const key = metKey(npcId);
    if (opening)
      this.setStats(player, {
        [key]: meetAgain(player.progress.stats[key], worldTime(now).day),
      });
    const node = dialogueNode(npc, pose, now, nodeId, this.listener(player));
    if (!node) return;
    const talk = { npc: npcId, node: nodeId };
    player.talk = talk;
    const { way } = node;
    const say = (text: string): void =>
      this.hooks.send(player.id, {
        t: 'dialogue',
        npc: npcId,
        name: npc.name,
        title: npc.title,
        text,
        choices: node.choices.map((choice) => choice.label),
        ...(way
          ? { way: { zone: way.campus, x: way.goal[0], z: way.goal[1], label: way.name } }
          : {}),
      });
    const moment = opening && this.hooks.line ? openingMoment(npc, pose, now) : null;
    if (moment)
      void this.hooks.line!(moment).then((line) => {
        // By then the player may have left, or be talking to somebody else.
        if (player.talk === talk)
          say(line ? node.text.replace(moment.scripted, () => line) : node.text);
      });
    else say(node.text);
    if (opening) this.emit(player, { type: 'talk', npc: npcId });
  }

  private listener({ name, zone, state, progress }: PlayerRecord): Listener {
    return { name, zone, x: state.position[0], z: state.position[2], stats: progress.stats };
  }

  private choose(player: PlayerRecord, index: number, now: number): void {
    if (!player.talk) return;
    const npc = getNpc(player.talk.npc);
    const pose = npc && npcPose(npc, now);
    const node =
      npc && pose
        ? dialogueNode(npc, pose, now, player.talk.node, this.listener(player))
        : undefined;
    const choice = node?.choices[index];
    if (!npc || !choice) {
      player.talk = null;
      this.hooks.send(player.id, { t: 'dialogue-end' });
      return;
    }
    if (choice.startQuest) this.beginQuest(player, choice.startQuest);
    if (choice.next) return this.talk(player, npc.id, choice.next, now);
    player.talk = null;
    this.hooks.send(player.id, { t: 'dialogue-end' });
  }

  private beginMinigame(player: PlayerRecord, game: MinigameId, now: number): void {
    const { state, view } = startMinigame(game, hashString(`${player.id}:${now}`), now);
    player.minigame = { game, state };
    if (view) this.hooks.send(player.id, { t: 'minigame', view });
  }

  private minigameInput(
    player: PlayerRecord,
    input: Extract<ClientMessage, { t: 'minigame' }>['input'],
    now: number,
  ): void {
    if (!player.minigame) return;
    const { game } = player.minigame;
    const result = playMinigame(player.minigame.state, input, now);
    if (!result) return;
    if (result.score === undefined) {
      player.minigame = { game, state: result.state };
      if (result.view) this.hooks.send(player.id, { t: 'minigame', view: result.view });
      return;
    }
    player.minigame = null;
    // Each game pays out once per campus day; replays are for fun and quests.
    const day = Math.floor(now / DAY_MS);
    const key = `paid:${game}`;
    const feathers =
      player.progress.stats[key] === day || result.score < 50 ? 0 : Math.round(result.score / 8);
    player.progress = {
      ...player.progress,
      feathers: player.progress.feathers + feathers,
      stats: feathers ? { ...player.progress.stats, [key]: day } : player.progress.stats,
    };
    this.hooks.send(player.id, { t: 'minigame-end', game, score: result.score, feathers });
    this.hooks.activity?.(player, 'minigame', `${MINIGAME_NAMES[game]}: ${result.score}`);
    this.emit(player, { type: 'minigame', game, score: result.score });
  }

  private emit(player: PlayerRecord, event: GameEvent): void {
    this.commit(player, applyEvent(player.progress, player.inventory, event), event.type === 'sit');
  }

  private commit(player: PlayerRecord, result: ProgressResult, quiet = false): void {
    const changed = result.progress !== player.progress;
    player.progress = result.progress;
    player.inventory = result.inventory;
    for (const effect of result.effects) {
      if (effect.type === 'step')
        this.hooks.send(player.id, {
          t: 'toast',
          kind: 'quest',
          title: effect.quest.name,
          body: `Done: ${effect.step.text}`,
        });
      else if (effect.type === 'quest-done') {
        for (const item of QUEST_ITEMS[effect.quest.id] ?? [])
          player.inventory = removeItem(player.inventory, item) ?? player.inventory;
        this.hooks.activity?.(player, 'quest', effect.quest.id);
        this.hooks.send(player.id, {
          t: 'toast',
          kind: 'quest',
          title: `${effect.quest.name} complete`,
          body: `+${effect.quest.reward.feathers} feathers, +${effect.quest.reward.xp} XP`,
        });
      } else {
        this.hooks.activity?.(player, 'achievement', effect.achievement.id);
        this.hooks.send(player.id, {
          t: 'toast',
          kind: 'achievement',
          title: effect.achievement.name,
          body: effect.achievement.blurb,
        });
      }
    }
    if (changed && (!quiet || result.effects.length > 0)) this.sync(player);
  }

  private sync(player: PlayerRecord): void {
    this.hooks.send(player.id, {
      t: 'progress',
      progress: player.progress,
      inventory: player.inventory,
    });
    this.hooks.dirty?.(player);
  }

  saveOf(player: SimPlayer): PlayerSave {
    const record = this.players.get(player.id);
    // Seated players are saved beside the seat so they never load inside furniture.
    const position: Vec3 =
      record?.seat !== null && record !== undefined
        ? [record.lastSpot.x, player.state.position[1], record.lastSpot.z]
        : [...player.state.position];
    // Nobody wakes up in the middle of the road where they left their car.
    if (player.ride) {
      const { spawn, spawnFacing } = getZone(player.zone);
      return { zone: player.zone, position: [...spawn], facing: spawnFacing };
    }
    return { zone: player.zone, position, facing: player.state.facing };
  }

  /** Test and moderation helper; never reachable from client messages. */
  place(id: string, zone: ZoneId, position: Vec3, facing = 0): void {
    const player = this.players.get(id);
    if (!player) return;
    this.releaseSeat(player);
    this.releaseRide(player);
    const changed = player.zone !== zone;
    if (changed) this.dropBall(player);
    player.zone = zone;
    this.teleport(player, position, facing);
    if (changed) this.hooks.send(id, { t: 'zone', zone, openDoors: this.openDoors(zone) });
  }
}

/** Where the shuttle sets people down. */
function shuttleStop(id: CampusId): { position: Vec3; facing: number } {
  const { anchors, height } = getCampus(id);
  const { x, z, facing } = anchors.shuttle;
  return { position: [x, height(x, z), z], facing };
}

const isMoving = (state: CharacterState): boolean =>
  Math.abs(state.velocity[0]) + Math.abs(state.velocity[2]) > 0.01;

export const publicView = (player: PublicPlayer): PublicPlayer => ({
  entity: player.entity,
  id: player.id,
  name: player.name,
  appearance: player.appearance,
  guest: player.guest,
  staff: player.staff,
});

export const zoneExists = (zone: string): zone is ZoneId =>
  (ZONE_IDS as readonly string[]).includes(zone);

export const STEP_MS = TICK_SECONDS * 1000;
