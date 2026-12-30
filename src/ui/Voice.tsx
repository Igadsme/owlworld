import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getVoice, iceSettings, turnOnVoice } from '../game/session';
import { micFailure, micProblem, type MicState } from '../net/microphone';
import { voiceSupported, type LinkReport } from '../net/voice';
import { checkRoutes, MicrophoneTest, playTestSound, type Routes } from '../net/voiceCheck';
import { keyName, keysFor, mainKey } from '../../shared/core/bindings';
import { useGameStore } from '../state/store';
import { Icon } from './icons';
import { Button, Dialog, Empty, Select, Toggle } from './kit';

const openVoiceSettings = (): void =>
  useGameStore.getState().set({ panel: 'settings', settingsTab: 'voice' });

const isTyping = (target: EventTarget | null): boolean =>
  (target instanceof HTMLInputElement && !['checkbox', 'range'].includes(target.type)) ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement;

/** Hold the talk key, for as long as voice is on. */
function usePushToTalk(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const key = (down: boolean) => (event: KeyboardEvent) => {
      const { keys } = useGameStore.getState().settings;
      if (
        !keysFor(keys, 'talk').includes(event.code) ||
        event.repeat ||
        (down && isTyping(event.target))
      )
        return;
      getVoice()?.hold(down);
    };
    const down = key(true);
    const up = key(false);
    const release = (): void => getVoice()?.hold(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, [on]);
}

const SHORT_PROBLEM: Partial<Record<MicState, string>> = {
  insecure: 'Microphone needs https',
  denied: 'Microphone blocked',
  missing: 'No microphone found',
  busy: 'Microphone did not open',
};

export function VoiceButton() {
  const state = useGameStore();
  const { voice, voiceMic: mic, voiceMuted, talking, settings, speakers, roster, set } = state;
  const on = voice === 'on';
  usePushToTalk(on);

  const nameOf = (id: string): string => roster[id]?.name ?? 'someone';
  const talkers = Object.keys(speakers).filter((id) => roster[id]);
  const links = Object.entries(state.voiceLinks);
  const named = (wanted: string): string =>
    links
      .filter(([, link]) => link.state === wanted)
      .map(([id]) => nameOf(id))
      .join(', ');

  const speaking = voiceMuted
    ? 'You are muted'
    : talking
      ? 'You are talking'
      : settings.pushToTalk
        ? `Hold ${keyName(mainKey(settings.keys, 'talk'))} to talk`
        : 'Open microphone';
  const status = {
    off: 'Voice is off',
    starting: 'Turning voice on',
    unsupported: 'This browser cannot do voice chat. Text chat still works.',
    error: state.voiceDetail ?? 'Voice could not start. Try again.',
    on: state.voiceRestricted
      ? 'A moderator muted you for now'
      : state.voiceBlocked
        ? 'Click anywhere to hear people'
        : mic === 'on'
          ? speaking
          : mic === 'asking'
            ? 'Asking for your microphone'
            : (SHORT_PROBLEM[mic] ?? 'Listening only'),
  }[voice];
  const failed = named('failed');
  const connecting = named('connecting');
  const nearby =
    talkers.length > 0
      ? `${talkers.map(nameOf).join(', ')} talking nearby`
      : failed
        ? `Cannot connect to ${failed}`
        : connecting
          ? `Connecting to ${connecting}`
          : links.length > 0
            ? `Connected with ${links.length === 1 ? nameOf(links[0][0]) : `${links.length} people`}`
            : 'Nobody nearby has voice on';

  const canTalk = on && mic === 'on';
  return (
    <div
      className={`voice ${canTalk ? 'is-on' : ''} ${talking ? 'is-talking' : ''}`}
      data-testid="voice"
      data-voice={voice}
      data-mic={mic}
    >
      <div className="voice-row">
        <button
          type="button"
          className="voice-main"
          aria-label={
            !on
              ? 'Turn on voice chat'
              : canTalk
                ? voiceMuted
                  ? 'Unmute microphone'
                  : 'Mute microphone'
                : 'Turn on microphone'
          }
          onClick={() => {
            if (canTalk) set({ voiceMuted: !voiceMuted });
            else if (on) void getVoice()?.openMicrophone();
            else if (voice !== 'starting') turnOnVoice();
          }}
        >
          <Icon name={canTalk && !voiceMuted ? 'mic' : 'micOff'} />
        </button>
        <span className="voice-status">
          <span role="status" title={micProblem(mic) ?? undefined}>
            {status}
          </span>
          {on && !state.voiceRestricted && (
            <small className={talkers.length > 0 ? 'voice-names' : ''} data-testid="voice-nearby">
              {nearby}
            </small>
          )}
        </span>
        {on && (
          <button type="button" className="text-button" onClick={() => getVoice()?.stop()}>
            Leave
          </button>
        )}
        <button
          type="button"
          className="icon-button small"
          aria-label="Voice settings"
          onClick={openVoiceSettings}
        >
          <Icon name="sliders" size={16} />
        </button>
      </div>
    </div>
  );
}

export function VoiceIntro({ onClose }: { onClose: () => void }) {
  const [relayOnly, setRelayOnly] = useState(false);
  useEffect(() => {
    iceSettings()
      .then((ice) => setRelayOnly(ice.relayOnly))
      .catch(() => undefined);
  }, []);
  const choose = (choice: 'talk' | 'listen'): void => {
    onClose();
    turnOnVoice(choice);
  };
  return (
    <Dialog title="Turn on voice chat?" size="small" onClose={onClose}>
      <p className="lead">
        People within about 20 meters who also turned voice on will hear you, and you will hear
        them.
      </p>
      <ul className="plain-list">
        <li>Nothing is recorded. You can mute yourself or leave at any time.</li>
        <li>Mute, block, or report anyone from their profile.</li>
        <li>
          {relayOnly
            ? "Sound goes through the game's relay, encrypted, so others do not see your internet address."
            : 'Sound goes straight between computers, so the people you talk to could find out your internet address.'}
        </li>
      </ul>
      <div className="row">
        <Button kind="primary" icon="mic" data-autofocus onClick={() => choose('talk')}>
          Turn on
        </Button>
        <Button onClick={() => choose('listen')}>Just listen</Button>
        <Button kind="quiet" onClick={onClose}>
          Not now
        </Button>
      </div>
    </Dialog>
  );
}

export function VoiceSettings() {
  const { settings, updateSettings: set, voice, voiceMic } = useGameStore();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const refresh = useCallback(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refresh);
  }, [refresh, voice, voiceMic]);
  if (!voiceSupported())
    return <Empty>This browser cannot do voice chat. Text chat works everywhere.</Empty>;
  const list = (kind: MediaDeviceKind, saved: string): { value: string; label: string }[] => {
    const found = devices
      .filter((device) => device.kind === kind && device.deviceId && device.deviceId !== 'default')
      .map((device, i) => ({ value: device.deviceId, label: device.label || `Device ${i + 1}` }));
    const missing =
      saved && !found.some((device) => device.value === saved)
        ? [{ value: saved, label: 'Saved device (not connected)' }]
        : [];
    return [{ value: '', label: 'System default' }, ...found, ...missing];
  };
  const canPickSpeaker = 'setSinkId' in AudioContext.prototype;
  return (
    <>
      <p className="lead">
        Voice carries about 20 meters and gets quieter with distance. It is never recorded. You can
        listen without a microphone.
      </p>
      {getVoice() && voice !== 'on' && (
        <Button icon="mic" busy={voice === 'starting'} onClick={() => turnOnVoice()}>
          Turn on voice chat
        </Button>
      )}
      <Toggle
        label="Push to talk"
        hint={`Hold ${keyName(mainKey(settings.keys, 'talk'))} while speaking. Turn off for an open microphone.`}
        checked={settings.pushToTalk}
        onChange={(pushToTalk) => set({ pushToTalk })}
      />
      <Select
        label="Microphone"
        value={settings.microphoneId}
        options={list('audioinput', settings.microphoneId)}
        onChange={(microphoneId) => set({ microphoneId })}
      />
      {canPickSpeaker ? (
        <Select
          label="Speakers"
          value={settings.speakerId}
          options={list('audiooutput', settings.speakerId)}
          onChange={(speakerId) => set({ speakerId })}
        />
      ) : (
        <p className="field-hint">This browser always uses your system's speakers.</p>
      )}
      {devices.some((device) => device.kind === 'audioinput' && !device.label) && (
        <p className="field-hint">Device names appear once you allow the microphone.</p>
      )}
      <VoiceCheck
        microphones={devices.filter((device) => device.kind === 'audioinput').length}
        onDevices={refresh}
      />
    </>
  );
}

type Verdict = 'good' | 'bad' | 'unknown';

function Finding({
  verdict,
  title,
  children,
}: {
  verdict: Verdict;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className={`finding is-${verdict}`}>
      <strong>
        {title}
        <span className="finding-verdict">
          {{ good: 'Works', bad: 'Problem', unknown: 'Not tested' }[verdict]}
        </span>
      </strong>
      <div>{children}</div>
    </li>
  );
}

/** A level bar that moves without re-rendering anything. */
function Meter({ label, read }: { label: string; read: () => number }) {
  const bar = useRef<HTMLSpanElement>(null);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    let shown = 0;
    const timer = window.setInterval(() => {
      // Speech sits low on a straight scale; the root spreads it out.
      shown = Math.max(Math.min(1, Math.sqrt(latest.current() * 3)), shown * 0.8);
      if (bar.current) bar.current.style.width = `${Math.round(shown * 100)}%`;
    }, 60);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="meter" role="img" aria-label={label}>
      <span ref={bar} />
    </span>
  );
}

function MicrophoneCheck({ microphones, onDevices }: CheckProps) {
  const { settings, voiceMic } = useGameStore();
  const [test, setTest] = useState<MicrophoneTest | null>(null);
  const [failure, setFailure] = useState<MicState | null>(null);
  const [heard, setHeard] = useState(false);
  const [echo, setEcho] = useState(false);
  const [busy, setBusy] = useState(false);
  const { microphoneId, speakerId } = settings;
  const stop = useCallback(() => {
    setTest(null);
    setEcho(false);
  }, []);
  // Closed when the panel goes away, and when another device is picked.
  useEffect(() => () => test?.close(), [test]);
  useEffect(() => stop, [microphoneId, speakerId, stop]);

  const start = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    setHeard(false);
    try {
      setTest(await MicrophoneTest.open(microphoneId, speakerId));
      onDevices();
    } catch (error) {
      setFailure(micFailure(error));
    } finally {
      setBusy(false);
    }
  };
  const problem = micProblem(failure ?? (window.isSecureContext === false ? 'insecure' : voiceMic));
  return (
    <Finding verdict={problem ? 'bad' : heard ? 'good' : 'unknown'} title="Your microphone">
      {problem && <p>{problem}</p>}
      {test ? (
        <>
          <p>
            {heard
              ? `${test.name || 'Your microphone'} hears you.`
              : 'Say something. The bar should move.'}
          </p>
          <Meter
            label="Microphone level"
            read={() => {
              const level = test.level();
              if (level > 0.02) setHeard(true);
              return level;
            }}
          />
          <div className="row">
            <Button
              aria-pressed={echo}
              onClick={() => {
                test.hearMyself(!echo);
                setEcho(!echo);
              }}
            >
              {echo ? 'Stop hearing myself' : 'Hear myself'}
            </Button>
            <Button kind="quiet" onClick={stop}>
              Stop test
            </Button>
          </div>
        </>
      ) : (
        <>
          {!problem && (
            <p>
              {microphones === 0
                ? 'None seen yet. Testing asks for permission first.'
                : 'Nothing is sent to anyone during the test.'}
            </p>
          )}
          <Button busy={busy} onClick={() => void start()}>
            Test microphone
          </Button>
        </>
      )}
    </Finding>
  );
}

function SpeakerCheck() {
  const { settings } = useGameStore();
  const [state, setState] = useState<'idle' | 'playing' | 'asked' | 'heard' | 'silent'>('idle');
  const volume = settings.volumeMaster * settings.volumeVoice;
  const play = async (): Promise<void> => {
    setState('playing');
    await playTestSound(settings.speakerId, volume).catch(() => undefined);
    setState('asked');
  };
  return (
    <Finding
      verdict={state === 'heard' ? 'good' : state === 'silent' || volume === 0 ? 'bad' : 'unknown'}
      title="Your speakers"
    >
      {volume === 0 ? (
        <p>The game's volume or other people's voices are set to zero in the Sound section.</p>
      ) : state === 'silent' ? (
        <p>
          Turn up your computer's volume, pick another device under Speakers, and look for a muted
          tab in the browser.
        </p>
      ) : (
        <p>{state === 'asked' ? 'Did you hear two notes?' : 'Plays two notes.'}</p>
      )}
      <div className="row">
        {state === 'asked' && (
          <>
            <Button onClick={() => setState('heard')}>Yes</Button>
            <Button onClick={() => setState('silent')}>No</Button>
          </>
        )}
        <Button
          kind={state === 'asked' ? 'quiet' : undefined}
          busy={state === 'playing'}
          onClick={() => void play()}
        >
          {state === 'idle' || state === 'playing' ? 'Play test sound' : 'Play again'}
        </Button>
      </div>
    </Finding>
  );
}

function NetworkCheck() {
  const { me } = useGameStore();
  const [routes, setRoutes] = useState<Routes | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me)
    return (
      <Finding verdict="unknown" title="Your connection">
        <p>Voice works between players online. Sign in or get a guest pass to test this part.</p>
      </Finding>
    );
  const run = async (): Promise<void> => {
    setBusy(true);
    setRoutes(
      await iceSettings()
        .then(checkRoutes)
        .catch(() => 'failed' as const),
    );
    setBusy(false);
  };
  const text =
    routes === null
      ? 'Checks whether sound can leave your network.'
      : routes === 'failed'
        ? 'The game server did not answer. Try again in a moment.'
        : {
            works: 'The voice relay answers, so you can reach people on any network.',
            fails:
              'The voice relay cannot be reached. A firewall, VPN, or school network may block it. Try another network.',
            none: routes.outside
              ? 'You can connect directly to most people. This server has no voice relay, so some networks will not work.'
              : 'This server has no voice relay. You can talk to people on this computer and on the same network, but usually not beyond.',
          }[routes.relay];
  const verdict =
    routes === null ? 'unknown' : routes === 'failed' || routes.relay === 'fails' ? 'bad' : 'good';
  return (
    <Finding verdict={verdict} title="Your connection">
      <p>{text}</p>
      <Button busy={busy} onClick={() => void run()}>
        Test connection
      </Button>
    </Finding>
  );
}

const describeLink = (link: LinkReport): string => {
  if (link.state === 'failed')
    return 'No connection. One of your networks blocks it. Still trying.';
  if (link.state === 'connecting') return 'Connecting';
  const facts = [
    link.route === 'relay' ? 'through the relay' : 'directly',
    ...(link.delay === null ? [] : [`${link.delay} ms`]),
    ...(link.lost > 0.02 ? [`${Math.round(link.lost * 100)}% lost on the way`] : []),
  ];
  const heard = !link.mic
    ? 'only listening'
    : link.received === 0
      ? 'nothing received yet'
      : `${link.received} kB of sound received, volume ${Math.round(link.gain * 100)}%`;
  return `Connected ${facts.join(', ')}; ${heard}`;
};

function NearbyCheck() {
  const { voice, voiceRestricted, voiceBlocked, roster } = useGameStore();
  const [links, setLinks] = useState<LinkReport[]>([]);
  useEffect(() => {
    if (voice !== 'on') return setLinks([]);
    let current = true;
    const look = (): void =>
      void getVoice()
        ?.report()
        .then((next) => current && setLinks(next));
    look();
    const timer = window.setInterval(look, 500);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [voice]);
  const verdict: Verdict =
    voiceRestricted || voiceBlocked || links.some((link) => link.state === 'failed')
      ? 'bad'
      : links.some((link) => link.received > 0)
        ? 'good'
        : 'unknown';
  return (
    <Finding verdict={verdict} title="People near you">
      {voice !== 'on' ? (
        <p>Turn voice on to see who you are connected with.</p>
      ) : voiceRestricted ? (
        <p>A moderator muted you, so voice is paused until that ends.</p>
      ) : voiceBlocked ? (
        <p>The browser is holding the sound back. Click anywhere in the game.</p>
      ) : links.length === 0 ? (
        <p>
          Nobody within 25 meters has voice on. Both people need to turn it on, stand in the same
          place, and allow each other in their privacy settings.
        </p>
      ) : (
        <ul className="plain-list">
          {links.map((link) => (
            <li key={link.id}>
              <strong>{roster[link.id]?.name ?? 'Someone'}</strong> {describeLink(link)}
              {link.state === 'connected' && link.mic && (
                <Meter
                  label={`Sound from ${roster[link.id]?.name ?? 'someone'}`}
                  read={() => link.level}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </Finding>
  );
}

interface CheckProps {
  microphones: number;
  onDevices: () => void;
}

/** Everything between two people who cannot hear each other, one step at a time. */
function VoiceCheck(props: CheckProps) {
  return (
    <section aria-labelledby="voice-check">
      <h3 id="voice-check">Voice check</h3>
      <ul className="findings">
        <MicrophoneCheck {...props} />
        <SpeakerCheck />
        <NetworkCheck />
        <NearbyCheck />
      </ul>
    </section>
  );
}
