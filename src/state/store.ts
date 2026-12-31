import type { WeatherKind } from '../../shared/env/clock';
import { readNotes, type Note } from './planner';
import type { MicState } from '../net/microphone';
import type { VoiceLink } from '../net/voice';
import { create } from 'zustand';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  QUALITY_PRESETS,
  type GraphicsQuality,
  type Settings,
} from '../../shared/core/settings';
import { startingQuality, timeDrawing } from '../game/rendering';
import { emptyProgress, type Progress } from '../../shared/activities/quests';
import type { Inventory } from '../../shared/activities/items';
import type { FriendsView, GroupsView, Me, NotificationView } from '../../shared/protocol/api';
import type {
  Gathering,
  BusSpot,
  ChatMessage,
  PublicPlayer,
  ServerMessage,
  ToastKind,
} from '../../shared/protocol/messages';
import type { Arrival } from '../../shared/traffic/Traffic';
import type { Duet } from '../../shared/protocol/binary';
import type { VehicleKind } from '../../shared/traffic/kinds';
import type { CampusId, ZoneId } from '../../shared/world/types';

/**
 * Lifecycle: BOOTING -> MAIN_MENU -> LOADING -> PLAYING <-> PAUSED, with ERROR reachable from anywhere.
 * Panels sit on top of PLAYING and take keyboard focus without stopping the world.
 */
export type Phase = 'BOOTING' | 'MAIN_MENU' | 'LOADING' | 'PLAYING' | 'PAUSED' | 'ERROR';
export type MenuScreen =
  | 'home'
  | 'login'
  | 'register'
  | 'guest'
  | 'forgot'
  | 'reset'
  | 'verify'
  | 'check-email'
  | 'characters'
  | 'creator'
  | 'worlds'
  | 'credits'
  | 'admin';
export type Panel =
  | 'settings'
  | 'controls'
  | 'map'
  | 'journal'
  | 'backpack'
  | 'social'
  | 'profile'
  | 'shop'
  | 'events'
  | 'emotes'
  | 'wardrobe'
  | 'report'
  | 'feedback'
  | 'voice'
  | 'account'
  | 'lift'
  | 'phone';

export type PhoneApp =
  'maps' | 'messages' | 'camera' | 'friends' | 'calendar' | 'shuttle' | 'weather' | 'settings';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
}

export interface Prompt {
  id: string;
  kind: 'interactable' | 'pickup' | 'npc' | 'player' | 'vehicle' | 'leave' | 'gesture' | 'ball';
  label: string;
  verb: string;
}

/** Somebody nearby wants to shake hands, or more. */
export interface Offer {
  from: string;
  name: string;
  kind: Duet;
  until: number;
}
export const DUET_NAMES: Record<Duet, string> = {
  handshake: 'Shake hands',
  'high-five': 'High five',
  'fist-bump': 'Fist bump',
  hug: 'Hug',
};

/** What the player sits in or on. */
export interface RideInfo {
  vehicle: number;
  kind: VehicleKind;
  driving: boolean;
  mph: number;
  /** Where a shuttle stops next. */
  next: string | null;
}

export interface Waypoint {
  zone: ZoneId;
  x: number;
  z: number;
  floor: number;
  label: string;
  /** Set by the player, or following the tracked quest or a friend. */
  source: 'pin' | 'quest' | 'friend';
}

export type PhotoLook = 'natural' | 'warm' | 'cool' | 'faded' | 'mono';
/** Moves the camera makes by itself. */
export const SHOTS = ['orbit', 'push', 'rise', 'marks'] as const;
export type Shot = (typeof SHOTS)[number];
/** A view the player wants the camera to pass through. */
export interface PhotoMark {
  at: readonly [number, number, number];
  yaw: number;
  pitch: number;
}

export interface PhotoSettings {
  /** The camera moves by itself, as `shot` says. */
  drift: boolean;
  shot?: Shot;
  marks?: readonly PhotoMark[];
  /** Degrees the picture leans. */
  tilt?: number;
  /** Lines that divide the view in thirds. They are not in the picture. */
  grid?: boolean;
  /** Light of another hour, and other weather, for this player's camera only. */
  hour?: number | undefined;
  weather?: WeatherKind | undefined;
  fov: number;
  /** Held at arm's length and pointed back at the player. */
  selfie?: boolean;
  look?: PhotoLook;
  /** Stops brighter or darker. */
  exposure?: number;
  /** How far the lens is open: 0 keeps everything sharp, 1 blurs all but the subject. */
  aperture?: number;
}

export type VoiceStatus = 'off' | 'starting' | 'on' | 'unsupported' | 'error';
export type SettingsTab = 'graphics' | 'controls' | 'sound' | 'voice' | 'comfort';

type Dialogue = Extract<ServerMessage, { t: 'dialogue' }>;
type MinigameState = Extract<ServerMessage, { t: 'minigame' }>['view'];
type MinigameResult = Extract<ServerMessage, { t: 'minigame-end' }>;

const SETTINGS_KEY = 'owlworld.settings.v1';

let suited: GraphicsQuality | undefined;

/** Defaults, with graphics that suit this computer. Measured once per visit. */
function freshSettings(): Settings {
  suited ??= startingQuality(timeDrawing());
  return { ...DEFAULT_SETTINGS, graphicsQuality: suited, ...QUALITY_PRESETS[suited] };
}

export function readSettings(): Settings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    return stored === null ? freshSettings() : mergeSettings(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage is optional.
  }
}

export const hasStoredSettings = (): boolean => {
  try {
    return localStorage.getItem(SETTINGS_KEY) !== null;
  } catch {
    return false;
  }
};

export interface GameStore {
  phase: Phase;
  error: { title: string; message: string } | null;
  menu: MenuScreen;
  panel: Panel | null;
  /** Who the profile or report panel is about. */
  subject: { id: string; name: string } | null;
  /** Floors offered by the lift the player is standing at. */
  lift: { floor: number; floors: number } | null;
  settings: Settings;
  loading: { fraction: number; label: string };
  sessionId: number;
  /** False while the browser has taken the 3D context away. */
  graphicsReady: boolean;

  serverAvailable: boolean | null;
  me: Me | null;
  guestsAllowed: boolean;
  /** A private test: new accounts need an invitation. */
  inviteOnly: boolean;
  /** The code from an invitation link. */
  invite: string;
  /** Character being edited, `new` for a fresh one, or `solo` for the offline save. */
  editing: string | null;
  /** Campus the next visit starts on, or null to carry on where the character was. */
  campus: CampusId | null;
  /** Character the next visit uses. */
  characterId: string | null;
  /** Token from an emailed link. */
  linkToken: string | null;
  /** Email address to show on the check-your-inbox screen. */
  pendingEmail: string;
  /** CPU rendering: skip the live menu backdrop. */
  softwareRenderer: boolean;
  /** The live menu backdrop failed once, so the menu keeps to its still picture. */
  stillMenu: boolean;

  connection: 'idle' | 'connecting' | 'open' | 'reconnecting';
  retry: { attempt: number; retryInMs: number } | null;
  online: boolean;
  world: { id: string; name: string; capacity: number } | null;
  self: PublicPlayer | null;
  roster: Record<string, PublicPlayer>;
  zone: ZoneId;
  transitioning: boolean;
  progress: Progress;
  inventory: Inventory;

  prompt: Prompt | null;
  place: string | null;
  dialogue: Dialogue | null;
  notice: { title: string; text: string } | null;
  minigame: MinigameState | null;
  minigameResult: MinigameResult | null;
  toasts: Toast[];
  waypoint: Waypoint | null;
  followQuest: boolean;
  seated: boolean;
  ride: RideInfo | null;
  offer: Offer | null;
  /** What other players are getting people together for. */
  gatherings: Gathering[];
  notes: Note[];
  /** The app on the phone's screen, or null for its home screen. */
  phoneApp: PhoneApp | null;
  /** When shuttles come, as last asked. */
  arrivals: { campus: CampusId; at: number; list: Arrival[]; buses: BusSpot[] } | null;
  /** Set while taking a photo: the lens, the film, and whether the camera drifts by itself. */
  photo: PhotoSettings | null;

  chat: ChatMessage[];
  chatOpen: boolean;
  chatChannel: { kind: 'local' } | { kind: 'group' } | { kind: 'dm'; id: string; name: string };
  unread: Record<string, number>;
  settingsTab: SettingsTab;
  friends: FriendsView | null;
  groups: GroupsView | null;
  notifications: NotificationView[];

  voice: VoiceStatus;
  voiceDetail: string | null;
  /** The microphone, apart from voice itself: without one the player still listens. */
  voiceMic: MicState;
  /** Everyone the server has paired this player with. */
  voiceLinks: Record<string, VoiceLink>;
  voiceBlocked: boolean;
  voiceRestricted: boolean;
  voiceMuted: boolean;
  talking: boolean;
  speakers: Record<string, boolean>;
  mutedPlayers: Record<string, boolean>;
  playerVolumes: Record<string, number>;

  setPhase: (phase: Phase) => void;
  fail: (title: string, message: string) => void;
  /** 3D failed. Behind the menu that only costs the moving backdrop; in the game it ends the visit. */
  failScene: (title: string, message: string) => void;
  setMenu: (menu: MenuScreen) => void;
  openPanel: (panel: Panel | null, subject?: { id: string; name: string }) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  applyPreset: (quality: GraphicsQuality) => void;
  resetSettings: () => void;
  restartSession: () => void;
  toast: (kind: ToastKind, title: string, body?: string) => void;
  dismissToast: (id: number) => void;
  set: (patch: Partial<GameStore>) => void;
}

let toastId = 0;

/** World state that must not leak from one visit into the next. */
export const freshSession = () => ({
  panel: null,
  subject: null,
  lift: null,
  connection: 'idle' as const,
  retry: null,
  self: null,
  world: null,
  roster: {},
  zone: 'kennesaw' as ZoneId,
  transitioning: false,
  progress: emptyProgress(),
  inventory: {},
  prompt: null,
  gatherings: [] as Gathering[],
  phoneApp: null,
  place: null,
  dialogue: null,
  notice: null,
  minigame: null,
  minigameResult: null,
  waypoint: null,
  followQuest: true,
  seated: false,
  ride: null,
  offer: null,
  arrivals: null,
  photo: null,
  chat: [],
  chatOpen: false,
  chatChannel: { kind: 'local' as const },
  unread: {},
  settingsTab: 'graphics' as SettingsTab,
  voice: 'off' as VoiceStatus,
  voiceDetail: null,
  voiceMic: 'off' as MicState,
  voiceLinks: {},
  voiceBlocked: false,
  voiceRestricted: false,
  voiceMuted: false,
  talking: false,
  speakers: {},
});

export const useGameStore = create<GameStore>((set) => ({
  phase: 'BOOTING',
  error: null,
  menu: 'home',
  settings: readSettings(),
  notes: readNotes(),
  loading: { fraction: 0, label: 'Unlocking the gates' },
  sessionId: 0,
  graphicsReady: true,
  serverAvailable: null,
  me: null,
  guestsAllowed: true,
  inviteOnly: false,
  invite: '',
  editing: null,
  campus: null,
  characterId: null,
  linkToken: null,
  pendingEmail: '',
  softwareRenderer: false,
  stillMenu: false,
  online: false,
  toasts: [],
  friends: null,
  groups: null,
  notifications: [],
  mutedPlayers: {},
  playerVolumes: {},
  ...freshSession(),

  setPhase: (phase) => set({ phase, ...(phase === 'ERROR' ? {} : { error: null }) }),
  fail: (title, message) => set({ phase: 'ERROR', error: { title, message } }),
  failScene: (title, message) =>
    set(({ phase }) =>
      phase === 'MAIN_MENU' ? { stillMenu: true } : { phase: 'ERROR', error: { title, message } },
    ),
  setMenu: (menu) => set({ menu }),
  openPanel: (panel, subject) => set({ panel, ...(subject ? { subject } : {}) }),
  updateSettings: (patch) =>
    set((state) => {
      const settings = { ...state.settings, ...patch };
      persistSettings(settings);
      return { settings };
    }),
  applyPreset: (quality) =>
    set((state) => {
      const settings = { ...state.settings, graphicsQuality: quality, ...QUALITY_PRESETS[quality] };
      persistSettings(settings);
      return { settings };
    }),
  resetSettings: () => {
    const settings = freshSettings();
    persistSettings(settings);
    set({ settings });
  },
  restartSession: () => set((state) => ({ sessionId: state.sessionId + 1 })),
  toast: (kind, title, body) =>
    set((state) => {
      toastId += 1;
      const toast: Toast = { id: toastId, kind, title, ...(body ? { body } : {}) };
      return { toasts: [...state.toasts.slice(-3), toast] };
    }),
  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  set: (patch) => set(patch),
}));
