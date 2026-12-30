import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import type { Me } from '../../../shared/protocol/api';
import * as session from '../../../src/game/session';
import type { IceSettings, LinkReport } from '../../../src/net/voice';
import { freshSession, useGameStore } from '../../../src/state/store';
import { VoiceButton, VoiceIntro, VoiceSettings } from '../../../src/ui/Voice';
import { FakeAudioContext } from './support';

const store = () => useGameStore.getState();
const set = (patch: Partial<ReturnType<typeof store>>) => act(() => useGameStore.setState(patch));
const click = async (name: string | RegExp): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await vi.advanceTimersByTimeAsync(0);
  });
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const player = (id: string, name: string) => ({
  id,
  entity: 2,
  name,
  appearance: DEFAULT_APPEARANCE,
  guest: false,
  staff: false,
});

let voice: Record<'openMicrophone' | 'stop' | 'hold' | 'report', ReturnType<typeof vi.fn>>;
let getUserMedia: ReturnType<typeof vi.fn>;
let stopTrack: ReturnType<typeof vi.fn>;
let ice: IceSettings | Error;
/** What the pretend network offers when routes are gathered. */
let candidates: string[];

class FakeConnection {
  onicecandidate: ((event: { candidate: { candidate: string } | null }) => void) | null = null;
  addTransceiver = vi.fn();
  close = vi.fn();
  async setLocalDescription(): Promise<void> {
    for (const kind of candidates)
      this.onicecandidate?.({ candidate: { candidate: `candidate:1 1 udp 1 x 1 typ ${kind}` } });
    this.onicecandidate?.({ candidate: null });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  voice = {
    openMicrophone: vi.fn(),
    stop: vi.fn(),
    hold: vi.fn(),
    report: vi.fn(async () => []),
  };
  stopTrack = vi.fn();
  getUserMedia = vi.fn(async () => ({
    getTracks: () => [{ stop: stopTrack }],
    getAudioTracks: () => [{ label: 'Desk microphone' }],
  }));
  ice = { iceServers: [], relayOnly: false };
  candidates = ['host'];
  vi.spyOn(session, 'getVoice').mockReturnValue(voice as never);
  vi.spyOn(session, 'iceSettings').mockImplementation(async () => {
    if (ice instanceof Error) throw ice;
    return ice;
  });
  vi.stubGlobal('RTCPeerConnection', FakeConnection);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia,
      enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'a', label: 'Desk' }],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  useGameStore.setState({
    ...freshSession(),
    phase: 'PLAYING',
    me: { id: 'me' } as Me,
    roster: { ben: player('ben', 'Ben'), cy: player('cy', 'Cy') },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useGameStore.setState({ ...freshSession(), me: null });
});

describe('the voice button', () => {
  it.each([
    [{ voice: 'off' }, 'Voice is off'],
    [{ voice: 'starting' }, 'Turning voice on'],
    [{ voice: 'unsupported' }, 'cannot do voice chat'],
    [{ voice: 'error', voiceDetail: 'Voice could not reach the server.' }, 'not reach the server'],
    [{ voice: 'on', voiceMic: 'asking' }, 'Asking for your microphone'],
    [{ voice: 'on', voiceMic: 'off' }, 'Listening only'],
    [{ voice: 'on', voiceMic: 'insecure' }, 'needs https'],
    [{ voice: 'on', voiceMic: 'missing' }, 'No microphone found'],
    [{ voice: 'on', voiceMic: 'busy' }, 'did not open'],
    [{ voice: 'on', voiceMic: 'on' }, 'Hold V to talk'],
    [{ voice: 'on', voiceMic: 'on', voiceMuted: true }, 'You are muted'],
    [{ voice: 'on', voiceMic: 'on', voiceBlocked: true }, 'Click anywhere to hear people'],
    [{ voice: 'on', voiceMic: 'on', voiceRestricted: true }, 'A moderator muted you'],
  ] as const)('says where things stand: %o', (state, text) => {
    set(state);
    render(<VoiceButton />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('says who it is connected with', () => {
    set({ voice: 'on', voiceMic: 'on' });
    render(<VoiceButton />);
    const nearby = screen.getByTestId('voice-nearby');
    expect(nearby).toHaveTextContent('Nobody nearby has voice on');
    const link = (state: 'connecting' | 'connected' | 'failed') => ({ state, mic: true });
    set({ voiceLinks: { ben: link('connected') } });
    expect(nearby).toHaveTextContent('Connected with Ben');
    set({ voiceLinks: { ben: link('connected'), cy: link('connected') } });
    expect(nearby).toHaveTextContent('Connected with 2 people');
    set({ voiceLinks: { ben: link('connected'), cy: link('connecting') } });
    expect(nearby).toHaveTextContent('Connecting to Cy');
    set({ voiceLinks: { ben: link('failed'), cy: link('connecting') } });
    expect(nearby).toHaveTextContent('Cannot connect to Ben');
  });

  it('asks for the microphone again, mutes, leaves, and opens the right settings', async () => {
    set({ voice: 'on', voiceMic: 'denied' });
    render(<VoiceButton />);
    await click('Turn on microphone');
    expect(voice.openMicrophone).toHaveBeenCalledOnce();
    set({ voiceMic: 'on' });
    await click('Mute microphone');
    expect(store().voiceMuted).toBe(true);
    await click('Unmute microphone');
    expect(store().voiceMuted).toBe(false);
    await click('Leave');
    expect(voice.stop).toHaveBeenCalledOnce();
    await click('Voice settings');
    expect(store()).toMatchObject({ panel: 'settings', settingsTab: 'voice' });
  });
});

describe('the introduction', () => {
  it('tells who learns the internet address, and offers just listening', async () => {
    const turnOn = vi.spyOn(session, 'turnOnVoice').mockImplementation(() => undefined);
    const onClose = vi.fn();
    const view = render(<VoiceIntro onClose={onClose} />);
    await pass(0);
    expect(screen.getByText(/could find out your internet address/)).toBeInTheDocument();
    await click('Just listen');
    expect(turnOn).toHaveBeenLastCalledWith('listen');
    view.unmount();
    ice = { iceServers: [], relayOnly: true };
    render(<VoiceIntro onClose={onClose} />);
    await pass(0);
    expect(screen.getByText(/do not see your internet address/)).toBeInTheDocument();
    await click('Turn on');
    expect(turnOn).toHaveBeenLastCalledWith('talk');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('the voice check', () => {
  const open = async (): Promise<void> => {
    render(<VoiceSettings />);
    await pass(0);
  };
  const part = (title: string): HTMLElement => {
    const found = screen
      .getAllByRole('listitem')
      .find((item) => within(item).queryByText(title, { exact: false, selector: 'strong' }));
    if (!found) throw new Error(`no ${title}`);
    return found;
  };

  it('shows the microphone moving, plays it back, and lets go of it', async () => {
    await open();
    await click('Test microphone');
    expect(part('Your microphone')).toHaveTextContent('Say something');
    FakeAudioContext.last.loudness = 30;
    await pass(200);
    expect(part('Your microphone')).toHaveTextContent('Desk microphone hears you');
    expect(part('Your microphone')).toHaveTextContent('Works');
    const bar = screen.getByRole('img', { name: 'Microphone level' }).firstElementChild;
    expect((bar as HTMLElement).style.width).toBe('84%');
    const context = FakeAudioContext.last;
    await click('Hear myself');
    const echo = context.nodes.find((node) => node.kind === 'delay');
    expect(echo?.outputs).toEqual([context.destination]);
    await click('Stop hearing myself');
    expect(echo?.outputs).toEqual([]);
    await click('Stop test');
    expect(stopTrack).toHaveBeenCalled();
    expect(context.state).toBe('closed');
  });

  it('explains what stands in the way of the microphone', async () => {
    getUserMedia.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    await open();
    await click('Test microphone');
    expect(part('Your microphone')).toHaveTextContent(
      /blocks the microphone.*allow the microphone/,
    );
    expect(part('Your microphone')).toHaveTextContent('Problem');
    cleanup();
    vi.stubGlobal('isSecureContext', false);
    await open();
    expect(part('Your microphone')).toHaveTextContent(
      'only allow the microphone on a secure address',
    );
  });

  it('asks whether the test sound was heard', async () => {
    await open();
    await click('Play test sound');
    const context = FakeAudioContext.last;
    expect(context.nodes.filter((node) => node.kind === 'oscillator')).toHaveLength(2);
    await pass(900);
    expect(context.state).toBe('closed');
    await click('No');
    expect(part('Your speakers')).toHaveTextContent("Turn up your computer's volume");
    await click('Play again');
    await pass(900);
    await click('Yes');
    expect(part('Your speakers')).toHaveTextContent('Works');
    act(() => store().updateSettings({ volumeVoice: 0 }));
    expect(part('Your speakers')).toHaveTextContent('set to zero');
    act(() => store().resetSettings());
  });

  const turn = [{ urls: ['stun:a.test', 'turn:b.test'] }];
  it.each([
    ['works', turn, ['host', 'relay'], 'The voice relay answers'],
    ['fails', turn, ['host', 'srflx'], 'relay cannot be reached'],
    ['is missing', [], ['host'], 'usually not beyond'],
    ['is missing but the way out is open', [], ['host', 'srflx'], 'directly to most people'],
  ])('tells when the relay %s', async (_case, iceServers, found, text) => {
    ice = { iceServers, relayOnly: false };
    candidates = found;
    await open();
    await click('Test connection');
    expect(part('Your connection')).toHaveTextContent(text);
  });

  it('says when the server does not answer, and that solo play has no voice', async () => {
    ice = new Error('offline');
    await open();
    await click('Test connection');
    expect(part('Your connection')).toHaveTextContent('did not answer');
    set({ me: null });
    expect(part('Your connection')).toHaveTextContent('Sign in or get a guest pass');
  });

  it('follows every neighbour', async () => {
    const link = (patch: Partial<LinkReport>): LinkReport => ({
      id: 'ben',
      state: 'connected',
      mic: true,
      route: 'direct',
      received: 0,
      lost: 0,
      delay: null,
      level: 0,
      gain: 1,
      ...patch,
    });
    await open();
    const people = part('People near you');
    expect(people).toHaveTextContent('Turn voice on');
    set({ voice: 'on' });
    await pass(0);
    expect(people).toHaveTextContent('Nobody within 25 meters');
    for (const [report, text] of [
      [link({ state: 'connecting' }), 'Connecting'],
      [link({ state: 'failed' }), 'One of your networks blocks it'],
      [link({}), 'Connected directly; nothing received yet'],
      [link({ mic: false }), 'only listening'],
      [
        link({ route: 'relay', delay: 40, lost: 0.1, received: 12, gain: 0.5 }),
        'Connected through the relay, 40 ms, 10% lost on the way; 12 kB of sound received, volume 50%',
      ],
    ] as const) {
      voice.report.mockResolvedValue([report]);
      await pass(500);
      expect(people).toHaveTextContent(text);
    }
    set({ voiceBlocked: true });
    expect(people).toHaveTextContent('holding the sound back');
    set({ voiceRestricted: true });
    expect(people).toHaveTextContent('A moderator muted you');
  });
});
