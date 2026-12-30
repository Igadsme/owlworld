import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PASSWORD_MIN, type ActivityEntry, type Privacy } from '../../shared/protocol/api';
import { ACHIEVEMENTS, getQuest } from '../../shared/activities/quests';
import { ITEMS } from '../../shared/activities/items';
import { get, post, put } from '../net/api';
import { getVoice, leaveCampus, refreshSession, turnOnVoice } from '../game/session';
import { useGameStore } from '../state/store';
import { voiceSupported } from '../net/voice';
import {
  Button,
  ConfirmButton,
  Dialog,
  Empty,
  Field,
  FormError,
  Key,
  Select,
  Slider,
  Tabs,
  Toggle,
  useSubmit,
} from './kit';

const percent = (value: number): string => `${Math.round(value * 100)}%`;
type SettingsTab = 'graphics' | 'controls' | 'sound' | 'voice' | 'comfort';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings: set, applyPreset, resetSettings, phase } = useGameStore();
  const [tab, setTab] = useState<SettingsTab>('graphics');
  return (
    <Dialog title="Settings" onClose={onClose}>
      <Tabs
        label="Settings sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'graphics', label: 'Graphics' },
          { id: 'controls', label: 'Camera' },
          { id: 'sound', label: 'Sound' },
          { id: 'voice', label: 'Voice' },
          { id: 'comfort', label: 'Comfort' },
        ]}
      >
        {tab === 'graphics' && (
          <>
            <Select
              label="Graphics quality"
              hint="A preset. Fine-tune it below."
              value={settings.graphicsQuality}
              options={[
                { value: 'low', label: 'Low, for older laptops' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'ultra', label: 'Ultra, for a desktop graphics card' },
              ]}
              onChange={applyPreset}
            />
            <Select
              label="Shadows"
              value={settings.shadows}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'low', label: 'Soft' },
                { value: 'high', label: 'Detailed' },
              ]}
              onChange={(shadows) => set({ shadows })}
            />
            <Select
              label="Textures"
              value={settings.textures}
              options={[
                { value: 'low', label: 'Simple' },
                { value: 'high', label: 'Detailed' },
              ]}
              onChange={(textures) => set({ textures })}
            />
            <Select
              label="Crowd"
              hint="How many students are drawn around you."
              value={settings.crowdDensity}
              options={[
                { value: 'off', label: 'Only people you can talk to' },
                { value: 'low', label: 'Quiet' },
                { value: 'medium', label: 'Busy' },
                { value: 'high', label: 'Between classes' },
              ]}
              onChange={(crowdDensity) => set({ crowdDensity })}
            />
            <Select
              label="Frame rate limit"
              value={String(settings.frameLimit) as '30' | '60' | '0'}
              options={[
                { value: '30', label: '30, saves battery' },
                { value: '60', label: '60' },
                { value: '0', label: 'No limit' },
              ]}
              onChange={(limit) => set({ frameLimit: Number(limit) as 0 | 30 | 60 })}
            />
            <Slider
              label="Resolution"
              min={0.5}
              max={1}
              step={0.05}
              value={settings.resolutionScale}
              format={percent}
              onChange={(resolutionScale) => set({ resolutionScale })}
            />
            <Toggle
              label="Adjust resolution automatically"
              hint="Lowers it for a moment when things get busy."
              checked={settings.dynamicResolution}
              onChange={(dynamicResolution) => set({ dynamicResolution })}
            />
            {phase !== 'MAIN_MENU' && (
              <p className="field-hint">
                Quality, shadow, and texture changes redraw the campus, which takes a few seconds.
              </p>
            )}
          </>
        )}
        {tab === 'controls' && (
          <>
            <Slider
              label="Mouse sensitivity"
              min={0.25}
              max={2}
              step={0.05}
              value={settings.mouseSensitivity}
              format={percent}
              onChange={(mouseSensitivity) => set({ mouseSensitivity })}
            />
            <Slider
              label="Camera distance"
              min={2.5}
              max={11}
              step={0.5}
              value={settings.cameraDistance}
              format={(value) => `${value.toFixed(1)} m`}
              onChange={(cameraDistance) => set({ cameraDistance })}
            />
            <Toggle
              label="Invert vertical look"
              checked={settings.invertY}
              onChange={(invertY) => set({ invertY })}
            />
            <h3>Keys</h3>
            <ControlsList />
          </>
        )}
        {tab === 'sound' && (
          <>
            <Slider
              label="Everything"
              min={0}
              max={1}
              step={0.05}
              value={settings.volumeMaster}
              format={percent}
              onChange={(volumeMaster) => set({ volumeMaster })}
            />
            <Slider
              label="Campus ambience"
              min={0}
              max={1}
              step={0.05}
              value={settings.volumeAmbience}
              format={percent}
              onChange={(volumeAmbience) => set({ volumeAmbience })}
            />
            <Slider
              label="Footsteps and effects"
              min={0}
              max={1}
              step={0.05}
              value={settings.volumeEffects}
              format={percent}
              onChange={(volumeEffects) => set({ volumeEffects })}
            />
            <Slider
              label="Other people's voices"
              min={0}
              max={1}
              step={0.05}
              value={settings.volumeVoice}
              format={percent}
              onChange={(volumeVoice) => set({ volumeVoice })}
            />
          </>
        )}
        {tab === 'voice' && <VoiceSettings />}
        {tab === 'comfort' && (
          <>
            <Toggle
              label="Reduce motion"
              hint="Stops interface animation, sprint zoom, and the moving menu backdrop."
              checked={settings.reducedMotion}
              onChange={(reducedMotion) => set({ reducedMotion })}
            />
            <Toggle
              label="Larger text"
              checked={settings.largeText}
              onChange={(largeText) => set({ largeText })}
            />
            <Toggle
              label="Names over people"
              checked={settings.showNameplates}
              onChange={(showNameplates) => set({ showNameplates })}
            />
            <Toggle
              label="Minimap"
              checked={settings.showMinimap}
              onChange={(showMinimap) => set({ showMinimap })}
            />
          </>
        )}
      </Tabs>
      <div className="sheet-foot">
        <ConfirmButton
          label="Reset all settings"
          confirm="Reset everything here?"
          onConfirm={resetSettings}
        />
      </div>
    </Dialog>
  );
}

function VoiceSettings() {
  const { settings, updateSettings: set, voice } = useGameStore();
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
  }, [refresh, voice]);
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
  const canPickSpeaker =
    typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  return (
    <>
      <p className="lead">
        Voice carries about 20 meters and gets quieter with distance. It goes straight between
        players and is never recorded.
      </p>
      <Toggle
        label="Push to talk"
        hint="Hold V while speaking. Turn off for an open microphone."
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
      {getVoice() && voice !== 'on' && (
        <Button icon="mic" busy={voice === 'starting'} onClick={() => turnOnVoice()}>
          Turn on voice chat
        </Button>
      )}
      {devices.some((device) => device.kind === 'audioinput' && !device.label) && (
        <p className="field-hint">Device names appear once you allow the microphone.</p>
      )}
    </>
  );
}

export function VoiceIntro({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Turn on voice chat?" size="small" onClose={onClose}>
      <p className="lead">People within about 20 meters will hear you, and you will hear them.</p>
      <ul className="plain-list">
        <li>Nothing is recorded. You can mute yourself or leave at any time.</li>
        <li>Mute, block, or report anyone from their profile.</li>
        <li>
          Sound goes straight between computers, so the people you talk to could find out your
          internet address.
        </li>
      </ul>
      <div className="row">
        <Button
          kind="primary"
          icon="mic"
          data-autofocus
          onClick={() => {
            onClose();
            turnOnVoice(true);
          }}
        >
          Turn on
        </Button>
        <Button kind="quiet" onClick={onClose}>
          Not now
        </Button>
      </div>
    </Dialog>
  );
}

const CONTROLS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'Walk, or use the arrow keys'],
  [['Shift'], 'Run'],
  [['Space'], 'Jump'],
  [['Drag'], 'Look around'],
  [['Q', 'C'], 'Turn the camera'],
  [['Z', 'X'], 'Tilt the camera'],
  [['Scroll'], 'Zoom'],
  [['E'], 'Do what the prompt says'],
  [['Enter'], 'Chat'],
  [['V'], 'Talk, while voice is on'],
  [['1', '7'], 'Emotes'],
  [['M'], 'Map'],
  [['J'], 'Journal'],
  [['B'], 'Backpack'],
  [['P'], 'People'],
  [['R'], 'Go back to the entrance'],
  [['Esc'], 'Close or pause'],
];

export function ControlsList() {
  return (
    <dl className="controls-list">
      {CONTROLS.map(([keys, action]) => (
        <div key={action}>
          <dt>
            {keys.map((key) => (
              <Key key={key}>{key}</Key>
            ))}
          </dt>
          <dd>{action}</dd>
        </div>
      ))}
    </dl>
  );
}

function PrivacySettings({ privacy }: { privacy: Privacy }) {
  const submit = useSubmit();
  const set = (patch: Partial<Privacy>): void => {
    const next = { ...privacy, ...patch };
    void submit.run(async () => {
      await put('/api/me/privacy', next);
      const { me } = useGameStore.getState();
      if (me) useGameStore.setState({ me: { ...me, privacy: next } });
    });
  };
  const audience = [
    { value: 'everyone', label: 'Everyone' },
    { value: 'friends', label: 'Friends' },
    { value: 'nobody', label: 'Nobody' },
  ] as const;
  return (
    <>
      <Toggle
        label="Show when I am online"
        checked={privacy.showOnline}
        onChange={(showOnline) => set({ showOnline })}
      />
      <Toggle
        label="Accept friend requests"
        checked={privacy.friendRequests}
        onChange={(friendRequests) => set({ friendRequests })}
      />
      <Toggle
        label="Share my location with friends"
        hint="Friends on the same campus see you on their map."
        checked={privacy.shareLocation}
        onChange={(shareLocation) => set({ shareLocation })}
      />
      <Select
        label="Who can message me"
        value={privacy.directMessages}
        options={audience}
        onChange={(directMessages) => set({ directMessages })}
      />
      <Select
        label="Who can invite me to groups"
        value={privacy.groupInvites}
        options={audience}
        onChange={(groupInvites) => set({ groupInvites })}
      />
      <Select
        label="Who can talk to me by voice"
        value={privacy.voice}
        options={audience.slice(0, 2) as { value: Privacy['voice']; label: string }[]}
        onChange={(voice) => set({ voice })}
      />
      <FormError>{submit.error}</FormError>
    </>
  );
}

function describe(entry: ActivityEntry): string {
  switch (entry.kind) {
    case 'quest':
      return `Finished ${getQuest(entry.ref)?.name ?? entry.ref}`;
    case 'achievement':
      return `Earned ${ACHIEVEMENTS.find((achievement) => achievement.id === entry.ref)?.name ?? entry.ref}`;
    case 'purchase':
      return `Bought ${ITEMS.find((item) => item.id === entry.ref)?.name ?? entry.ref}`;
    case 'minigame':
      return `Played ${entry.ref}`;
    default:
      return `${entry.kind} ${entry.ref}`.trim();
  }
}

function History() {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const submit = useSubmit();
  const { run } = submit;
  useEffect(
    () => void run(async () => setEntries(await get<ActivityEntry[]>('/api/me/activity'))),
    [run],
  );
  if (submit.error) return <FormError>{submit.error}</FormError>;
  if (!entries) return <Empty>Loading…</Empty>;
  if (entries.length === 0) return <Empty>What you do on campus will be listed here.</Empty>;
  return (
    <ul className="people-list">
      {entries.map((entry) => (
        <li key={`${entry.at}:${entry.kind}:${entry.ref}`}>
          <strong>{describe(entry)}</strong>
          <span>
            {new Date(entry.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
        </li>
      ))}
    </ul>
  );
}

const read = (form: HTMLFormElement, name: string): string => {
  const entry = new FormData(form).get(name);
  return typeof entry === 'string' ? entry : '';
};

export function Account({ onClose }: { onClose: () => void }) {
  const { me, toast } = useGameStore();
  const [tab, setTab] = useState<'you' | 'privacy' | 'history' | 'security'>('you');
  const bio = useSubmit();
  const upgrade = useSubmit();
  const password = useSubmit();
  const remove = useSubmit();
  if (!me) return null;
  const saveBio = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = read(event.currentTarget, 'bio');
    void bio.run(async () => {
      await put('/api/me/profile', { bio: text });
      await refreshSession();
      toast('info', 'Profile saved');
    });
  };
  const download = (): void =>
    void bio.run(async () => {
      const data = await get<unknown>('/api/me/export');
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'owlworld-data.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  return (
    <Dialog title="Account and privacy" onClose={onClose}>
      <Tabs
        label="Account sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'you', label: 'You' },
          { id: 'privacy', label: 'Privacy' },
          { id: 'history', label: 'History' },
          { id: 'security', label: 'Security' },
        ]}
      >
        {tab === 'you' && (
          <>
            <p className="profile-line">
              <strong>{me.username}</strong> {me.email ?? 'Visitor pass'}
              {me.email && !me.emailVerified && <span className="tag">Email not confirmed</span>}
            </p>
            {me.email && !me.emailVerified && (
              <Button
                busy={bio.busy}
                onClick={() =>
                  void bio.run(async () => {
                    await post('/api/me/verification');
                    toast('info', 'Confirmation sent', 'Check your inbox.');
                  })
                }
              >
                Send the confirmation email again
              </Button>
            )}
            {me.guest && (
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const body = {
                    email: read(event.currentTarget, 'email'),
                    password: read(event.currentTarget, 'password'),
                  };
                  void upgrade.run(async () => {
                    await post('/api/me/upgrade', body);
                    await refreshSession();
                    toast(
                      'info',
                      'Your progress is saved',
                      'Log in with that email from any computer.',
                    );
                  });
                }}
              >
                <p className="lead">
                  Visitor passes live in this browser. Add an email and password to keep everything
                  you have done.
                </p>
                <Field
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  error={upgrade.fields.email}
                />
                <Field
                  label="Password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  hint={`At least ${PASSWORD_MIN} characters.`}
                  error={upgrade.fields.password}
                />
                <FormError>{upgrade.error}</FormError>
                <Button kind="primary" type="submit" busy={upgrade.busy}>
                  Save my progress
                </Button>
              </form>
            )}
            <form onSubmit={saveBio} noValidate>
              <div className="field">
                <label htmlFor="bio">About you</label>
                <textarea id="bio" name="bio" rows={3} maxLength={200} defaultValue={me.bio} />
                <p className="field-hint">
                  Shown on your profile. Leave out anything you would not tell a stranger.
                </p>
              </div>
              <FormError>{bio.error ?? bio.fields.bio ?? null}</FormError>
              <Button type="submit" busy={bio.busy}>
                Save profile
              </Button>
            </form>
          </>
        )}
        {tab === 'privacy' && <PrivacySettings privacy={me.privacy} />}
        {tab === 'history' && <History />}
        {tab === 'security' && (
          <>
            {!me.guest && (
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const body = { current: read(form, 'current'), next: read(form, 'next') };
                  void password.run(async () => {
                    await post('/api/me/password', body);
                    form.reset();
                    toast('info', 'Password changed', 'Other devices have been signed out.');
                  });
                }}
              >
                <h3>Change password</h3>
                <Field
                  label="Current password"
                  name="current"
                  type="password"
                  autoComplete="current-password"
                  error={password.fields.current ?? password.fields.password}
                />
                <Field
                  label="New password"
                  name="next"
                  type="password"
                  autoComplete="new-password"
                  hint={`At least ${PASSWORD_MIN} characters.`}
                  error={password.fields.next}
                />
                <FormError>{password.error}</FormError>
                <Button type="submit" busy={password.busy}>
                  Change password
                </Button>
              </form>
            )}
            <h3>Your data</h3>
            <p className="field-hint">
              A file with your account, characters, progress, and friends.
            </p>
            <Button busy={bio.busy} onClick={download}>
              Download my data
            </Button>
            <form
              noValidate
              className="danger-zone"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                void remove.run(async () => {
                  await post('/api/me/delete', {
                    confirm: read(form, 'confirm'),
                    ...(me.guest ? {} : { password: read(form, 'password') }),
                  });
                  useGameStore.getState().openPanel(null);
                  await leaveCampus();
                  await refreshSession();
                  toast('info', 'Account deleted');
                });
              }}
            >
              <h3>Delete account</h3>
              <p className="field-hint">
                Removes your characters, progress, messages, and friends for good.
              </p>
              {!me.guest && (
                <Field
                  label="Password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  error={remove.fields.password}
                />
              )}
              <Field
                label="Type DELETE to confirm"
                name="confirm"
                autoComplete="off"
                error={remove.fields.confirm}
              />
              <FormError>{remove.error}</FormError>
              <Button kind="danger" type="submit" busy={remove.busy}>
                Delete my account
              </Button>
            </form>
          </>
        )}
      </Tabs>
    </Dialog>
  );
}
