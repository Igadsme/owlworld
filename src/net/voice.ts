import { voiceGain, voicePan } from '../../shared/social/proximity';
import type { ClientMessage, ServerMessage, VoiceSignal } from '../../shared/protocol/messages';
import type { VoiceStatus } from '../state/store';

type VoiceMessage = Extract<ServerMessage, { t: 'voice-peers' | 'rtc' }>;

export interface VoiceHost {
  send: (message: ClientMessage) => void;
  /** STUN and TURN servers with short-lived credentials. */
  iceServers: () => Promise<RTCIceServer[]>;
  /** Offset of a player from the listener, or null when they are out of sight. */
  locate: (playerId: string) => { dx: number; dz: number; distance: number } | null;
  listenerYaw: () => number;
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
  onSpeaking: (speakers: Record<string, boolean>) => void;
  onTalking: (talking: boolean) => void;
}

interface Peer {
  id: string;
  connection: RTCPeerConnection;
  initiator: boolean;
  polite: boolean;
  makingOffer: boolean;
  candidates: RTCIceCandidateInit[];
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode | null;
  analyser: AnalyserNode | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
  level: number;
  restarts: number;
}

export const voiceSupported = (): boolean =>
  typeof RTCPeerConnection !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/**
 * Proximity voice over direct peer connections. The server decides who may hear whom and relays
 * only connection setup; audio never touches it and is never recorded. Nothing here runs, and no
 * permission is requested, until the player turns voice on.
 */
export class VoiceChat {
  private readonly peers = new Map<string, Peer>();
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private ice: RTCIceServer[] = [];
  private timer = 0;
  private holding = false;
  private talking = false;
  private speaking: Record<string, boolean> = {};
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

  async start(): Promise<void> {
    if (this.active) return;
    if (!voiceSupported()) {
      this.host.onStatus('unsupported');
      return;
    }
    const generation = (this.generation += 1);
    this.active = true;
    this.host.onStatus('starting');
    try {
      const [stream, ice] = await Promise.all([
        this.capture(),
        this.host.iceServers().catch(() => []),
      ]);
      if (generation !== this.generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.ice = ice;
      this.context = new AudioContext();
      this.output = this.context.createGain();
      this.output.connect(this.context.destination);
      this.useStream(stream);
      await this.applySpeaker();
      this.timer = window.setInterval(() => this.update(), 100);
      navigator.mediaDevices.addEventListener('devicechange', this.onDevices);
      this.host.send({ t: 'voice', enabled: true });
      this.host.onStatus('on');
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop();
      const name = error instanceof DOMException ? error.name : '';
      this.host.onStatus(
        name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error',
        name === 'NotFoundError' ? 'No microphone was found.' : undefined,
      );
    }
  }

  stop(): void {
    this.generation += 1;
    if (this.active) this.host.send({ t: 'voice', enabled: false });
    this.active = false;
    window.clearInterval(this.timer);
    navigator.mediaDevices?.removeEventListener('devicechange', this.onDevices);
    for (const id of [...this.peers.keys()]) this.remove(id);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.micSource?.disconnect();
    this.micSource = null;
    this.micAnalyser = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.output = null;
    this.holding = false;
    this.setTalking(false);
    this.speaking = {};
    this.host.onSpeaking({});
    this.host.onStatus('off');
  }

  /** After a reconnect, picks voice up where it was. Every old peer connection is stale by then. */
  rejoin(): void {
    if (!this.active) return;
    for (const id of [...this.peers.keys()]) this.remove(id);
    this.host.send({ t: 'voice', enabled: true });
  }

  private capture(): Promise<MediaStream> {
    const { microphoneId } = this.host.options();
    const constraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const preferred = navigator.mediaDevices.getUserMedia({
      audio: microphoneId ? { ...constraints, deviceId: { exact: microphoneId } } : constraints,
    });
    if (!microphoneId) return preferred;
    // The saved microphone may be unplugged; fall back to the default instead of failing.
    return preferred.catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') throw error;
      return navigator.mediaDevices.getUserMedia({ audio: constraints });
    });
  }

  private useStream(stream: MediaStream): void {
    if (!this.context) return;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.micSource?.disconnect();
    this.stream = stream;
    const [track] = stream.getAudioTracks();
    track.enabled = false;
    track.onended = () => {
      if (this.active && this.stream === stream) void this.changeMicrophone();
    };
    this.micSource = this.context.createMediaStreamSource(stream);
    this.micAnalyser = this.context.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.micSource.connect(this.micAnalyser);
    for (const peer of this.peers.values())
      for (const sender of peer.connection.getSenders())
        if (sender.track?.kind === 'audio' || !sender.track) void sender.replaceTrack(track);
  }

  /** Swaps the microphone without dropping anyone. */
  async changeMicrophone(): Promise<void> {
    if (!this.active) return;
    try {
      this.useStream(await this.capture());
    } catch {
      this.stop();
      this.host.onStatus('error', 'The microphone stopped working.');
    }
  }

  async applySpeaker(): Promise<void> {
    const { speakerId } = this.host.options();
    const context = this.context as
      (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!context?.setSinkId) return;
    await context.setSinkId(speakerId).catch(() => undefined);
  }

  private readonly onDevices = (): void => {
    const [track] = this.stream?.getAudioTracks() ?? [];
    if (this.active && (!track || track.readyState === 'ended')) void this.changeMicrophone();
  };

  /** Push-to-talk key state. */
  hold(down: boolean): void {
    this.holding = down;
    if (this.active) this.updateMicrophone();
  }

  receive(message: VoiceMessage): void {
    if (!this.active) return;
    if (message.t === 'voice-peers') {
      const wanted = new Map(message.peers.map((peer) => [peer.id, peer.initiator]));
      for (const id of [...this.peers.keys()]) if (!wanted.has(id)) this.remove(id);
      for (const [id, initiator] of wanted) if (!this.peers.has(id)) this.add(id, initiator);
    } else void this.signal(message.from, message.signal);
  }

  private add(id: string, initiator: boolean): void {
    const connection = new RTCPeerConnection({ iceServers: this.ice });
    const element = new Audio();
    element.muted = true;
    const peer: Peer = {
      id,
      connection,
      initiator,
      polite: !initiator,
      makingOffer: false,
      candidates: [],
      element,
      source: null,
      analyser: null,
      gain: null,
      panner: null,
      level: 0,
      restarts: 0,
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
    connection.ontrack = ({ streams, track }) =>
      this.play(peer, streams[0] ?? new MediaStream([track]));
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') peer.restarts = 0;
      // Networks change under people; try fresh routes a few times before giving up on a peer.
      if (connection.connectionState === 'failed' && peer.initiator && peer.restarts < 3) {
        peer.restarts += 1;
        void this.offer(peer, true);
      }
    };
    const [track] = this.stream?.getAudioTracks() ?? [];
    if (track && this.stream) connection.addTrack(track, this.stream);
    if (initiator) void this.offer(peer, false);
  }

  private async offer(peer: Peer, iceRestart: boolean): Promise<void> {
    try {
      peer.makingOffer = true;
      const offer = await peer.connection.createOffer({ iceRestart });
      if (peer.connection.signalingState !== 'stable') return;
      await peer.connection.setLocalDescription(offer);
      this.host.send({ t: 'rtc', to: peer.id, signal: { type: 'offer', sdp: offer.sdp ?? '' } });
    } catch {
      this.remove(peer.id);
    } finally {
      peer.makingOffer = false;
    }
  }

  private async signal(from: string, signal: VoiceSignal): Promise<void> {
    const peer = this.peers.get(from);
    if (!peer) return;
    const { connection } = peer;
    try {
      if (signal.type === 'candidate') {
        const candidate = {
          candidate: signal.candidate,
          sdpMid: signal.sdpMid,
          sdpMLineIndex: signal.sdpMLineIndex,
        };
        if (connection.remoteDescription) await connection.addIceCandidate(candidate);
        else peer.candidates.push(candidate);
        return;
      }
      const collision =
        signal.type === 'offer' && (peer.makingOffer || connection.signalingState !== 'stable');
      if (collision && !peer.polite) return;
      await connection.setRemoteDescription(signal);
      for (const candidate of peer.candidates.splice(0))
        await connection.addIceCandidate(candidate);
      if (signal.type === 'offer') {
        await connection.setLocalDescription(await connection.createAnswer());
        this.host.send({
          t: 'rtc',
          to: from,
          signal: { type: 'answer', sdp: connection.localDescription?.sdp ?? '' },
        });
      }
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
    peer.source = this.context.createMediaStreamSource(stream);
    peer.analyser = this.context.createAnalyser();
    peer.analyser.fftSize = 256;
    peer.gain = this.context.createGain();
    peer.gain.gain.value = 0;
    peer.panner = this.context.createStereoPanner();
    peer.source.connect(peer.analyser);
    peer.source.connect(peer.gain).connect(peer.panner).connect(this.output);
  }

  private remove(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.connection.onconnectionstatechange = null;
    peer.connection.onicecandidate = null;
    peer.connection.ontrack = null;
    peer.connection.close();
    peer.source?.disconnect();
    peer.gain?.disconnect();
    peer.panner?.disconnect();
    peer.element.srcObject = null;
  }

  private level(analyser: AnalyserNode | null): number {
    if (!analyser) return 0;
    analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += ((sample - 128) / 128) ** 2;
    return Math.sqrt(sum / this.samples.length);
  }

  private setTalking(talking: boolean): void {
    if (talking === this.talking) return;
    this.talking = talking;
    this.host.onTalking(talking);
  }

  private updateMicrophone(): void {
    const { pushToTalk, muted } = this.host.options();
    const open = !muted && (pushToTalk ? this.holding : true);
    const [track] = this.stream?.getAudioTracks() ?? [];
    if (track) track.enabled = open;
    this.setTalking(open && (pushToTalk || this.level(this.micAnalyser) > 0.02));
  }

  /** Volume a player is currently heard at, 0 when they are not connected. */
  gainOf(id: string): number {
    return this.peers.get(id)?.gain?.gain.value ?? 0;
  }

  /** Ten times a second: distance gain, stereo position, and who is talking. */
  private update(): void {
    if (!this.context || !this.output) return;
    if (this.context.state === 'suspended') void this.context.resume();
    this.updateMicrophone();
    const options = this.host.options();
    const at = this.context.currentTime;
    this.output.gain.setTargetAtTime(options.volume, at, 0.05);
    const speaking: Record<string, boolean> = {};
    for (const peer of this.peers.values()) {
      const place = this.host.locate(peer.id);
      const silenced = options.isMuted(peer.id);
      const gain = place && !silenced ? voiceGain(place.distance) * options.volumeOf(peer.id) : 0;
      peer.gain?.gain.setTargetAtTime(gain, at, 0.08);
      if (place)
        peer.panner?.pan.setTargetAtTime(
          voicePan(place.dx, place.dz, this.host.listenerYaw()),
          at,
          0.08,
        );
      peer.level = Math.max(this.level(peer.analyser), peer.level * 0.72);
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
}
