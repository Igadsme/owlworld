import { useEffect, useRef, useState } from 'react';
import { keyName, mainKey } from '../../shared/core/bindings';
import type { Emote } from '../../shared/protocol/binary';
import { PHOTO_WAIT_MS } from '../../shared/protocol/messages';
import { getZone } from '../../shared/world/zones';
import { getClient } from '../game/client/GameClient';
import { getViewport } from '../game/scene/Viewport';
import { downloadPicture, keepPicture } from '../state/gallery';
import { useGameStore, type PhotoLook } from '../state/store';
import { Icon } from './icons';
import { Button, Key, Select, Slider, Toggle } from './kit';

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

  const take = async (): Promise<void> => {
    const view = getViewport();
    if (!view || busy) return;
    setBusy(true);
    const picture = await view.photograph();
    setBusy(false);
    if (!picture) {
      toast('warning', 'The picture was not saved', 'The browser could not read the screen.');
      return;
    }
    downloadPicture({ image: picture, at: Date.now() });
    const where = place ?? getZone(getClient()?.zone ?? 'kennesaw').name;
    await keepPicture(picture, where).catch(() => undefined);
    toast('info', 'Picture saved', 'It is in your downloads, and in the gallery on your phone.');
  };
  latest.current = take;
  const callEveryone = (): void => {
    getClient()?.send({ t: 'photo-call' });
    setCount(PHOTO_WAIT_MS / 1000);
  };
  const cap = (action: Parameters<typeof mainKey>[1]): string => keyName(mainKey(keys, action));

  return (
    <div className={`photo ${photo.drift ? 'is-film' : ''}`} data-testid="photo-mode">
      {count > 0 && (
        <p className="photo-count" role="status">
          {count}
        </p>
      )}
      {tools ? (
        <section className="photo-tools" aria-label="Photo mode">
          <Slider
            label="Zoom"
            min={15}
            max={90}
            step={1}
            value={photo.fov}
            format={(value) => `${value}°`}
            onChange={(fov) => set({ photo: { ...photo, fov } })}
          />
          {effects === 'off' ? (
            <p className="field-hint">
              Blur, brightness, and film need light effects. Turn them on under Settings, Graphics.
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
                onChange={(aperture) => set({ photo: { ...photo, aperture } })}
              />
              <Slider
                label="Brightness"
                min={-2}
                max={2}
                step={0.25}
                value={photo.exposure ?? 0}
                format={stops}
                onChange={(exposure) => set({ photo: { ...photo, exposure } })}
              />
              <Select
                label="Film"
                value={photo.look ?? 'natural'}
                options={FILMS}
                onChange={(look) => set({ photo: { ...photo, look } })}
              />
            </>
          )}
          <Toggle
            label="Turn the camera on yourself"
            hint="Held at arm's length. Drag to move your arm."
            checked={photo.selfie ?? false}
            onChange={(selfie) => set({ photo: { ...photo, selfie, drift: false } })}
          />
          <Toggle
            label="Moving camera"
            hint="Circles you slowly, with film bars."
            checked={photo.drift}
            onChange={(drift) => set({ photo: { ...photo, drift, selfie: false } })}
          />
          <div className="row" role="group" aria-label="Pose">
            {POSES.map(({ emote, label }) => (
              <Button key={emote} kind="quiet" onClick={() => getClient()?.emote(emote)}>
                {label}
              </Button>
            ))}
          </div>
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
