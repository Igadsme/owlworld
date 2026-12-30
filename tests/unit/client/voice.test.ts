import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '../../../shared/protocol/messages';
import {
  VoiceChat,
  type IceSettings,
  type VoiceHost,
  type VoiceLink,
} from '../../../src/net/voice';
import { FakeAudioContext } from './support';

class FakeTrack {
  kind = 'audio';
  enabled = true;
  readyState = 'live';
  onended: (() => void) | null = null;
  stop = vi.fn(() => {
    this.readyState = 'ended';
  });
}
class FakeStream {
  constructor(readonly tracks: FakeTrack[] = [new FakeTrack()]) {}
  getTracks = () => this.tracks;
  getAudioTracks = () => this.tracks;
}
class FakeConnection {
  static all: FakeConnection[] = [];
  static failOffer = false;
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  transceivers: {
    direction: string;
    sender: { track: FakeTrack | null; replaceTrack: (track: FakeTrack | null) => Promise<void> };
  }[] = [];
  added: unknown[] = [];
  offers: unknown[] = [];
  onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
  ontrack: ((event: { track: FakeTrack }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  close = vi.fn();
  setConfiguration = vi.fn();
  stats: Record<string, unknown>[] = [];
  constructor(readonly config: unknown) {
    FakeConnection.all.push(this);
  }
  get track(): FakeTrack | null {
    return this.transceivers[0].sender.track;
  }
  become(state: string): void {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
  addTransceiver(_kind: string, { direction }: { direction: string }) {
    const sender = {
      track: null as FakeTrack | null,
      replaceTrack: async (track: FakeTrack | null) => {
        sender.track = track;
      },
    };
    this.transceivers.push({ direction, sender });
    return this.transceivers[0];
  }
  getTransceivers = () => this.transceivers;
  getStats = async () => this.stats;
  async createOffer(options: unknown) {
    if (FakeConnection.failOffer) throw new Error('no');
    this.offers.push(options);
    return { type: 'offer', sdp: 'my-offer' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'my-answer' };
  }
  async setLocalDescription(description: { type: string; sdp: string }) {
    this.localDescription = description;
  }
  async setRemoteDescription(description: { type: string; sdp: string }) {
    if (description.sdp === 'stale') throw new Error('stale');
    this.remoteDescription = description;
    // As browsers do: an offer brings a line of its own, which only listens until told otherwise.
    if (description.type === 'offer' && this.transceivers.length === 0)
      this.addTransceiver('audio', { direction: 'recvonly' });
  }
  async addIceCandidate(candidate: unknown) {
    this.added.push(candidate);
  }
}

let sent: ClientMessage[];
let options: ReturnType<VoiceHost['options']>;
let distance: number | null;
let status: string[];
let speakers: Record<string, boolean>;
let talking: boolean;
let media: { getUserMedia: ReturnType<typeof vi.fn> } & EventTarget;
let streams: FakeStream[];
let mic: string[];
let links: Record<string, VoiceLink>;
let blocked: boolean;
let restricted: boolean;
let ice: IceSettings;

const settle = () => vi.advanceTimersByTimeAsync(0);
const make = (): VoiceChat =>
  new VoiceChat({
    send: (message) => sent.push(message),
    ice: async () => ice,
    locate: () =>
      distance === null ? null : { dx: distance, dy: 0, dz: 0, distance, blocked: false },
    listenerYaw: () => 0,
    space: () => ({ seconds: 0.7, wet: 0.2 }),
    options: () => options,
    onStatus: (next, detail) => status.push(detail ? `${next}: ${detail}` : next),
    onMic: (next) => mic.push(next),
    onLinks: (next) => (links = next),
    onBlocked: (next) => (blocked = next),
    onRestricted: (next) => (restricted = next),
    onSpeaking: (next) => (speakers = next),
    onTalking: (next) => (talking = next),
  });

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  status = [];
  speakers = {};
  talking = false;
  distance = 2;
  streams = [];
  mic = [];
  links = {};
  blocked = restricted = false;
  ice = { iceServers: [{ urls: 'stun:stun.example.test' }], relayOnly: false };
  FakeConnection.all = [];
  FakeConnection.failOffer = false;
  options = {
    microphoneId: '',
    speakerId: '',
    pushToTalk: false,
    volume: 1,
    muted: false,
    isMuted: () => false,
    volumeOf: () => 1,
  };
  media = Object.assign(new EventTarget(), {
    getUserMedia: vi.fn(async () => {
      const stream = new FakeStream();
      streams.push(stream);
      return stream;
    }),
  });
  vi.stubGlobal('navigator', { mediaDevices: media });
  vi.stubGlobal('RTCPeerConnection', FakeConnection);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaStream', FakeStream);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const peers = (...list: { id: string; initiator: boolean; mic?: boolean }[]) => ({
  t: 'voice-peers' as const,
  peers: list.map((peer) => ({ mic: true, ...peer })),
  restricted: false,
});
const refuse = (name: string): unknown =>
  media.getUserMedia.mockRejectedValueOnce(new DOMException('', name));

const join = async (initiator = true): Promise<[VoiceChat, FakeConnection]> => {
  const voice = make();
  await voice.start();
  voice.receive(peers({ id: 'ada', initiator }));
  await settle();
  return [voice, FakeConnection.all[0]];
};
const offerFrom = (session: number) =>
  ({ type: 'offer', sdp: `v=0\r\no=- ${session} 2 IN IP4 127.0.0.1\r\n` }) as const;

describe('voice chat', () => {
  it('asks for nothing until it is turned on, and releases the microphone when it is off', async () => {
    const voice = make();
    voice.receive(peers({ id: 'ada', initiator: true }));
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(FakeConnection.all).toHaveLength(0);

    await voice.start();
    expect(status).toEqual(['starting', 'on']);
    expect(mic).toEqual(['asking', 'on']);
    expect(sent).toEqual([
      { t: 'voice', enabled: true, mic: false },
      { t: 'voice', enabled: true, mic: true },
    ]);
    expect(voice.isActive).toBe(true);
    await voice.start();
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);

    voice.stop();
    expect(streams[0].tracks[0].stop).toHaveBeenCalled();
    expect(sent.at(-1)).toEqual({ t: 'voice', enabled: false, mic: false });
    expect(FakeAudioContext.last.state).toBe('closed');
    expect([status.at(-1), mic.at(-1)]).toEqual(['off', 'off']);
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'missing'],
    ['NotReadableError', 'busy'],
  ])('goes on listening when the microphone fails with %s', async (error, state) => {
    refuse(error);
    const voice = make();
    await voice.start();
    expect([status.at(-1), mic.at(-1)]).toEqual(['on', state]);
    voice.receive(peers({ id: 'ada', initiator: true }));
    await settle();
    const [connection] = FakeConnection.all;
    expect(connection.transceivers[0].direction).toBe('sendrecv');
    expect(connection.track).toBeNull();
    connection.ontrack?.({ track: new FakeTrack() });
    FakeAudioContext.last.loudness = 30;
    vi.advanceTimersByTime(100);
    expect(speakers).toEqual({ ada: true });
    expect(voice.mouthOf('ada')!.open).toBeGreaterThan(0.5);
    expect(voice.mouthOf('nobody')).toBeNull();
    expect(voice.gainOf('ada')).toBeGreaterThan(0.8);

    // Trying again puts the microphone into the call that is already there.
    await voice.openMicrophone();
    expect(mic.at(-1)).toBe('on');
    expect(sent.at(-1)).toEqual({ t: 'voice', enabled: true, mic: true });
    expect(connection.track).toBe(streams[0].tracks[0]);
    voice.closeMicrophone();
    expect(connection.track).toBeNull();
    expect(sent.at(-1)).toEqual({ t: 'voice', enabled: true, mic: false });
    expect(voice.isActive).toBe(true);
  });

  it('listens without ever asking for the microphone, also where browsers hide it', async () => {
    const voice = make();
    await voice.start(false);
    expect([status.at(-1), mic]).toEqual(['on', []]);
    expect(media.getUserMedia).not.toHaveBeenCalled();
    voice.stop();
    vi.stubGlobal('navigator', {});
    await make().start();
    expect([status.at(-1), mic.at(-1)]).toEqual(['on', 'insecure']);
  });

  it('does not start without a server or browser support', async () => {
    const voice = new VoiceChat({
      ...(make() as unknown as { host: VoiceHost }).host,
      ice: async () => Promise.reject(new Error('offline')),
    });
    await voice.start();
    expect(status.at(-1)).toBe('error: Voice could not reach the server. Try again.');
    expect(voice.isActive).toBe(false);
    vi.stubGlobal('RTCPeerConnection', undefined);
    await make().start();
    expect(status.at(-1)).toBe('unsupported');
  });

  it('drops the microphone when voice is turned off while the permission prompt is open', async () => {
    const voice = make();
    const starting = voice.start();
    await settle();
    voice.stop();
    await starting;
    for (const stream of streams) expect(stream.tracks[0].stop).toHaveBeenCalled();
    expect(status.at(-1)).toBe('off');
  });

  it('falls back to another microphone when the chosen one is gone', async () => {
    options.microphoneId = 'headset';
    refuse('OverconstrainedError');
    await make().start();
    expect(mic.at(-1)).toBe('on');
    expect(media.getUserMedia.mock.calls[0][0]).toMatchObject({
      audio: { deviceId: { exact: 'headset' } },
    });
  });

  it('offers to new peers, relays candidates, and accepts the answer', async () => {
    const [voice, connection] = await join();
    expect(connection.config).toEqual({
      iceServers: [{ urls: 'stun:stun.example.test' }],
      iceTransportPolicy: 'all',
    });
    expect(connection.track).toBe(streams[0].tracks[0]);
    expect(sent.at(-1)).toEqual({
      t: 'rtc',
      to: 'ada',
      signal: { type: 'offer', sdp: 'my-offer' },
    });
    connection.onicecandidate?.({ candidate: { candidate: 'c', sdpMid: '0', sdpMLineIndex: 0 } });
    connection.onicecandidate?.({ candidate: null });
    expect(sent.at(-1)).toMatchObject({ t: 'rtc', signal: { type: 'candidate', candidate: 'c' } });

    const candidate = { type: 'candidate', candidate: 'x', sdpMid: '0', sdpMLineIndex: 0 } as const;
    voice.receive({ t: 'rtc', from: 'ada', signal: candidate });
    await settle();
    expect(connection.added).toHaveLength(0);
    voice.receive({ t: 'rtc', from: 'ada', signal: { type: 'answer', sdp: 'theirs' } });
    await settle();
    expect(connection.added).toHaveLength(1);
    voice.receive({ t: 'rtc', from: 'ada', signal: candidate });
    await settle();
    expect(connection.added).toHaveLength(2);
    voice.receive({ t: 'rtc', from: 'stranger', signal: candidate });
    expect(voice.peerCount).toBe(1);
  });

  it('sends everything through the relay when the server says so', async () => {
    ice = { iceServers: [{ urls: 'turn:relay.example.test' }], relayOnly: true };
    const [, connection] = await join();
    expect(connection.config).toEqual({
      ...ice,
      relayOnly: undefined,
      iceTransportPolicy: 'relay',
    });
  });

  it('answers offers with its own sound, and never takes one on the offering side', async () => {
    const [voice, connection] = await join(false);
    expect(connection.offers).toHaveLength(0);
    voice.receive({ t: 'rtc', from: 'ada', signal: offerFrom(1) });
    await settle();
    expect(sent.at(-1)).toEqual({
      t: 'rtc',
      to: 'ada',
      signal: { type: 'answer', sdp: 'my-answer' },
    });
    expect(connection.transceivers[0].direction).toBe('sendrecv');
    expect(connection.track).toBe(streams[0].tracks[0]);
    voice.receive({ t: 'rtc', from: 'ada', signal: { type: 'offer', sdp: 'stale' } });
    await settle();
    expect(voice.peerCount).toBe(1);

    FakeConnection.all = [];
    const [offering, ours] = await join(true);
    offering.receive({ t: 'rtc', from: 'ada', signal: offerFrom(1) });
    await settle();
    expect(ours.remoteDescription).toBeNull();
  });

  it('starts over when the other side did, but not for new routes', async () => {
    const [voice, connection] = await join(false);
    voice.receive({ t: 'rtc', from: 'ada', signal: offerFrom(1) });
    voice.receive({ t: 'rtc', from: 'ada', signal: offerFrom(1) });
    await settle();
    expect(FakeConnection.all).toHaveLength(1);
    voice.receive({ t: 'rtc', from: 'ada', signal: offerFrom(2) });
    await settle();
    expect(connection.close).toHaveBeenCalled();
    expect(FakeConnection.all).toHaveLength(2);
    expect(FakeConnection.all[1].remoteDescription).toEqual(offerFrom(2));
    expect(FakeConnection.all[1].track).toBe(streams[0].tracks[0]);
  });

  it('keeps trying a broken link for as long as they stand together', async () => {
    const [voice, first] = await join();
    expect(links.ada).toEqual({ state: 'connecting', mic: true });
    first.become('connected');
    await vi.advanceTimersByTimeAsync(100);
    expect(links.ada.state).toBe('connected');
    // A first failure looks for new routes, later ones begin again.
    first.become('failed');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.offers).toEqual([{ iceRestart: false }, { iceRestart: true }]);
    expect(first.setConfiguration).toHaveBeenCalled();
    for (let i = 1; i < 6; i += 1) {
      FakeConnection.all.at(-1)!.become('failed');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeConnection.all.length).toBeGreaterThan(i);
    }
    expect(links.ada.state).toBe('failed');
    expect(voice.peerCount).toBe(1);
    const last = FakeConnection.all.at(-1)!;
    last.become('connected');
    await vi.advanceTimersByTimeAsync(100);
    expect(links.ada.state).toBe('connected');
    // A short interruption mostly mends itself.
    last.become('disconnected');
    await vi.advanceTimersByTimeAsync(2000);
    expect(last.offers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(last.offers).toHaveLength(2);

    voice.receive(peers());
    expect(last.close).toHaveBeenCalled();
    expect(voice.peerCount).toBe(0);
    expect(links).toEqual({});
  });

  it('tries again after an offer that could not be made', async () => {
    FakeConnection.failOffer = true;
    const [voice, first] = await join();
    expect(first.offers).toHaveLength(0);
    FakeConnection.failOffer = false;
    await vi.advanceTimersByTimeAsync(10_200);
    expect(first.close).toHaveBeenCalled();
    expect(FakeConnection.all[1].offers).toHaveLength(1);
    expect(voice.peerCount).toBe(1);
  });

  it('gets quieter with distance and silent for muted, distant, or out of sight players', async () => {
    const [voice, connection] = await join();
    connection.ontrack?.({ track: new FakeTrack() });
    FakeAudioContext.last.loudness = 30;
    vi.advanceTimersByTime(100);
    const near = voice.gainOf('ada');
    expect(near).toBeGreaterThan(0.8);
    expect(speakers).toEqual({ ada: true });
    distance = 12;
    vi.advanceTimersByTime(100);
    expect(voice.gainOf('ada')).toBeLessThan(near);
    expect(voice.gainOf('ada')).toBeGreaterThan(0);
    options.volumeOf = () => 0;
    vi.advanceTimersByTime(100);
    expect(voice.gainOf('ada')).toBe(0);
    options.volumeOf = () => 1;
    options.isMuted = () => true;
    vi.advanceTimersByTime(100);
    expect(voice.gainOf('ada')).toBe(0);
    expect(speakers).toEqual({});
    options.isMuted = () => false;
    distance = null;
    vi.advanceTimersByTime(100);
    expect(voice.gainOf('ada')).toBe(0);
    expect(voice.gainOf('nobody')).toBe(0);
  });

  it('only sends sound while unmuted, and while the key is held with push to talk', async () => {
    const [voice] = await join();
    const [track] = streams[0].tracks;
    FakeAudioContext.last.loudness = 30;
    vi.advanceTimersByTime(100);
    expect([track.enabled, talking]).toEqual([true, true]);
    // Whoever talks moves their lips, in this player's own picture too.
    expect(voice.mouthOf()!.open).toBeGreaterThan(0.5);
    options.muted = true;
    vi.advanceTimersByTime(100);
    expect([track.enabled, talking]).toEqual([false, false]);
    expect(voice.mouthOf()).toBeNull();
    options.muted = false;
    options.pushToTalk = true;
    vi.advanceTimersByTime(100);
    expect(track.enabled).toBe(false);
    voice.hold(true);
    expect([track.enabled, talking]).toEqual([true, true]);
    voice.hold(false);
    expect([track.enabled, talking]).toEqual([false, false]);
  });

  it('picks up again after a reconnect without asking for the microphone twice', async () => {
    const [voice, connection] = await join();
    sent = [];
    voice.rejoin();
    expect(connection.close).toHaveBeenCalled();
    expect(sent).toEqual([{ t: 'voice', enabled: true, mic: true }]);
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    voice.stop();
    sent = [];
    voice.rejoin();
    expect(sent).toEqual([]);
  });

  it('swaps microphones without dropping anyone, and wakes a suspended context', async () => {
    const [voice, connection] = await join();
    streams[0].tracks[0].readyState = 'ended';
    media.dispatchEvent(new Event('devicechange'));
    await settle();
    expect(streams).toHaveLength(2);
    expect(connection.track).toBe(streams[1].tracks[0]);
    streams[1].tracks[0].onended?.();
    await settle();
    expect(streams).toHaveLength(3);
    FakeAudioContext.last.state = 'suspended';
    vi.advanceTimersByTime(100);
    expect(FakeAudioContext.last.resume).toHaveBeenCalled();
    options.speakerId = 'desk';
    await voice.applySpeaker();
    expect(FakeAudioContext.last.setSinkId).toHaveBeenLastCalledWith('desk');
    media.getUserMedia.mockRejectedValue(new DOMException('', 'NotFoundError'));
    await voice.changeMicrophone();
    expect(mic.at(-1)).toBe('missing');
    expect(connection.track).toBeNull();
    expect(voice.isActive).toBe(true);
    expect(sent.at(-1)).toEqual({ t: 'voice', enabled: true, mic: false });
    // Plugging one in is enough to talk again.
    media.getUserMedia.mockResolvedValue(new FakeStream());
    media.dispatchEvent(new Event('devicechange'));
    await settle();
    expect(mic.at(-1)).toBe('on');
  });

  it('says when the browser holds the sound back, and starts it from a click', async () => {
    await join();
    FakeAudioContext.last.resume.mockImplementation(async () => undefined);
    FakeAudioContext.last.state = 'suspended';
    vi.advanceTimersByTime(100);
    expect(blocked).toBe(true);
    FakeAudioContext.last.resume.mockImplementation(async () => {
      FakeAudioContext.last.state = 'running';
    });
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(100);
    expect(blocked).toBe(false);
  });

  it('passes on that a moderator muted the player', async () => {
    const [voice] = await join();
    voice.receive({ ...peers(), restricted: true });
    expect(restricted).toBe(true);
    voice.stop();
    expect(restricted).toBe(false);
  });

  it('fetches new relay credentials before the old ones expire', async () => {
    const [voice] = await join();
    ice = { ...ice, iceServers: [{ urls: 'turn:new.example.test' }] };
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    voice.receive(peers({ id: 'ben', initiator: true }));
    expect(FakeConnection.all.at(-1)!.config).toMatchObject({ iceServers: ice.iceServers });
  });

  it('reports how every link does', async () => {
    const [voice, connection] = await join();
    connection.become('connected');
    expect(await voice.report()).toMatchObject([{ id: 'ada', route: null, received: 0 }]);
    connection.stats = [
      {
        id: 'in',
        type: 'inbound-rtp',
        kind: 'audio',
        bytesReceived: 42_000,
        packetsReceived: 90,
        packetsLost: 10,
      },
      {
        id: 'pair',
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        localCandidateId: 'l',
        remoteCandidateId: 'r',
        currentRoundTripTime: 0.034,
      },
      { id: 'l', type: 'local-candidate', candidateType: 'host' },
      { id: 'r', type: 'remote-candidate', candidateType: 'relay' },
    ];
    expect(await voice.report()).toMatchObject([
      {
        id: 'ada',
        state: 'connected',
        mic: true,
        route: 'relay',
        received: 42,
        lost: 0.1,
        delay: 34,
      },
    ]);
  });
});
