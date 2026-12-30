import { PICKUPS, type Pickup } from '../../../shared/activities/pickups';
import type { CollisionWorld } from '../../../shared/core/collision';
import { type CharacterInput } from '../../../shared/core/controller';
import { distance2d, wrapAngle } from '../../../shared/core/math';
import { DAY_MS } from '../../../shared/env/clock';
import { getNpcs, type Npc } from '../../../shared/npc/npcs';
import { npcPose, type NpcPose } from '../../../shared/npc/routine';
import {
  BALL_ENTITY,
  encodeInputs,
  quantizeYaw,
  type Emote,
  type Snapshot,
} from '../../../shared/protocol/binary';
import type {
  ChatMessage,
  ClientMessage,
  PublicPlayer,
  ServerMessage,
} from '../../../shared/protocol/messages';
import { floorAt } from '../../../shared/nav/route';
import { campusOf, isOutdoors, placeAt } from '../../../shared/world/campus';
import type { ZoneId } from '../../../shared/world/types';
import { createCollision, getZone } from '../../../shared/world/zones';
import type { ConnectionState, Transport } from '../../net/transport';
import { freshSession, useGameStore, type Prompt } from '../../state/store';
import { InputManager } from '../input/InputManager';
import {
  advanceRoute,
  planRoute,
  stepTarget,
  trackedStep,
  type Route,
  type Target,
} from './navigation';
import { Interpolator, Predictor, ServerClock, TICK } from './prediction';

export type GameSound =
  | {
      type:
        | 'jump'
        | 'land'
        | 'door'
        | 'shuttle'
        | 'pickup'
        | 'quest'
        | 'achievement'
        | 'chat'
        | 'ui'
        | 'goal'
        | 'warning';
    }
  | { type: 'step'; run: boolean }
  | { type: 'emote'; emote: string };

export interface RemotePlayer {
  info: PublicPlayer;
  motion: Interpolator;
  bubble: { text: string; until: number } | null;
}

const INTERPOLATION_MS = 125;
const PROMPT_EVERY = 0.12;
const NPC_REACH = 2.7;

/**
 * The running game, independent of React and Three.js: input, prediction, other players, prompts,
 * and routes. Rendering reads from it every frame; the interface reads the store it updates.
 */
export class GameClient {
  readonly input = new InputManager();
  readonly clock = new ServerClock();
  readonly remotes = new Map<string, RemotePlayer>();
  readonly ball = new Interpolator();
  readonly position: [number, number, number] = [0, 0, 0];
  readonly camera = { yaw: 0, pitch: 0.24 };
  collision: CollisionWorld;
  predictor: Predictor;
  zone: ZoneId = 'kennesaw';
  openDoors = new Set<string>();
  facing = 0;
  speed = 0;
  /** Seconds since touching down, for the landing animation. */
  sinceLanding = 10;
  serverAnimation: Snapshot['self']['animation'] = 'idle';
  route: Route | null = null;
  bubble: { text: string; until: number } | null = null;
  /** Set when the scene for the current zone is on screen; input waits for it. */
  sceneReady = false;
  onSound: (sound: GameSound) => void = () => undefined;
  /** The server is back after a dropped connection and has forgotten this player's voice state. */
  onRejoin: () => void = () => undefined;
  /** The visit ended without the player asking. */
  onEnded: () => void = () => undefined;
  onVoice: (message: Extract<ServerMessage, { t: 'voice-peers' | 'rtc' }>) => void = () =>
    undefined;
  onSocial: (what: string) => void = () => undefined;
  /** The talk button of a controller, reported every frame. */
  onPadTalk: (down: boolean) => void = () => undefined;
  frames = 0;

  private accumulator = 0;
  private outbox: CharacterInput[] = [];
  private outboxFirst = 1;
  private idleTicks = 0;
  private promptTimer = 0;
  private routeTimer = 0;
  private routeKey = '';
  private pingTimer = 0;
  private wasGrounded = true;
  private stride = 0;
  private standSent = false;
  private readonly npcLag = new Map<string, number>();
  private readonly byEntity = new Map<number, string>();
  private disposed = false;

  private stopWatching: () => void = () => undefined;

  constructor(readonly transport: Transport) {
    this.collision = createCollision(this.zone);
    this.predictor = new Predictor(this.collision, getZone(this.zone).spawn);
  }

  start(): void {
    this.input.attach();
    // Waiting for the next frame would lose a key pressed right after a panel closes on a slow machine.
    let { keys } = useGameStore.getState().settings;
    this.input.bind(keys);
    this.stopWatching = useGameStore.subscribe(({ settings }) => {
      this.input.setEnabled(this.hasKeyboard);
      if (settings.keys === keys) return;
      ({ keys } = settings);
      this.input.bind(keys);
    });
    this.transport.start({
      message: (message) => this.receive(message),
      snapshot: (snapshot) => this.onSnapshot(snapshot),
      state: (state, detail) => this.onState(state, detail),
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopWatching();
    this.input.detach();
    this.transport.close();
  }

  send(message: ClientMessage): void {
    this.transport.send(message);
  }

  /** World clock shared by everyone: time of day, weather, and NPC schedules hang off it. */
  now(): number {
    return this.clock.now() + clockShift.value;
  }

  private onState(state: ConnectionState, detail?: { attempt: number; retryInMs: number }): void {
    if (this.disposed) return;
    const { set, fail, phase } = useGameStore.getState();
    if (state === 'closed') {
      this.onEnded();
      if (phase !== 'ERROR' && phase !== 'MAIN_MENU')
        fail(
          'Lost the campus',
          'The connection dropped and could not be restored. Your progress was saved.',
        );
      return;
    }
    set({
      connection: state,
      retry:
        state === 'reconnecting'
          ? { attempt: detail?.attempt ?? 1, retryInMs: detail?.retryInMs ?? 0 }
          : null,
    });
    if (state === 'reconnecting') this.input.clearKeys();
  }

  private receive(message: ServerMessage): void {
    if (this.disposed) return;
    const store = useGameStore.getState();
    const { set } = store;
    switch (message.t) {
      case 'welcome': {
        this.clock.reset();
        this.clock.seed(message.serverTime, Date.now());
        this.ping();
        this.remotes.clear();
        this.byEntity.clear();
        for (const player of message.players) this.addRemote(player);
        this.predictor.restartSequence();
        this.outbox = [];
        this.enterZone(message.zone, message.openDoors);
        const keep = store.connection === 'open' && store.self !== null;
        set({
          ...(keep ? { speakers: {} } : freshSession()),
          connection: 'open',
          retry: null,
          online: message.online,
          self: message.self,
          world: message.world,
          roster: Object.fromEntries(message.players.map((player) => [player.id, player])),
          zone: message.zone,
          progress: message.progress,
          inventory: message.inventory,
        });
        if (keep) this.onRejoin();
        return;
      }
      case 'player-join':
      case 'player-update': {
        if (message.player.id === store.self?.id) {
          set({ self: message.player });
          return;
        }
        this.addRemote(message.player);
        set({ roster: { ...store.roster, [message.player.id]: message.player } });
        return;
      }
      case 'player-leave': {
        const remote = this.remotes.get(message.id);
        if (remote) this.byEntity.delete(remote.info.entity);
        this.remotes.delete(message.id);
        const roster = { ...store.roster };
        delete roster[message.id];
        set({ roster });
        return;
      }
      case 'zone':
        this.onSound({
          type: campusOf(message.zone) === campusOf(this.zone) ? 'door' : 'shuttle',
        });
        this.enterZone(message.zone, message.openDoors);
        set({
          zone: message.zone,
          transitioning: true,
          prompt: null,
          dialogue: null,
          minigame: null,
          notice: null,
        });
        return;
      case 'door':
        if (message.open) this.openDoors.add(message.id);
        else this.openDoors.delete(message.id);
        if (message.open) this.collision.openDoors.add(message.id);
        else this.collision.openDoors.delete(message.id);
        this.onSound({ type: 'door' });
        return;
      case 'progress':
        set({ progress: message.progress, inventory: message.inventory });
        this.routeTimer = 0;
        return;
      case 'toast':
        store.toast(message.kind, message.title, message.body);
        this.onSound({
          type:
            message.kind === 'quest'
              ? 'quest'
              : message.kind === 'achievement'
                ? 'achievement'
                : message.kind === 'item'
                  ? 'pickup'
                  : message.kind === 'warning'
                    ? 'warning'
                    : 'ui',
        });
        return;
      case 'dialogue':
        set({ dialogue: message, prompt: null });
        this.onSound({ type: 'ui' });
        return;
      case 'dialogue-end':
        set({ dialogue: null });
        return;
      case 'notice':
        set({ notice: { title: message.title, text: message.text } });
        return;
      case 'open':
        if (message.panel === 'lift')
          set({ lift: { floor: message.floor, floors: message.floors }, prompt: null });
        store.openPanel(message.panel);
        return;
      case 'minigame':
        set({ minigame: message.view, minigameResult: null, notice: null });
        return;
      case 'minigame-end':
        set({ minigame: null, minigameResult: message });
        this.onSound({ type: message.score >= 50 ? 'achievement' : 'ui' });
        return;
      case 'goal':
        store.toast('event', 'Goal!', `${message.by} found the back of the net.`);
        this.onSound({ type: 'goal' });
        return;
      case 'chat':
        this.onChat(message.message);
        return;
      case 'chat-error':
        store.toast('warning', 'Message not sent', message.reason);
        return;
      case 'voice-peers':
      case 'rtc':
        this.onVoice(message);
        return;
      case 'social':
        this.onSocial(message.what);
        return;
      case 'pong':
        this.clock.observe(message.time, message.serverTime, Date.now());
        return;
      case 'kicked': {
        if (message.reason === 'shutdown') {
          store.toast(
            'warning',
            'Campus is restarting',
            'Your progress is saved. You will be back in a moment.',
          );
          return;
        }
        const reasons = {
          replaced: [
            'Playing somewhere else',
            'You joined campus from another tab or device, so this one stepped aside.',
          ],
          restricted: [
            'Removed by a moderator',
            'A moderator ended this visit. Sign in again to see the details.',
          ],
          full: [
            'This campus is full',
            'Every spot is taken right now. Pick another campus and try again.',
          ],
          'signed-out': ['Signed out', 'You signed out from another tab or device.'],
        }[message.reason];
        this.onEnded();
        store.fail(reasons[0], reasons[1]);
        return;
      }
    }
  }

  private addRemote(player: PublicPlayer): void {
    const existing = this.remotes.get(player.id);
    if (existing) this.byEntity.delete(existing.info.entity);
    this.remotes.set(player.id, {
      info: player,
      motion: existing?.motion ?? new Interpolator(),
      bubble: existing?.bubble ?? null,
    });
    this.byEntity.set(player.entity, player.id);
  }

  private onChat(message: ChatMessage): void {
    const store = useGameStore.getState();
    const mine = message.from.id === store.self?.id;
    if (store.mutedPlayers[message.from.id] && !mine) return;
    const chat = [...store.chat, message].slice(-120);
    const key =
      message.channel === 'dm' ? (mine ? (message.to ?? '') : message.from.id) : message.channel;
    const open = store.chatChannel;
    const reading =
      store.chatOpen && (open.kind === 'dm' ? open.id === key : open.kind === message.channel);
    store.set({
      chat,
      ...(mine || reading
        ? {}
        : { unread: { ...store.unread, [key]: (store.unread[key] ?? 0) + 1 } }),
    });
    if (message.channel === 'local') {
      const bubble = {
        text: message.text,
        until: performance.now() + 3200 + message.text.length * 45,
      };
      if (mine) this.bubble = bubble;
      else {
        const remote = this.remotes.get(message.from.id);
        if (remote) remote.bubble = bubble;
      }
    }
    if (!mine) this.onSound({ type: 'chat' });
  }

  private enterZone(zone: ZoneId, openDoors: string[]): void {
    const changed = zone !== this.zone;
    this.zone = zone;
    this.collision = createCollision(zone);
    this.openDoors = new Set(openDoors);
    for (const id of openDoors) this.collision.openDoors.add(id);
    this.predictor.reset(this.collision, getZone(zone).spawn);
    this.route = null;
    this.routeKey = '';
    if (changed) this.sceneReady = false;
  }

  private onSnapshot(snapshot: Snapshot): void {
    if (this.disposed) return;
    this.clock.seed(snapshot.serverTime, Date.now());
    const seated = snapshot.self.animation.startsWith('sit');
    this.serverAnimation = snapshot.self.animation;
    if (seated !== useGameStore.getState().seated) {
      useGameStore.setState({ seated });
      this.standSent = false;
    }
    const result = this.predictor.reconcile(snapshot);
    if (result === 'teleport') {
      this.facing = snapshot.self.facing;
      this.wasGrounded = true;
      this.standSent = false;
      // Look the way the player was turned, except when they simply sat down.
      if (!seated) this.camera.yaw = snapshot.self.facing;
    }
    for (const entity of snapshot.entities) {
      if (entity.id === BALL_ENTITY) this.ball.push(snapshot.serverTime, entity);
      else {
        const id = this.byEntity.get(entity.id);
        if (id) this.remotes.get(id)?.motion.push(snapshot.serverTime, entity);
      }
    }
  }

  /** Time at which other players are drawn. */
  get remoteTime(): number {
    return this.clock.now() - INTERPOLATION_MS;
  }

  /** Remote players who were in the latest snapshots, i.e. in this zone and near enough to see. */
  isPresent(remote: RemotePlayer): boolean {
    return this.clock.now() - remote.motion.latest < 1200;
  }

  /** NPC pose with chat pauses applied: whoever you talk to waits for you, then catches up. */
  npcPoseNow(npc: Npc): NpcPose | null {
    return npcPose(npc, this.now() - (this.npcLag.get(npc.id) ?? 0));
  }

  private stepNpcLag(dt: number): void {
    const talking = useGameStore.getState().dialogue?.npc;
    if (talking)
      this.npcLag.set(talking, Math.min((this.npcLag.get(talking) ?? 0) + dt * 1000, DAY_MS / 48));
    for (const [id, lag] of this.npcLag) {
      if (id === talking) continue;
      if (lag <= 0) this.npcLag.delete(id);
      else this.npcLag.set(id, Math.max(0, lag - dt * 450));
    }
  }

  /** Photo mode borrows the keys to fly the camera while the character stands still. */
  private get hasKeyboard(): boolean {
    return this.canMove || (useGameStore.getState().photo !== null && this.sceneReady);
  }

  /** Whether the player may walk: no panel, menu, dialogue, or typing in the way. */
  get canMove(): boolean {
    const s = useGameStore.getState();
    return (
      s.phase === 'PLAYING' &&
      s.connection === 'open' &&
      this.sceneReady &&
      !s.panel &&
      !s.dialogue &&
      !s.minigame &&
      !s.minigameResult &&
      !s.notice &&
      !s.photo &&
      !s.chatOpen
    );
  }

  /** Runs once per rendered frame. */
  update(dt: number): void {
    if (this.disposed) return;
    this.frames += 1;
    const clamped = Math.min(dt, 0.25);
    const canMove = this.canMove;
    this.input.setEnabled(this.hasKeyboard);
    if (canMove) this.handleKeys();
    this.accumulator += clamped;
    let ticks = 0;
    while (this.accumulator >= TICK && ticks < 8) {
      this.accumulator -= TICK;
      ticks += 1;
      this.tick(canMove);
    }
    if (ticks === 8) this.accumulator = 0;
    this.facing = this.predictor.sample(this.accumulator / TICK, clamped, this.position);
    const { velocity, grounded, movement } = this.predictor.state;
    this.speed = Math.hypot(velocity[0], velocity[2]);
    this.sinceLanding += clamped;
    if (!this.wasGrounded && grounded) {
      this.sinceLanding = 0;
      this.onSound({ type: 'land' });
    }
    this.wasGrounded = grounded;
    if (grounded && this.speed > 1) {
      this.stride += this.speed * clamped;
      const run = movement === 'running';
      if (this.stride > (run ? 1.32 : 0.81)) {
        this.stride = 0;
        this.onSound({ type: 'step', run });
      }
    }
    this.stepNpcLag(clamped);
    this.promptTimer -= clamped;
    if (this.promptTimer <= 0) {
      this.promptTimer = PROMPT_EVERY;
      this.refreshPrompt(canMove);
    }
    this.routeTimer -= clamped;
    if (this.routeTimer <= 0) {
      this.routeTimer = 0.4;
      this.refreshRoute();
    }
    this.pingTimer -= clamped;
    if (this.pingTimer <= 0) this.ping();
    this.input.endFrame();
  }

  private ping(): void {
    this.pingTimer = 4;
    this.send({ t: 'ping', time: Date.now() });
  }

  private tick(canMove: boolean): void {
    const move = canMove ? this.input.movement() : { x: 0, z: 0 };
    const jump = canMove && this.input.jump;
    const active = move.x !== 0 || move.z !== 0 || jump;
    const store = useGameStore.getState();
    if (store.seated) {
      if (active && !this.standSent) {
        this.send({ t: 'stand' });
        this.standSent = true;
      }
      this.predictor.hold();
      return;
    }
    if (store.connection !== 'open' || !this.sceneReady) {
      this.predictor.hold();
      return;
    }
    const input: CharacterInput = {
      x: move.x,
      z: move.z,
      sprint: canMove && this.input.sprint,
      jump,
      yaw: quantizeYaw(this.camera.yaw + (canMove ? this.input.turn : 0)),
    };
    const { state } = this.predictor;
    const settled =
      state.grounded &&
      state.movement === 'idle' &&
      Math.abs(state.velocity[0]) + Math.abs(state.velocity[2]) < 0.001;
    this.idleTicks = active || !settled ? 0 : this.idleTicks + 1;
    // Standing still costs nothing on the wire once the server has seen the stop.
    if (this.idleTicks > 12) {
      this.flush();
      this.predictor.hold();
      return;
    }
    const wasGrounded = state.grounded;
    const seq = this.predictor.step(input);
    if (wasGrounded && !this.predictor.state.grounded && jump) this.onSound({ type: 'jump' });
    if (this.outbox.length === 0) this.outboxFirst = seq;
    this.outbox.push(input);
    if (this.outbox.length >= 2) this.flush();
  }

  private flush(): void {
    if (this.outbox.length === 0) return;
    this.transport.sendInputs(encodeInputs(this.outboxFirst, this.outbox));
    this.outbox = [];
  }

  private handleKeys(): void {
    const { input } = this;
    const store = useGameStore.getState();
    if (input.take('interact')) this.interact();
    if (input.take('plaza')) this.respawn();
    if (input.take('map')) store.openPanel('map');
    if (input.take('journal')) store.openPanel('journal');
    if (input.take('backpack')) store.openPanel('backpack');
    if (input.take('people')) store.openPanel('social');
    if (input.take('emotes')) store.openPanel('emotes');
    if (input.take('chat')) store.set({ chatOpen: true });
    if (input.take('photo'))
      store.set({ photo: { drift: false, fov: store.settings.fieldOfView } });
    if (input.take('view'))
      store.updateSettings({
        cameraView: store.settings.cameraView === 'first' ? 'third' : 'first',
      });
    if (input.take('shoulder'))
      store.updateSettings({
        cameraSide: store.settings.cameraSide === 'right' ? 'left' : 'right',
      });
    const quick: Emote[] = ['wave', 'dance', 'cheer', 'clap', 'laugh', 'point', 'shrug'];
    quick.forEach((emote, i) => {
      if (input.consume(`Digit${i + 1}`)) this.emote(emote);
    });
  }

  emote(emote: Emote): void {
    this.send({ t: 'emote', emote });
    this.onSound({ type: 'emote', emote });
  }

  respawn(): void {
    this.send({ t: 'respawn' });
  }

  interact(): void {
    const { prompt, openPanel } = useGameStore.getState();
    if (!prompt) return;
    if (prompt.kind === 'npc') this.send({ t: 'talk', npc: prompt.id });
    else if (prompt.kind === 'player') openPanel('profile', { id: prompt.id, name: prompt.label });
    else this.send({ t: 'interact', id: prompt.id });
  }

  visiblePickups(): Pickup[] {
    const { progress } = useGameStore.getState();
    const floor = floorAt(this.zone, this.position[1]);
    return PICKUPS.filter(
      (pickup) =>
        pickup.zone === this.zone &&
        pickup.floor === floor &&
        !progress.pickups.includes(pickup.id) &&
        (!pickup.quest || progress.quests[pickup.quest]?.status === 'active'),
    );
  }

  private refreshPrompt(canMove: boolean): void {
    const store = useGameStore.getState();
    const [x, y, z] = this.position;
    // Through their own eyes, a player means whatever they are looking at.
    const ahead = store.settings.cameraView === 'first' ? this.camera.yaw : this.facing;
    const place = isOutdoors(this.zone)
      ? (placeAt(this.zone, x, z)?.name ?? null)
      : getZone(this.zone).name;
    if (place !== store.place) store.set({ place });
    if (!canMove) return;
    let best: Prompt | null = null;
    let bestScore = Infinity;
    // Prefer what is close and roughly ahead of the character.
    const consider = (
      ix: number,
      iz: number,
      radius: number,
      bias: number,
      make: () => Prompt,
    ): void => {
      const distance = distance2d(x, z, ix, iz);
      if (distance > radius) return;
      const angle =
        distance < 0.4 ? 0 : Math.abs(wrapAngle(Math.atan2(-(ix - x), -(iz - z)) - ahead));
      const score = distance + angle * 0.75 + bias;
      if (score < bestScore) {
        bestScore = score;
        best = make();
      }
    };
    if (store.connection === 'open')
      for (const item of getZone(this.zone).interactables) {
        if (Math.abs(item.y - y) > 2) continue;
        // From a chair, only the computer in front of it is within arm's reach.
        if (store.seated && item.kind !== 'computer') continue;
        const large = Math.max(0, item.radius - 2.4);
        const bias = item.kind === 'seat' ? 0.7 : item.kind === 'computer' ? -0.6 : -large;
        consider(item.x, item.z, item.radius, bias, () => ({
          id: item.id,
          kind: 'interactable',
          label: item.label,
          verb: item.kind === 'door' && this.openDoors.has(item.id) ? 'Close' : item.prompt,
        }));
      }
    for (const pickup of this.visiblePickups())
      consider(pickup.x, pickup.z, 2.2, -1.5, () => ({
        id: pickup.id,
        kind: 'pickup',
        label: pickup.label,
        verb: 'Pick up',
      }));
    for (const npc of getNpcs()) {
      if (npc.campus !== campusOf(this.zone)) continue;
      const pose = this.npcPoseNow(npc);
      if (!pose || pose.zone !== this.zone || Math.abs(pose.y - y) > 2) continue;
      consider(pose.x, pose.z, NPC_REACH, npc.named ? -0.8 : 0.5, () => ({
        id: npc.id,
        kind: 'npc',
        label: npc.name,
        verb: 'Talk',
      }));
    }
    for (const remote of this.remotes.values()) {
      if (!this.isPresent(remote)) continue;
      const at = remote.motion.sample(this.remoteTime);
      if (at && Math.abs(at.y - y) < 2)
        consider(at.x, at.z, 2.4, 0.3, () => ({
          id: remote.info.id,
          kind: 'player',
          label: remote.info.name,
          verb: 'View',
        }));
    }
    const next = best as Prompt | null;
    const current = store.prompt;
    if (next?.id !== current?.id || next?.verb !== current?.verb) store.set({ prompt: next });
  }

  /** Destination the guide line should lead to: a pin wins over the tracked quest. */
  target(): (Target & { label: string; source: 'pin' | 'quest' | 'friend' }) | null {
    const { waypoint, followQuest, progress } = useGameStore.getState();
    if (waypoint) return waypoint;
    if (!followQuest) return null;
    const tracked = trackedStep(progress);
    if (!tracked) return null;
    const [x, , z] = this.position;
    const target = stepTarget(tracked.step, this.zone, [x, z], (npc) => this.npcPoseNow(npc));
    return target ? { ...target, label: tracked.step.text, source: 'quest' } : null;
  }

  private refreshRoute(): void {
    const target = this.target();
    const [x, y, z] = this.position;
    if (!target) {
      this.route = null;
      this.routeKey = '';
      return;
    }
    const floor = floorAt(this.zone, y);
    const key = `${this.zone}:${target.zone}:${target.floor}:${target.x.toFixed(1)}:${target.z.toFixed(1)}`;
    const trimmed = this.route && key === this.routeKey ? advanceRoute(this.route, x, y, z) : null;
    this.route = trimmed ?? planRoute({ zone: this.zone, x, z, floor }, target);
    this.routeKey = key;
    if (
      this.route &&
      target.zone === this.zone &&
      target.floor === floor &&
      this.route.length < 2.5 &&
      target.source !== 'quest'
    ) {
      useGameStore.setState({ waypoint: null });
      useGameStore.getState().toast('info', 'You made it', target.label);
      this.route = null;
    }
  }
}

/** Lets test builds look at a chosen hour. Always zero in production builds. */
export const clockShift = { value: 0 };

let current: GameClient | null = null;
export const getClient = (): GameClient | null => current;
export function setClient(client: GameClient | null): void {
  current?.dispose();
  current = client;
}
