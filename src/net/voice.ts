import { pathOf, Reverb, type Space, Spot } from '../game/audio/acoustics';
import { voiceGain } from '../../shared/social/proximity';
import type { ClientMessage, ServerMessage, VoiceSignal } from '../../shared/protocol/messages';
import type { VoiceStatus } from '../state/store';
import { loudness, micFailure, mouthShape, openMicrophone, type MicState } from './microphone';

type VoiceMessage = Extract<ServerMessage, { t: 'voice-peers' | 'rtc' }>;

export interface IceSettings {
  /** STUN and TURN servers with short-lived credentials. */
  iceServers: RTCIceServer[];
  /** Everything goes through the relay, so players never learn each other's address. */
  relayOnly: boolean;
}

export type LinkState = 'connecting' | 'connected' | 'failed';
export interface VoiceLink {
  state: LinkState;
  /** Whether they can speak, or only listen. */
  mic: boolean;
}

/** Where a speaker is, from the listener's ear, in metres. */
export interface VoicePlace {
  dx: number;
  dy: number;
  dz: number;
  distance: number;
  /** There is a wall between them. */
  blocked: boolean;
}

export interface VoiceHost {
  send: (message: ClientMessage) => void;
  ice: () => Promise<IceSettings>;
  /** Offset of a player from the listener, or null when they are out of sight. */
  locate: (playerId: string) => VoicePlace | null;
  listenerYaw: () => number;
  /** The room the listener stands in. */
  space: () => Space;
  options: () => {
    microphoneId: string;
    speakerId: string;
    pushToTalk: boolean;
    volume: number;
    muted: boolean;
    isMuted: (playerId: string) => boolean;
    volumeOf: (playerId: string) => number;
  };
  onStatus: (status: VoiceStatus, detail?: string) => void;
  onMic: (mic: MicState) => void;
  onLinks: (links: Record<string, VoiceLink>) => void;
  /** The browser holds sound back until the player clicks or presses a key. */
  onBlocked: (blocked: boolean) => void;
  /** A moderator took this player's voice away for now. */
  onRestricted: (restricted: boolean) => void;
  onSpeaking: (speakers: Record<string, boolean>) => void;
  onTalking: (talking: boolean) => void;
}

/** What the voice check shows about one neighbour. */
export interface LinkReport extends VoiceLink {
  id: string;
  route: 'direct' | 'relay' | null;
  /** Kilobytes of sound received so far. */
  received: number;
  /** Share of packets that never arrived, 0 to 1. */
  lost: number;
  /** Round trip in milliseconds. */
  delay: number | null;
  /** Loudness as it arrives, before distance. */
  level: number;
  gain: number;
}

interface Peer {
  id: string;
  connection: RTCPeerConnection;
  initiator: boolean;
  mic: boolean;
  sender: RTCRtpSender | null;
  /** Signals are handled one at a time, in order. */
  queue: Promise<void>;
  candidates: RTCIceCandidateInit[];
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode | null;
  analyser: AnalyserNode | null;
  gain: GainNode | null;
  spot: Spot | null;
  level: number;
  attempts: number;
  /** When the link was last known to work, or first tried. */
  since: number;
  retryAt: number;
}

/** A first connection gets this long before it is tried again. */
const PATIENCE_MS = 10_000;
/** Credentials last an hour; new ones are fetched well before that. */
const ICE_AGE_MS = 30 * 60_000;
const FAILED_AFTER_MS = 20_000;

export const voiceSupported = (): boolean =>
  typeof RTCPeerConnection !== 'undefined' && typeof AudioContext !== 'undefined';

/** Every connection writes its own session number into its descriptions. */
const sessionOf = (sdp: string | undefined): string | undefined =>
  /^o=\S+ (\S+)/m.exec(sdp ?? '')?.[1];

/**
 * Proximity voice over peer connections. The server decides who may hear whom and relays only
 * connection setup; audio never touches it and is never recorded. Nothing here runs until the
 * player turns voice on. Listening needs no microphone and no permission: whoever has none, or
 * refuses it, still hears everybody.
 *
 * The microphone goes in and out by swapping the sending track, so nothing is renegotiated. Only
 * one side of a pair, chosen by the server, ever makes an offer; it also keeps trying when the
 * link breaks, for as long as the two stand together.
 */
export class VoiceChat {
  private readonly peers = new Map<string, Peer>();
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private reverb: Reverb | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private ice: IceSettings = { iceServers: [], relayOnly: false };
  private iceAt = 0;
  private timer = 0;
  private holding = false;
  private talking = false;
  private speaking: Record<string, boolean> = {};
  private links = '{}';
  private blocked = false;
  private mic: MicState = 'off';
  private readonly samples = new Uint8Array(256);
  private active = false;
  private generation = 0;

  constructor(private readonly host: VoiceHost) {}

  get isActive(): boolean {
    return this.active;
  }

  get peerCount(): number {
    return this.peers.size;
  }

  /** Everything the player hears of others, mixed. Tests and the voice check listen in here. */
  get mix(): GainNode | null {
    return this.output;
  }

  /** Call this from a click: browsers only let sound start from one. */
  async start(withMicrophone = true): Promise<void> {
    if (this.active) return;
    if (!voiceSupported()) return this.host.onStatus('unsupported');
    const generation = (this.generation += 1);
    this.active = true;
    this.host.onStatus('starting');
    this.context = new AudioContext();
    this.output = this.context.createGain();
    this.output.connect(this.context.destination);
    this.reverb = new Reverb(this.context, this.output);
    this.wake();
    try {
      // Without these the relay-only rule could not be kept, so there is no going on alone.
      const ice = await this.host.ice();
      if (generation !== this.generation) return;
      this.ice = ice;
      this.iceAt = performance.now();
    } catch {
      if (generation !== this.generation) return;
      this.stop();
      return this.host.onStatus('error', 'Voice could not reach the server. Try again.');
    }
    await this.applySpeaker();
    if (generation !== this.generation) return;
    this.timer = window.setInterval(() => this.update(), 100);
    navigator.mediaDevices?.addEventListener('devicechange', this.onDevices);
    window.addEventListener('pointerdown', this.wake);
    window.addEventListener('keydown', this.wake);
    this.announce();
    this.host.onStatus('on');
    if (withMicrophone) await this.openMicrophone();
  }

  stop(): void {
    this.generation += 1;
    if (this.active) this.host.send({ t: 'voice', enabled: false, mic: false });
    this.active = false;
    window.clearInterval(this.timer);
    navigator.mediaDevices?.removeEventListener('devicechange', this.onDevices);
    window.removeEventListener('pointerdown', this.wake);
    window.removeEventListener('keydown', this.wake);
    for (const peer of [...this.peers.values()]) this.remove(peer);
    this.releaseMicrophone();
    this.setMic('off');
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.output = null;
    this.reverb = null;
    this.holding = false;
    this.speaking = {};
    this.host.onSpeaking({});
    this.setBlocked(false);
    this.host.onRestricted(false);
    this.showLinks();
    this.host.onStatus('off');
  }

  /** After a reconnect, picks voice up where it was. Every old peer connection is stale by then. */
  rejoin(): void {
    if (!this.active) return;
    for (const peer of [...this.peers.values()]) this.remove(peer);
    this.announce();
  }

  private announce(): void {
    this.host.send({ t: 'voice', enabled: true, mic: this.stream !== null });
  }

  // Microphone

  /** Asks for the microphone. Whatever comes of it, listening goes on. */
  async openMicrophone(): Promise<void> {
    if (!this.active || this.mic === 'asking') return;
    const { generation } = this;
    const had = this.stream !== null;
    if (!had) this.setMic('asking');
    try {
      const stream = await openMicrophone(this.host.options().microphoneId);
      if (generation !== this.generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.useStream(stream);
      this.setMic('on');
      if (!had) this.announce();
    } catch (error) {
      if (generation !== this.generation) return;
      this.releaseMicrophone();
      this.setMic(micFailure(error));
      if (had) this.announce();
    }
  }

  /** Goes on listening without a microphone. */
  closeMicrophone(): void {
    if (!this.active || !this.stream) return;
    this.releaseMicrophone();
    this.setMic('off');
    this.announce();
  }

  private setMic(mic: MicState): void {
    this.mic = mic;
    this.host.onMic(mic);
  }

  private releaseMicrophone(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.micSource?.disconnect();
    this.micSource = null;
    this.micAnalyser = null;
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(null);
    this.setTalking(false);
  }

  private useStream(stream: MediaStream): void {
    if (!this.context) return;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.micSource?.disconnect();
    this.stream = stream;
    const [track] = stream.getAudioTracks();
    track.enabled = false;
    track.onended = () => {
      if (this.active && this.stream === stream) void this.openMicrophone();
    };
    this.micSource = this.context.createMediaStreamSource(stream);
    this.micAnalyser = this.context.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.micSource.connect(this.micAnalyser);
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(track);
  }

  /** Swaps to the microphone chosen in the settings without dropping anyone. */
  async changeMicrophone(): Promise<void> {
    if (this.stream) await this.openMicrophone();
  }

  async applySpeaker(): Promise<void> {
    await sendTo(this.context, this.host.options().speakerId);
  }

  private readonly onDevices = (): void => {
    const [track] = this.stream?.getAudioTracks() ?? [];
    // A microphone came back, or the one in use went away.
    if (this.mic === 'missing' || track?.readyState === 'ended') void this.openMicrophone();
  };

  /** Push-to-talk key state. */
  private padDown = false;

  /** The controller reports every frame, so only a change counts. */
  holdPad(down: boolean): void {
    if (down === this.padDown) return;
    this.padDown = down;
    this.hold(down);
  }

  hold(down: boolean): void {
    this.holding = down;
    if (this.active) this.updateMicrophone();
  }

  // Connections

  receive(message: VoiceMessage): void {
    if (!this.active) return;
    if (message.t === 'voice-peers') {
      this.host.onRestricted(message.restricted);
      const wanted = new Map(message.peers.map((peer) => [peer.id, peer]));
      for (const peer of [...this.peers.values()]) if (!wanted.has(peer.id)) this.remove(peer);
      for (const { id, initiator, mic } of wanted.values()) {
        const peer = this.peers.get(id);
        if (peer) peer.mic = mic;
        else this.add(id, initiator, mic);
      }
      this.showLinks();
      return;
    }
    const peer = this.peers.get(message.from);
    if (peer) peer.queue = peer.queue.then(() => this.signal(message.from, message.signal));
  }

  private add(id: string, initiator: boolean, mic: boolean, attempts = 0): Peer {
    const connection = new RTCPeerConnection({
      iceServers: this.ice.iceServers,
      iceTransportPolicy: this.ice.relayOnly ? 'relay' : 'all',
    });
    const element = new Audio();
    element.muted = true;
    const now = performance.now();
    const peer: Peer = {
      id,
      connection,
      initiator,
      mic,
      sender: null,
      queue: Promise.resolve(),
      candidates: [],
      element,
      source: null,
      analyser: null,
      gain: null,
      spot: null,
      level: 0,
      attempts,
      since: now,
      retryAt: now + PATIENCE_MS,
    };
    this.peers.set(id, peer);
    connection.onicecandidate = ({ candidate }) => {
      if (candidate)
        this.host.send({
          t: 'rtc',
          to: id,
          signal: {
            type: 'candidate',
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex,
          },
        });
    };
    connection.ontrack = ({ track }) => this.play(peer, new MediaStream([track]));
    connection.onconnectionstatechange = () => {
      const wait = { failed: 1000 * 2 ** Math.min(peer.attempts, 5) - 1000, disconnected: 4000 };
      const state = connection.connectionState;
      if (state === 'connected') peer.attempts = 0;
      if (state === 'failed' || state === 'disconnected')
        peer.retryAt = performance.now() + wait[state];
    };
    if (initiator) {
      // Sending and receiving from the start, with or without a microphone to send from.
      peer.sender = connection.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      this.feed(peer);
      peer.queue = peer.queue.then(() => this.offer(peer, false));
    }
    return peer;
  }

  private feed(peer: Peer): void {
    const [track] = this.stream?.getAudioTracks() ?? [];
    if (track) void peer.sender?.replaceTrack(track);
  }

  private async offer(peer: Peer, iceRestart: boolean): Promise<void> {
    try {
      const offer = await peer.connection.createOffer({ iceRestart });
      await peer.connection.setLocalDescription(offer);
      this.host.send({ t: 'rtc', to: peer.id, signal: { type: 'offer', sdp: offer.sdp ?? '' } });
    } catch {
      // The next attempt starts over with a new connection.
      peer.attempts = Math.max(peer.attempts, 1);
    }
  }

  /** Networks change under people. The offering side tries again: first new routes, then afresh. */
  private retry(peer: Peer): void {
    const attempts = peer.attempts + 1;
    const wait = Math.min(PATIENCE_MS * attempts, 60_000);
    if (attempts === 1) {
      peer.attempts = attempts;
      peer.retryAt = performance.now() + wait;
      peer.connection.setConfiguration({
        iceServers: this.ice.iceServers,
        iceTransportPolicy: this.ice.relayOnly ? 'relay' : 'all',
      });
      peer.queue = peer.queue.then(() => this.offer(peer, true));
      return;
    }
    this.remove(peer);
    const fresh = this.add(peer.id, true, peer.mic, attempts);
    fresh.since = peer.since;
    fresh.retryAt = performance.now() + wait;
  }

  private async signal(from: string, signal: VoiceSignal): Promise<void> {
    let peer = this.peers.get(from);
    if (!peer) return;
    try {
      if (signal.type === 'candidate') {
        const candidate = {
          candidate: signal.candidate,
          sdpMid: signal.sdpMid,
          sdpMLineIndex: signal.sdpMLineIndex,
        };
        if (peer.connection.remoteDescription) await peer.connection.addIceCandidate(candidate);
        else peer.candidates.push(candidate);
        return;
      }
      if (signal.type === 'offer') {
        if (peer.initiator) return;
        const known = sessionOf(peer.connection.remoteDescription?.sdp);
        if (known && known !== sessionOf(signal.sdp)) {
          // They started over, so this side does too.
          const { since, mic, queue } = peer;
          this.remove(peer);
          peer = Object.assign(this.add(from, false, mic), { since, queue });
        }
      }
      const { connection } = peer;
      await connection.setRemoteDescription(signal);
      for (const candidate of peer.candidates.splice(0))
        await connection.addIceCandidate(candidate).catch(() => undefined);
      if (signal.type === 'answer') return;
      for (const transceiver of connection.getTransceivers()) {
        transceiver.direction = 'sendrecv';
        peer.sender = transceiver.sender;
      }
      this.feed(peer);
      await connection.setLocalDescription(await connection.createAnswer());
      this.host.send({
        t: 'rtc',
        to: from,
        signal: { type: 'answer', sdp: connection.localDescription?.sdp ?? '' },
      });
    } catch {
      // A stale signal from an earlier attempt; the next offer replaces it.
    }
  }

  private play(peer: Peer, stream: MediaStream): void {
    if (!this.context || !this.output) return;
    // Chromium only feeds remote audio into Web Audio while an element is also consuming it.
    peer.element.srcObject = stream;
    void peer.element.play().catch(() => undefined);
    peer.source?.disconnect();
    peer.gain?.disconnect();
    peer.spot?.free();
    peer.source = this.context.createMediaStreamSource(stream);
    peer.analyser = this.context.createAnalyser();
    peer.analyser.fftSize = 256;
    peer.gain = this.context.createGain();
    peer.gain.gain.value = 0;
    // A voice comes from where its speaker stands, and fills the room both are in.
    peer.spot = new Spot(this.context, this.output, this.reverb?.input);
    peer.source.connect(peer.analyser);
    peer.source.connect(peer.gain).connect(peer.spot.input);
  }

  private remove(peer: Peer): void {
    this.peers.delete(peer.id);
    peer.connection.onconnectionstatechange = null;
    peer.connection.onicecandidate = null;
    peer.connection.ontrack = null;
    peer.connection.close();
    peer.source?.disconnect();
    peer.gain?.disconnect();
    peer.spot?.free();
    peer.element.srcObject = null;
  }

  // Ten times a second

  private setTalking(talking: boolean): void {
    if (talking === this.talking) return;
    this.talking = talking;
    this.host.onTalking(talking);
  }

  private updateMicrophone(): void {
    const { pushToTalk, muted } = this.host.options();
    const [track] = this.stream?.getAudioTracks() ?? [];
    const open = Boolean(track) && !muted && (pushToTalk ? this.holding : true);
    if (track) track.enabled = open;
    const level = this.micAnalyser ? loudness(this.micAnalyser, this.samples) : 0;
    this.setTalking(open && (pushToTalk || level > 0.02));
  }

  private setBlocked(blocked: boolean): void {
    if (blocked === this.blocked) return;
    this.blocked = blocked;
    this.host.onBlocked(blocked);
  }

  /** Sound may only start, or go on after the system paused it, from a click or a key. */
  private readonly wake = (): void => {
    if (this.context && this.context.state !== 'running')
      void this.context.resume().catch(() => undefined);
  };

  /** Volume a player is currently heard at, 0 when they are not connected. */
  gainOf(id: string): number {
    return this.peers.get(id)?.gain?.gain.value ?? 0;
  }

  /** How to draw the mouth of somebody who is talking, or of the player with no id. */
  mouthOf(id?: string): { open: number; wide: number } | null {
    if (id === undefined)
      return this.talking && this.micAnalyser ? mouthShape(this.micAnalyser, this.samples) : null;
    const peer = this.peers.get(id);
    return peer?.analyser && this.speaking[id] ? mouthShape(peer.analyser, this.samples) : null;
  }

  private linkOf(peer: Peer): VoiceLink {
    const connected = peer.connection.connectionState === 'connected';
    const long = performance.now() - peer.since > FAILED_AFTER_MS;
    return { state: connected ? 'connected' : long ? 'failed' : 'connecting', mic: peer.mic };
  }

  private showLinks(): void {
    const links = Object.fromEntries(
      [...this.peers.values()].map((peer) => [peer.id, this.linkOf(peer)]),
    );
    const text = JSON.stringify(links);
    if (text === this.links) return;
    this.links = text;
    this.host.onLinks(links);
  }

  private async renewIce(now: number): Promise<void> {
    if (now - this.iceAt < ICE_AGE_MS) return;
    this.iceAt = now;
    const ice = await this.host.ice().catch(() => null);
    if (ice) this.ice = ice;
  }

  private update(): void {
    if (!this.context || !this.output) return;
    const now = performance.now();
    this.setBlocked(this.context.state !== 'running');
    this.wake();
    this.updateMicrophone();
    void this.renewIce(now);
    for (const peer of [...this.peers.values()]) {
      if (peer.connection.connectionState === 'connected') {
        peer.since = now;
        peer.retryAt = now + PATIENCE_MS;
      } else if (peer.initiator && now >= peer.retryAt) this.retry(peer);
    }
    this.showLinks();

    const options = this.host.options();
    const at = this.context.currentTime;
    this.output.gain.setTargetAtTime(options.volume, at, 0.05);
    this.reverb?.set(this.host.space());
    const speaking: Record<string, boolean> = {};
    for (const peer of this.peers.values()) {
      const place = this.host.locate(peer.id);
      const silenced = options.isMuted(peer.id);
      const path = place && pathOf(place.distance, place.blocked);
      const gain =
        place && path && !silenced
          ? voiceGain(place.distance) * path.gain * options.volumeOf(peer.id)
          : 0;
      peer.gain?.gain.setTargetAtTime(gain, at, 0.08);
      if (place && path)
        peer.spot?.move(place.dx, place.dy, place.dz, this.host.listenerYaw(), path.cutoff, 0.08);
      const level = peer.analyser ? loudness(peer.analyser, this.samples) : 0;
      peer.level = Math.max(level, peer.level * 0.72);
      if (!silenced && gain > 0 && peer.level > 0.015) speaking[peer.id] = true;
    }
    const changed =
      Object.keys(speaking).length !== Object.keys(this.speaking).length ||
      Object.keys(speaking).some((id) => !this.speaking[id]);
    if (changed) {
      this.speaking = speaking;
      this.host.onSpeaking(speaking);
    }
  }

  /** The state of every link, for the voice check. */
  report(): Promise<LinkReport[]> {
    return Promise.all(
      [...this.peers.values()].map(async (peer) => {
        const report: LinkReport = {
          ...this.linkOf(peer),
          id: peer.id,
          route: null,
          received: 0,
          lost: 0,
          delay: null,
          level: peer.level,
          gain: this.gainOf(peer.id),
        };
        return { ...report, ...(await readStats(peer.connection).catch(() => ({}))) };
      }),
    );
  }
}

/** Sends a context's sound to a chosen output, where the browser can. */
export async function sendTo(context: AudioContext | null, speakerId: string): Promise<void> {
  const target = context as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
  await target?.setSinkId?.(speakerId).catch(() => undefined);
}

interface Stat {
  id: string;
  type: string;
  kind?: string;
  bytesReceived?: number;
  packetsReceived?: number;
  packetsLost?: number;
  nominated?: boolean;
  state?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  candidateType?: string;
  currentRoundTripTime?: number;
}

async function readStats(
  connection: RTCPeerConnection,
): Promise<Pick<LinkReport, 'route' | 'received' | 'lost' | 'delay'>> {
  const stats = new Map<string, Stat>();
  (await connection.getStats()).forEach((stat: Stat) => stats.set(stat.id, stat));
  const all = [...stats.values()];
  const sound = all.find((stat) => stat.type === 'inbound-rtp' && stat.kind === 'audio');
  const pair = all.find(
    (stat) => stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded',
  );
  const ends = [pair?.localCandidateId, pair?.remoteCandidateId].map((id) => stats.get(id ?? ''));
  const lost = Math.max(0, sound?.packetsLost ?? 0);
  const packets = lost + (sound?.packetsReceived ?? 0);
  return {
    route: !pair ? null : ends.some((end) => end?.candidateType === 'relay') ? 'relay' : 'direct',
    received: Math.round((sound?.bytesReceived ?? 0) / 1000),
    lost: packets > 0 ? lost / packets : 0,
    delay:
      pair?.currentRoundTripTime === undefined
        ? null
        : Math.round(pair.currentRoundTripTime * 1000),
  };
}
