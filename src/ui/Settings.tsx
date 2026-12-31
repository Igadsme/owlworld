import { useEffect, useState, type FormEvent } from 'react';
import {
  ACTION_IDS,
  ACTIONS,
  keyName,
  mainKey,
  rebind,
  type Action,
} from '../../shared/core/bindings';
import { PASSWORD_MIN, type ActivityEntry, type Privacy } from '../../shared/protocol/api';
import { ACHIEVEMENTS, getQuest } from '../../shared/activities/quests';
import { ITEMS } from '../../shared/activities/items';
import { get, post, put } from '../net/api';
import { PAD_HELP } from '../game/input/Controller';
import { leaveCampus, refreshSession } from '../game/session';
import { useGameStore } from '../state/store';
import { VoiceSettings } from './Voice';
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

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const {
    settings,
    updateSettings: set,
    applyPreset,
    resetSettings,
    phase,
    settingsTab: tab,
    set: patch,
  } = useGameStore();
  return (
    <Dialog title="Settings" onClose={onClose}>
      <Tabs
        label="Settings sections"
        value={tab}
        onChange={(settingsTab) => patch({ settingsTab })}
        tabs={[
          { id: 'graphics', label: 'Graphics' },
          { id: 'controls', label: 'Controls' },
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
              label="Light effects"
              hint="Shading in corners, glow, and haze. The highest adds sunbeams, reflections of what is on screen, and calmer edges."
              value={settings.effects}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'low', label: 'On' },
                { value: 'high', label: 'On, with reflections' },
              ]}
              onChange={(effects) => set({ effects })}
            />
            <Toggle
              label="Motion blur"
              hint="Smears the picture a little while the camera turns fast. Needs light effects."
              checked={settings.motionBlur}
              onChange={(motionBlur) => set({ motionBlur })}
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
                Quality, shadow, texture, and light changes redraw the campus, which takes a few
                seconds.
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
            <Slider
              label="Field of view"
              min={45}
              max={90}
              step={1}
              value={settings.fieldOfView}
              format={(value) => `${value}°`}
              onChange={(fieldOfView) => set({ fieldOfView })}
            />
            <Select
              label="View"
              value={settings.cameraView}
              options={[
                { value: 'third', label: 'Behind your character' },
                { value: 'first', label: 'Through their eyes' },
              ]}
              onChange={(cameraView) => set({ cameraView })}
            />
            <Select
              label="Camera position"
              value={settings.cameraSide}
              options={[
                { value: 'centre', label: 'Straight behind' },
                { value: 'right', label: 'Over the right shoulder' },
                { value: 'left', label: 'Over the left shoulder' },
              ]}
              onChange={(cameraSide) => set({ cameraSide })}
            />
            <h3>Keys</h3>
            <ControlsList />
            <h3>Game controller</h3>
            <Toggle
              label="Use a controller"
              hint="Plug it in or pair it, then press any button on it."
              checked={settings.controller}
              onChange={(controller) => set({ controller })}
            />
            {settings.controller && (
              <Slider
                label="Stick speed"
                min={0.25}
                max={2}
                step={0.05}
                value={settings.controllerSpeed}
                format={percent}
                onChange={(controllerSpeed) => set({ controllerSpeed })}
              />
            )}
            <ControllerHelp />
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
            <Select
              label="On screen"
              hint="What to do and what went wrong always shows, and so does voice while it is on."
              value={settings.hud}
              options={[
                { value: 'full', label: 'Everything' },
                { value: 'minimal', label: 'Time, place, and where you are heading' },
                { value: 'none', label: 'Only the campus' },
              ]}
              onChange={(hud) => set({ hud })}
            />
            <Slider
              label="Size of what is on screen"
              min={0.8}
              max={1.4}
              step={0.05}
              value={settings.hudScale}
              format={percent}
              onChange={(hudScale) => set({ hudScale })}
            />
            <Toggle
              label="Minimap"
              checked={settings.showMinimap}
              onChange={(showMinimap) => set({ showMinimap })}
            />
            <Toggle
              label="Compass"
              checked={settings.showCompass}
              onChange={(showCompass) => set({ showCompass })}
            />
            <Toggle
              label="Clear view"
              hint="Puts the buttons away while you walk or talk. They return when you stop."
              checked={settings.quietHud}
              onChange={(quietHud) => set({ quietHud })}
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

/** Every action with its key. Pressing one waits for the next key and puts the action on it. */
export function ControlsList() {
  const { settings, updateSettings, toast } = useGameStore();
  const { keys } = settings;
  const [waiting, setWaiting] = useState<Action | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      setWaiting(null);
      if (event.code === 'Escape') return;
      const next = rebind(keys, waiting, event.code);
      if (next) updateSettings({ keys: next });
      else toast('info', 'That key is taken', 'It belongs to the browser or to an emote.');
    };
    // First in line, so neither the window nor the game reacts to the chosen key.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [waiting, keys, updateSettings, toast]);
  return (
    <>
      <p className="field-hint">Choose a key to change it, then press the new one.</p>
      <ul className="keys-list">
        {ACTION_IDS.map((action) => {
          const name = keyName(mainKey(keys, action));
          return (
            <li key={action}>
              <span>{ACTIONS[action].label}</span>
              <button
                type="button"
                className="key-button"
                aria-label={
                  waiting === action
                    ? `Press a key for ${ACTIONS[action].label}`
                    : `${ACTIONS[action].label}: ${name}. Change`
                }
                aria-pressed={waiting === action}
                onClick={() => setWaiting(waiting === action ? null : action)}
                onBlur={() => setWaiting(null)}
              >
                {waiting === action ? 'Press a key' : name}
              </button>
            </li>
          );
        })}
      </ul>
      {Object.keys(keys).length > 0 && (
        <Button onClick={() => updateSettings({ keys: {} })}>Put the usual keys back</Button>
      )}
      <p className="field-hint">
        Emotes are on <Key>1</Key> to <Key>7</Key>. <Key>Esc</Key> closes a window or pauses.
      </p>
    </>
  );
}

function ControllerHelp() {
  return (
    <dl className="controls-list">
      {PAD_HELP.map(([button, action]) => (
        <div key={button}>
          <dt>{button}</dt>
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
