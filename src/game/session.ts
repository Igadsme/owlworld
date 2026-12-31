import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { mergeSettings } from '../../shared/core/settings';
import { emptyProgress } from '../../shared/activities/quests';
import type { FriendsView, GroupsView, Me, NotificationView } from '../../shared/protocol/api';
import { get, post, put, RequestError } from '../net/api';
import {
  clearSolo,
  OnlineTransport,
  readSolo,
  SoloTransport,
  writeSolo,
  type SoloSave,
  type Transport,
} from '../net/transport';
import { VoiceChat, type IceSettings } from '../net/voice';
import { freshSession, hasStoredSettings, useGameStore } from '../state/store';
import { spaceAt } from './audio/acoustics';
import { getAudio } from './audio/AudioEngine';
import { GameClient, getClient, setClient } from './client/GameClient';
import { getViewport, isSoftwareRenderer } from './scene/Viewport';

const CHARACTER_KEY = 'owlworld.character.v1';
const store = useGameStore;

let voice: VoiceChat | null = null;
export const getVoice = (): VoiceChat | null => voice;

const VOICE_KEY = 'owlworld.voice.v2';
type VoiceChoice = 'talk' | 'listen';

/** Turns voice on, explaining first what it does the first time in this browser. */
export function turnOnVoice(choice?: VoiceChoice): void {
  try {
    if (choice) localStorage.setItem(VOICE_KEY, choice);
    else {
      const stored = localStorage.getItem(VOICE_KEY);
      if (stored === 'talk' || stored === 'listen') choice = stored;
    }
  } catch {
    // Without storage the explanation simply shows every time.
  }
  if (choice) void voice?.start(choice === 'talk');
  else store.getState().openPanel('voice');
}

export const iceSettings = (): Promise<IceSettings> => get<IceSettings>('/api/voice/ice');

interface SessionView {
  me: Me | null;
  guests: boolean;
  inviteOnly?: boolean;
  verification: boolean;
}

/** Reads who is signed in. A missing server is normal: the campus still works solo. */
export async function refreshSession(): Promise<Me | null> {
  try {
    const session = await get<SessionView>('/api/session');
    const { me } = session;
    const remembered = localStorage.getItem(CHARACTER_KEY);
    const known =
      me?.characters.find((character) => character.id === remembered) ?? me?.characters[0];
    store.setState({
      me,
      serverAvailable: true,
      guestsAllowed: session.guests,
      inviteOnly: session.inviteOnly ?? false,
      characterId: known?.id ?? null,
    });
    return me;
  } catch (error) {
    if (error instanceof RequestError && error.status !== 0) {
      store.setState({ serverAvailable: true, me: null });
      return null;
    }
    store.setState({ serverAvailable: false, me: null });
    return null;
  }
}

export function chooseCharacter(id: string): void {
  try {
    localStorage.setItem(CHARACTER_KEY, id);
  } catch {
    // Only a convenience.
  }
  store.setState({ characterId: id });
}

/** First thing the page does: capabilities, saved settings, account, and emailed links. */
export async function boot(): Promise<void> {
  const software = isSoftwareRenderer();
  store.setState({ softwareRenderer: software });
  const firstVisit = !hasStoredSettings();
  if (firstVisit) {
    if (software) store.getState().applyPreset('low');
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      store.getState().updateSettings({ reducedMotion: true });
  }
  const link = new URLSearchParams(window.location.search);
  const me = await refreshSession();
  if (firstVisit && me?.settings) store.getState().updateSettings(mergeSettings(me.settings));
  const verify = link.get('verify');
  const reset = link.get('reset');
  const invite = link.get('invite');
  if (verify || reset || invite) {
    if (verify || reset)
      store.setState({ linkToken: verify ?? reset, menu: verify ? 'verify' : 'reset' });
    else if (!me && store.getState().inviteOnly)
      store.setState({ invite: invite?.slice(0, 40) ?? '', menu: 'register' });
    // The token should not linger in history or be sent along as a referrer.
    window.history.replaceState(null, '', window.location.pathname);
  }
  store.getState().setPhase('MAIN_MENU');
}

function launch(transport: Transport): void {
  store.setState({
    ...freshSession(),
    phase: 'LOADING',
    error: null,
    friends: null,
    groups: null,
    notifications: [],
    loading: getViewport()?.stage.loaded
      ? { fraction: 0.97, label: 'Straightening your collar' }
      : { fraction: 0, label: 'Opening the campus' },
  });
  const client = new GameClient(transport);
  setClient(client);
  getAudio().unlock();
  client.onSound = (sound) => {
    const [x, y, z] = client.position;
    getAudio().play(sound, { zone: client.zone, x, y, z });
    if (sound.type === 'horn') getViewport()?.stage.people.startle(...sound.at);
  };
  client.onSocial = (what) => void refreshSocial(what);
  voice?.stop();
  voice = transport.online ? createVoice(client) : null;
  client.mouthOf = (id) => voice?.mouthOf(id) ?? null;
  client.onVoice = (message) => voice?.receive(message);
  client.onPadTalk = (down) => voice?.holdPad(down);
  client.onRejoin = () => voice?.rejoin();
  client.onEnded = () => voice?.stop();
  client.start();
  if (transport.online) void refreshSocial('all');
}

export function enterWorld(world: string): void {
  const { characterId } = store.getState();
  if (!characterId) {
    store.setState({ menu: 'characters' });
    return;
  }
  launch(new OnlineTransport(world, characterId, store.getState().campus ?? undefined));
}

export function enterSolo(): void {
  const profile = readSolo();
  if (!profile) {
    store.setState({ editing: 'solo', menu: 'creator' });
    return;
  }
  launch(new SoloTransport(profile, store.getState().campus ?? undefined));
}

export function saveSoloCharacter(name: string, appearance: SoloSave['appearance']): void {
  const existing = readSolo();
  writeSolo({
    progress: emptyProgress(),
    inventory: {},
    save: null,
    ...existing,
    name,
    appearance,
  });
}

export const soloCharacter = (): Pick<SoloSave, 'name' | 'appearance'> =>
  readSolo() ?? { name: '', appearance: DEFAULT_APPEARANCE };

/** Ends the visit and returns to the menu. Progress is saved by the server or the solo sim. */
export async function leaveCampus(): Promise<void> {
  voice?.stop();
  voice = null;
  setClient(null);
  store.setState({ ...freshSession(), phase: 'MAIN_MENU', error: null, menu: 'home' });
  if (store.getState().me) await refreshSession();
}

/** Walks back to the gate without leaving. */
export function returnToGate(): void {
  getClient()?.respawn();
  store.getState().setPhase('PLAYING');
}

export function retryAfterError(): void {
  setClient(null);
  voice?.stop();
  voice = null;
  store.setState({ ...freshSession(), phase: 'MAIN_MENU', error: null, menu: 'home' });
  store.getState().restartSession();
}

export function resetSoloProgress(): void {
  clearSolo();
}

export async function signOut(): Promise<void> {
  await post('/api/auth/logout').catch(() => undefined);
  await leaveCampus();
  store.setState({ me: null, characterId: null, menu: 'home' });
}

export async function refreshSocial(what: string): Promise<void> {
  const { me } = store.getState();
  if (!me) return;
  const all = what === 'all';
  const jobs: Promise<void>[] = [];
  if (all || what === 'friends' || what === 'presence')
    jobs.push(get<FriendsView>('/api/friends').then((friends) => store.setState({ friends })));
  if (all || what === 'groups' || what === 'presence')
    jobs.push(get<GroupsView>('/api/group').then((groups) => store.setState({ groups })));
  if (all || what === 'notifications')
    jobs.push(
      get<NotificationView[]>('/api/notifications').then((notifications) => {
        const known = new Set(store.getState().notifications.map((item) => item.id));
        const fresh = notifications.filter((item) => !item.read && !known.has(item.id));
        store.setState({ notifications });
        if (!all) for (const item of fresh.slice(0, 2)) store.getState().toast('social', item.text);
      }),
    );
  await Promise.all(jobs.map((job) => job.catch(() => undefined)));
}

function createVoice(client: GameClient): VoiceChat {
  return new VoiceChat({
    send: (message) => client.send(message),
    ice: iceSettings,
    locate: (id) => {
      const remote = client.remotes.get(id);
      const at =
        remote && client.isPresent(remote) ? remote.motion.sample(client.remoteTime) : null;
      if (!at) return null;
      const dx = at.x - client.position[0];
      const dz = at.z - client.position[2];
      const dy = at.y - client.position[1];
      const [x, y, z] = client.position;
      const clear = client.collision.raycast([x, y + 1.6, z], [at.x, at.y + 1.6, at.z]);
      return { dx, dy, dz, distance: Math.hypot(dx, dy, dz), blocked: clear < 0.99 };
    },
    space: () => spaceAt(client.zone, ...client.position),
    listenerYaw: () => client.camera.yaw,
    options: () => {
      const state = store.getState();
      const { settings } = state;
      return {
        microphoneId: settings.microphoneId,
        speakerId: settings.speakerId,
        pushToTalk: settings.pushToTalk,
        volume: settings.volumeMaster * settings.volumeVoice,
        muted: state.voiceMuted,
        isMuted: (id) => Boolean(state.mutedPlayers[id]),
        volumeOf: (id) => state.playerVolumes[id] ?? 1,
      };
    },
    onStatus: (status, detail) => store.setState({ voice: status, voiceDetail: detail ?? null }),
    onMic: (voiceMic) => store.setState({ voiceMic }),
    onLinks: (voiceLinks) => store.setState({ voiceLinks }),
    onBlocked: (voiceBlocked) => store.setState({ voiceBlocked }),
    onRestricted: (voiceRestricted) => store.setState({ voiceRestricted }),
    onSpeaking: (speakers) => store.setState({ speakers }),
    onTalking: (talking) => store.setState({ talking }),
  });
}

let saveTimer = 0;
let synced = '';
/** Applies settings everywhere they matter and saves them to the account after a pause. */
export function watchSettings(): () => void {
  const apply = (): void => {
    const { settings, me } = store.getState();
    getAudio().setLevels({
      master: settings.volumeMaster,
      ambience: settings.volumeAmbience,
      effects: settings.volumeEffects,
    });
    document.documentElement.dataset.motion = settings.reducedMotion ? 'reduced' : 'full';
    document.documentElement.dataset.text = settings.largeText ? 'large' : 'normal';
    const body = JSON.stringify(settings);
    if (!me || body === synced) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      synced = body;
      put('/api/me/settings', settings).catch(() => {
        synced = '';
      });
    }, 1200);
  };
  apply();
  let { settings, me } = store.getState();
  synced = JSON.stringify(me?.settings ?? null);
  const stop = store.subscribe((state) => {
    if (state.settings === settings && state.me === me) return;
    const { microphoneId, speakerId } = settings;
    if (state.me !== me) synced = JSON.stringify(state.me?.settings ?? null);
    ({ settings, me } = state);
    apply();
    if (settings.microphoneId !== microphoneId) void voice?.changeMicrophone();
    if (settings.speakerId !== speakerId) void voice?.applySpeaker();
  });
  return () => {
    window.clearTimeout(saveTimer);
    stop();
  };
}
