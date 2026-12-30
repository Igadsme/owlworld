import { z } from 'zod';
import type { MinigameView } from '../activities/minigames';
import type { Inventory } from '../activities/items';
import type { Progress } from '../activities/quests';
import { appearanceSchema, type Appearance } from '../core/appearance';
import type { WeatherKind } from '../env/clock';
import type { Arrival } from '../traffic/Traffic';
import type { CampusId, MinigameId, ZoneId } from '../world/types';
import { DUETS, EMOTES, type Duet } from './binary';

export const PROTOCOL_VERSION = 6;

/** Small get-togethers a player can call. The words are ours, so there is nothing to moderate. */
export const GATHERINGS = ['study', 'picnic', 'music', 'sport', 'photo', 'tour'] as const;
export type GatheringKind = (typeof GATHERINGS)[number];
/** Larger frames are dropped before parsing. SDP offers are the biggest legitimate message. */
export const MAX_MESSAGE_BYTES = 16 * 1024;

const id = z.string().min(1).max(64);
const uuid = z.uuid();

const signalSchema = z.union([
  z.strictObject({ type: z.enum(['offer', 'answer']), sdp: z.string().max(12_000) }),
  z.strictObject({
    type: z.literal('candidate'),
    candidate: z.string().max(1_000),
    sdpMid: z.string().max(64).nullable(),
    sdpMLineIndex: z.number().int().min(0).max(64).nullable(),
  }),
]);
export type VoiceSignal = z.infer<typeof signalSchema>;

/** Every JSON message a client may send. Unknown fields and types are rejected. */
export const clientMessageSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('interact'), id }),
  z.strictObject({ t: z.literal('talk'), npc: id }),
  z.strictObject({ t: z.literal('choose'), index: z.number().int().min(0).max(8) }),
  z.strictObject({ t: z.literal('end-talk') }),
  z.strictObject({ t: z.literal('stand') }),
  /** Get into the vehicle with this number, if it is near and has a free seat. */
  z.strictObject({ t: z.literal('board'), vehicle: z.number().int().min(0).max(254) }),
  z.strictObject({ t: z.literal('horn') }),
  /** Picks up the ball at the player's feet, or throws the one they hold. */
  z.strictObject({ t: z.literal('ball') }),
  /** Asks when the next shuttle comes to each stop. */
  z.strictObject({ t: z.literal('shuttles') }),
  z.strictObject({ t: z.literal('respawn') }),
  /** Ride the lift the player is standing at. Floors count from 0. */
  z.strictObject({ t: z.literal('lift'), floor: z.number().int().min(0).max(9) }),
  z.strictObject({ t: z.literal('emote'), emote: z.enum(EMOTES) }),
  /** Offers a gesture to somebody close by, or accepts the one they offered. */
  z.strictObject({ t: z.literal('gesture'), kind: z.enum(DUETS), to: id }),
  /** Join or leave a class or a club. */
  z.strictObject({
    t: z.literal('join'),
    what: z.enum(['class', 'club']),
    id,
    on: z.boolean(),
  }),
  /** Calls people together where the player stands, or ends that again. */
  z.strictObject({
    t: z.literal('gather'),
    kind: z.enum(GATHERINGS).nullable(),
    audience: z.enum(['everyone', 'group']),
  }),
  /** Asks everyone close by to look at the camera. */
  z.strictObject({ t: z.literal('photo-call') }),
  z.strictObject({
    t: z.literal('minigame'),
    input: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('answer'), option: z.number().int().min(0).max(5) }),
      z.strictObject({
        kind: z.literal('sequence'),
        pads: z.array(z.number().int().min(0).max(3)).max(12),
      }),
      z.strictObject({ kind: z.literal('tap'), at: z.number().min(0).max(120_000) }),
      z.strictObject({ kind: z.literal('finish') }),
    ]),
  }),
  z.strictObject({ t: z.literal('quit-minigame') }),
  z.strictObject({ t: z.literal('buy'), item: id }),
  z.strictObject({ t: z.literal('use'), item: id }),
  z.strictObject({ t: z.literal('quest'), action: z.enum(['start', 'track']), id }),
  z.strictObject({ t: z.literal('appearance'), appearance: appearanceSchema }),
  z.strictObject({
    t: z.literal('chat'),
    channel: z.enum(['local', 'group', 'dm']),
    to: uuid.optional(),
    text: z.string().min(1).max(500),
  }),
  /** `mic` is whether the player can speak; without it they only listen. */
  z.strictObject({ t: z.literal('voice'), enabled: z.boolean(), mic: z.boolean() }),
  z.strictObject({ t: z.literal('rtc'), to: uuid, signal: signalSchema }),
  z.strictObject({ t: z.literal('ping'), time: z.number() }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_MESSAGE_BYTES) return null;
  try {
    const result = clientMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export interface PublicPlayer {
  /** Entity id used in snapshots, unique within a world for the length of a connection. */
  entity: number;
  /** Stable account id. */
  id: string;
  name: string;
  appearance: Appearance;
  guest: boolean;
  staff: boolean;
}

export interface ChatMessage {
  id: string;
  channel: 'local' | 'group' | 'dm';
  from: { id: string; name: string };
  /** The other party of a direct message. */
  to?: string;
  text: string;
  at: number;
}

export type ToastKind = 'quest' | 'item' | 'achievement' | 'event' | 'info' | 'warning' | 'social';

/** Where a shuttle is, for maps. */
export interface BusSpot {
  vehicle: number;
  x: number;
  z: number;
}

/** From calling a group picture until it is taken, so that people can get into it. */
export const PHOTO_WAIT_MS = 3000;

export interface Gathering {
  /** The host, who can only hold one at a time. */
  host: string;
  name: string;
  kind: GatheringKind;
  audience: 'everyone' | 'group';
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  /** World time when it is over. */
  until: number;
  /** People there now, the host included. */
  here: number;
}

export type ServerMessage =
  | {
      t: 'welcome';
      protocol: number;
      self: PublicPlayer;
      world: { id: string; name: string; capacity: number };
      serverTime: number;
      weather?: WeatherKind;
      players: PublicPlayer[];
      zone: ZoneId;
      openDoors: string[];
      progress: Progress;
      inventory: Inventory;
      online: boolean;
    }
  | { t: 'player-join'; player: PublicPlayer }
  | { t: 'player-leave'; id: string }
  | { t: 'player-update'; player: PublicPlayer }
  | { t: 'zone'; zone: ZoneId; openDoors: string[] }
  | { t: 'door'; id: string; open: boolean }
  | { t: 'progress'; progress: Progress; inventory: Inventory }
  | { t: 'toast'; kind: ToastKind; title: string; body?: string }
  | {
      t: 'dialogue';
      npc: string;
      name: string;
      title: string;
      text: string;
      choices: string[];
      /** Somewhere they point out. */
      way?: { zone: ZoneId; x: number; z: number; label: string };
    }
  | { t: 'dialogue-end' }
  | { t: 'horn'; vehicle: number }
  /** The ball the player carries now, by its number in the zone. */
  | { t: 'holding'; ball: number | null }
  | { t: 'basket'; by: string; metres: number }
  /** Somebody would like to do this with the player. */
  | { t: 'gesture-offer'; from: string; name: string; kind: Duet }
  /** It is happening now. `with` is a player or somebody of the campus. */
  | { t: 'gesture'; with: string; kind: Duet }
  /** Every gathering the player may know about. */
  | { t: 'gatherings'; list: Gathering[] }
  /** Somebody is about to take a picture of everyone here. */
  | { t: 'photo-call'; from: string; name: string; inMs: number }
  | { t: 'shuttles'; campus: CampusId; arrivals: Arrival[]; buses: BusSpot[] }
  | { t: 'notice'; title: string; text: string }
  | { t: 'open'; panel: 'shop' | 'events' }
  | { t: 'open'; panel: 'lift'; floor: number; floors: number }
  | { t: 'minigame'; view: MinigameView }
  | { t: 'minigame-end'; game: MinigameId; score: number; feathers: number }
  | { t: 'goal'; by: string }
  | { t: 'chat'; message: ChatMessage }
  | { t: 'chat-error'; reason: string }
  /** Who to be connected with. `mic` says if they can speak; `restricted`, that a moderator muted you. */
  | {
      t: 'voice-peers';
      peers: { id: string; initiator: boolean; mic: boolean }[];
      restricted: boolean;
    }
  | { t: 'rtc'; from: string; signal: VoiceSignal }
  /** Something in the social graph changed; the client refetches the named list. */
  | { t: 'social'; what: 'friends' | 'groups' | 'notifications' | 'presence' }
  | { t: 'pong'; time: number; serverTime: number }
  | { t: 'kicked'; reason: 'replaced' | 'restricted' | 'shutdown' | 'full' | 'signed-out' };
