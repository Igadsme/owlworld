import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '../../../shared/protocol/messages';
import { VoiceChat, type VoiceHost } from '../../../src/net/voice';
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
  signalingState = 'stable';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  senders: { track: FakeTrack | null; replaceTrack: ReturnType<typeof vi.fn> }[] = [];
  added: unknown[] = [];
  offers: unknown[] = [];
  onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
  ontrack: ((event: { streams: FakeStream[]; track: FakeTrack }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  close = vi.fn();
  constructor(readonly config: unknown) {
    FakeConnection.all.push(this);
  }
  addTrack(track: FakeTrack): void {
    this.senders.push({ track, replaceTrack: vi.fn() });
  }
  getSenders = () => this.senders;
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
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(description: { type: string; sdp: string }) {
    if (description.sdp === 'stale') throw new Error('stale');
    this.remoteDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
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

const settle = () => vi.advanceTimersByTimeAsync(0);
const make = (): VoiceChat =>
  new VoiceChat({
    send: (message) => sent.push(message),
    iceServers: async () => [{ urls: 'stun:stun.example.test' }],
    locate: () => (distance === null ? null : { dx: distance, dz: 0, distance }),
    listenerYaw: () => 0,
    options: () => options,
    onStatus: (next, detail) => status.push(detail ? `${next}: ${detail}` : next),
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

const join = async (initiator = true): Promise<[VoiceChat, FakeConnection]> => {
  const voice = make();
  await voice.start();
  voice.receive({ t: 'voice-peers', peers: [{ id: 'ada', initiator }] });
  await settle();
  return [voice, FakeConnection.all[0]];
};

describe('voice chat', () => {
  it('asks for nothing until it is turned on, and releases the microphone when it is off', async () => {
    const voice = make();
    voice.receive({ t: 'voice-peers', peers: [{ id: 'ada', initiator: true }] });
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(FakeConnection.all).toHaveLength(0);

    await voice.start();
    expect(status).toEqual(['starting', 'on']);
    expect(sent).toEqual([{ t: 'voice', enabled: true }]);
    expect(voice.isActive).toBe(true);
    await voice.start();
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);

    voice.stop();
    expect(streams[0].tracks[0].stop).toHaveBeenCalled();
    expect(sent.at(-1)).toEqual({ t: 'voice', enabled: false });
    expect(FakeAudioContext.last.state).toBe('closed');
  });

  it('explains a refused, missing, or unsupported microphone', async () => {
    media.getUserMedia.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    await make().start();
    expect(status.at(-1)).toBe('denied');
    media.getUserMedia.mockRejectedValueOnce(new DOMException('', 'NotFoundError'));
    await make().start();
    expect(status.at(-1)).toBe('error: No microphone was found.');
    vi.stubGlobal('RTCPeerConnection', undefined);
    await make().start();
    expect(status.at(-1)).toBe('unsupported');
  });

  it('drops the microphone when voice is turned off while the permission prompt is open', async () => {
    const voice = make();
    const starting = voice.start();
    voice.stop();
    await starting;
    expect(streams[0].tracks[0].stop).toHaveBeenCalled();
    expect(status.at(-1)).toBe('off');
  });

  it('falls back to another microphone when the chosen one is gone', async () => {
    options.microphoneId = 'headset';
    media.getUserMedia.mockRejectedValueOnce(new DOMException('', 'OverconstrainedError'));
    await make().start();
    expect(status.at(-1)).toBe('on');
    expect(media.getUserMedia.mock.calls[0][0]).toMatchObject({
      audio: { deviceId: { exact: 'headset' } },
    });
  });

  it('offers to new peers, relays candidates, and accepts the answer', async () => {
    const [voice, connection] = await join();
    expect(connection.config).toEqual({ iceServers: [{ urls: 'stun:stun.example.test' }] });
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

  it('answers offers, and only the polite side yields when both offer at once', async () => {
    const [voice, connection] = await join(false);
    expect(connection.offers).toHaveLength(0);
    voice.receive({ t: 'rtc', from: 'ada', signal: { type: 'offer', sdp: 'theirs' } });
    await settle();
    expect(sent.at(-1)).toEqual({
      t: 'rtc',
      to: 'ada',
      signal: { type: 'answer', sdp: 'my-answer' },
    });
    voice.receive({ t: 'rtc', from: 'ada', signal: { type: 'offer', sdp: 'stale' } });
    await settle();
    expect(voice.peerCount).toBe(1);

    FakeConnection.all = [];
    const [impolite, ours] = await join(true);
    impolite.receive({ t: 'rtc', from: 'ada', signal: { type: 'offer', sdp: 'theirs' } });
    await settle();
    expect(ours.remoteDescription).toBeNull();
  });

  it('retries a failed route three times, and closes peers who leave', async () => {
    const [voice, connection] = await join();
    for (let i = 0; i < 5; i += 1) {
      connection.connectionState = 'failed';
      connection.signalingState = 'stable';
      connection.onconnectionstatechange?.();
      await settle();
    }
    expect(connection.offers).toHaveLength(4);
    expect(connection.offers.at(-1)).toEqual({ iceRestart: true });
    connection.connectionState = 'connected';
    connection.onconnectionstatechange?.();
    voice.receive({ t: 'voice-peers', peers: [] });
    expect(connection.close).toHaveBeenCalled();
    expect(voice.peerCount).toBe(0);
    FakeConnection.failOffer = true;
    voice.receive({ t: 'voice-peers', peers: [{ id: 'ben', initiator: true }] });
    await settle();
    expect(voice.peerCount).toBe(0);
  });

  it('gets quieter with distance and silent for muted, distant, or out of sight players', async () => {
    const [voice, connection] = await join();
    connection.ontrack?.({ streams: [new FakeStream()], track: new FakeTrack() });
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
    options.muted = true;
    vi.advanceTimersByTime(100);
    expect([track.enabled, talking]).toEqual([false, false]);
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
    expect(sent).toEqual([{ t: 'voice', enabled: true }]);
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
    expect(connection.senders[0].replaceTrack).toHaveBeenCalledWith(streams[1].tracks[0]);
    streams[1].tracks[0].onended?.();
    await settle();
    expect(streams).toHaveLength(3);
    FakeAudioContext.last.state = 'suspended';
    vi.advanceTimersByTime(100);
    expect(FakeAudioContext.last.resume).toHaveBeenCalled();
    options.speakerId = 'desk';
    await voice.applySpeaker();
    expect(FakeAudioContext.last.setSinkId).toHaveBeenLastCalledWith('desk');
    media.getUserMedia.mockRejectedValue(new Error('gone'));
    await voice.changeMicrophone();
    expect(status.at(-1)).toBe('error: The microphone stopped working.');
    expect(voice.isActive).toBe(false);
  });
});
