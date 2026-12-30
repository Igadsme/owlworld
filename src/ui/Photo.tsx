import { useEffect, useRef, useState } from 'react';
import { keyName, mainKey } from '../../shared/core/bindings';
import { formatHour, WEATHER_KINDS, type WeatherKind, worldTime } from '../../shared/env/clock';
import type { Emote } from '../../shared/protocol/binary';
import { PHOTO_WAIT_MS } from '../../shared/protocol/messages';
import { getZone } from '../../shared/world/zones';
import { getClient } from '../game/client/GameClient';
import { MARKS } from '../game/scene/PhotoRig';
import { getViewport } from '../game/scene/Viewport';
import { downloadPicture, keepPicture } from '../state/gallery';
import { type PhotoLook, type PhotoSettings, type Shot, useGameStore } from '../state/store';
import { SKY } from './moment';
import { Icon } from './icons';
import { Button, Key, Select, Slider, Tabs, Toggle } from './kit';

const POSES: { emote: Emote; label: string }[] = [
  { emote: 'wave', label: 'Wave' },
  { emote: 'cheer', label: 'Cheer' },
  { emote: 'dance', label: 'Dance' },
  { emote: 'point', label: 'Point' },
];

const FILMS: { value: PhotoLook; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'warm', label: 'Warm' },
  { value: 'cool', label: 'Cool' },
  { value: 'faded', label: 'Faded' },
  { value: 'mono', label: 'Black and white' },
];
const SIZES = [
  { value: 'screen', label: 'As on screen' },
  { value: '4k', label: '4K, 3840 pixels wide' },
] as const;
type Size = (typeof SIZES)[number]['value'];
const MOVES: { value: Shot; label: string }[] = [
  { value: 'orbit', label: 'Circle around you' },
  { value: 'push', label: 'Move in slowly' },
  { value: 'rise', label: 'Rise up' },
  { value: 'marks', label: 'Through your views' },
];
const SKIES: { value: WeatherKind | 'now'; label: string }[] = [
  { value: 'now', label: 'As it is' },
  ...WEATHER_KINDS.map((value) => ({ value, label: SKY[value][0] })),
];
type Tab = 'lens' | 'camera' | 'light' | 'pose';
const TABS: { id: Tab; label: string }[] = [
  { id: 'lens', label: 'Lens' },
  { id: 'camera', label: 'Camera' },
  { id: 'light', label: 'Light' },
  { id: 'pose', label: 'Pose' },
];
const stops = (value: number): string =>
  value === 0 ? 'As seen' : `${value > 0 ? '+' : ''}${value}`;

/** Replaces the HUD: a free camera, a few poses, and a button that saves the picture. */
export function PhotoMode() {
  const photo = useGameStore((state) => state.photo);
  const { keys, effects } = useGameStore((state) => state.settings);
  const set = useGameStore((state) => state.set);
  const toast = useGameStore((state) => state.toast);
  const [tools, setTools] = useState(true);
  const place = useGameStore((state) => state.place);
  const [tab, setTab] = useState<Tab>('lens');
  const [size, setSize] = useState<Size>('screen');
  const [busy, setBusy] = useState(false);
  /** Seconds until the group picture, while one is being set up. */
  const [count, setCount] = useState(0);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'KeyU' || event.repeat || event.ctrlKey || event.metaKey) return;
      setTools((shown) => !shown);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const latest = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    if (count === 0) return;
    const timer = window.setTimeout(() => {
      setCount(count - 1);
      if (count === 1) void latest.current();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [count]);
  if (!photo) return null;
  const marks = photo.marks ?? [];
  const change = (patch: Partial<PhotoSettings>): void => set({ photo: { ...photo, ...patch } });

  const take = async (): Promise<void> => {
    const view = getViewport();
    if (!view || busy) return;
    setBusy(true);
    const picture = await view.photograph(size === '4k' ? 3840 : 0);
    setBusy(false);
    if (!picture) {
      toast('warning', 'The picture was not saved', 'The browser could not read the screen.');
      return;
    }
    downloadPicture({ image: picture, at: Date.now() });
    const where = place ?? getZone(getClient()?.zone ?? 'kennesaw').name;
    const kept = await keepPicture(picture, where).then(
      () => true,
      () => false,
    );
    toast(
      'info',
      'Picture saved',
      kept
        ? 'It is in your downloads, and in the gallery on your phone.'
        : 'It is in your downloads. This browser did not let the phone keep a copy.',
    );
  };
  latest.current = take;
  const callEveryone = (): void => {
    getClient()?.send({ t: 'photo-call' });
    setCount(PHOTO_WAIT_MS / 1000);
  };
  const cap = (action: Parameters<typeof mainKey>[1]): string => keyName(mainKey(keys, action));

  return (
    <div className={`photo ${photo.drift ? 'is-film' : ''}`} data-testid="photo-mode">
      {photo.grid && <div className="photo-grid" aria-hidden="true" />}
      {count > 0 && (
        <p className="photo-count" role="status">
          {count}
        </p>
      )}
      {tools ? (
        <section className="photo-tools" aria-label="Photo mode">
          <Tabs label="Photo tools" value={tab} onChange={setTab} tabs={TABS}>
            {tab === 'lens' && (
              <>
                <Slider
                  label="Zoom"
                  min={15}
                  max={90}
                  step={1}
                  value={photo.fov}
                  format={(value) => `${value}°`}
                  onChange={(fov) => change({ fov })}
                />
                {effects === 'off' ? (
                  <p className="field-hint">
                    Blur, brightness, and film need light effects. Turn them on under Settings,
                    Graphics.
                  </p>
                ) : (
                  <>
                    <Slider
                      label="Background blur"
                      min={0}
                      max={1}
                      step={0.05}
                      value={photo.aperture ?? 0}
                      format={(value) => `${Math.round(value * 100)}%`}
                      onChange={(aperture) => change({ aperture })}
                    />
                    <Slider
                      label="Brightness"
                      min={-2}
                      max={2}
                      step={0.25}
                      value={photo.exposure ?? 0}
                      format={stops}
                      onChange={(exposure) => change({ exposure })}
                    />
                    <Select
                      label="Film"
                      value={photo.look ?? 'natural'}
                      options={FILMS}
                      onChange={(look) => change({ look })}
                    />
                  </>
                )}
                <Select label="Picture size" value={size} options={SIZES} onChange={setSize} />
              </>
            )}
            {tab === 'camera' && (
              <>
                <Toggle
                  label="Turn the camera on yourself"
                  hint="Held at arm's length. Drag to move your arm."
                  checked={photo.selfie ?? false}
                  onChange={(selfie) => change({ selfie, drift: false })}
                />
                <Toggle
                  label="Moving camera"
                  hint="It moves by itself, with film bars."
                  checked={photo.drift}
                  onChange={(drift) => change({ drift, selfie: false })}
                />
                {photo.drift && (
                  <Select
                    label="Movement"
                    value={photo.shot ?? 'orbit'}
                    options={MOVES}
                    onChange={(shot) => change({ shot })}
                  />
                )}
                <div className="row">
                  <Button
                    kind="quiet"
                    disabled={photo.drift || marks.length >= MARKS}
                    onClick={() => {
                      const mark = getViewport()?.mark();
                      if (mark) change({ marks: [...marks, mark], shot: 'marks' });
                    }}
                  >
                    Add this view
                  </Button>
                  <Button
                    kind="quiet"
                    disabled={marks.length === 0}
                    onClick={() => change({ marks: [] })}
                  >
                    Clear {marks.length} {marks.length === 1 ? 'view' : 'views'}
                  </Button>
                </div>
                <Slider
                  label="Tilt"
                  min={-30}
                  max={30}
                  step={1}
                  value={photo.tilt ?? 0}
                  format={(value) => `${value}°`}
                  onChange={(tilt) => change({ tilt })}
                />
                <Toggle
                  label="Lines in thirds"
                  hint="Helps with framing. They are not in the picture."
                  checked={photo.grid ?? false}
                  onChange={(grid) => change({ grid })}
                />
              </>
            )}
            {tab === 'light' && (
              <>
                <Slider
                  label="Time of day"
                  min={0}
                  max={23.75}
                  step={0.25}
                  value={photo.hour ?? worldTime(getClient()?.now() ?? 0).hour}
                  format={formatHour}
                  onChange={(hour) => change({ hour })}
                />
                <Select
                  label="Weather"
                  value={photo.weather ?? 'now'}
                  options={SKIES}
                  onChange={(weather) =>
                    change({ weather: weather === 'now' ? undefined : weather })
                  }
                />
                <Button
                  kind="quiet"
                  disabled={photo.hour === undefined && photo.weather === undefined}
                  onClick={() => change({ hour: undefined, weather: undefined })}
                >
                  Back to now
                </Button>
                <p className="field-hint">Only your camera sees this. The campus keeps its time.</p>
              </>
            )}
            {tab === 'pose' && (
              <div className="row" role="group" aria-label="Pose">
                {POSES.map(({ emote, label }) => (
                  <Button key={emote} kind="quiet" onClick={() => getClient()?.emote(emote)}>
                    {label}
                  </Button>
                ))}
              </div>
            )}
          </Tabs>
          <p className="field-hint">
            Fly with <Key>{cap('forward')}</Key> <Key>{cap('left')}</Key> <Key>{cap('back')}</Key>{' '}
            <Key>{cap('right')}</Key>, up with <Key>{cap('jump')}</Key>, down with{' '}
            <Key>{cap('run')}</Key>. Drag to look. <Key>U</Key> hides this box.
          </p>
          <div className="row">
            <Button kind="primary" disabled={busy} onClick={() => void take()}>
              Take picture
            </Button>
            <Button disabled={busy || count > 0} onClick={callEveryone}>
              Group picture
            </Button>
            <Button onClick={() => set({ photo: null })}>Done</Button>
          </div>
        </section>
      ) : (
        <button
          type="button"
          className="icon-button photo-show"
          aria-label="Show the photo tools"
          onClick={() => setTools(true)}
        >
          <Icon name="sliders" />
        </button>
      )}
    </div>
  );
}
