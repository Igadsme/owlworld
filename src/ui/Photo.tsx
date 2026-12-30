import { useEffect, useState } from 'react';
import { keyName, mainKey } from '../../shared/core/bindings';
import type { Emote } from '../../shared/protocol/binary';
import { getClient } from '../game/client/GameClient';
import { getViewport } from '../game/scene/Viewport';
import { useGameStore } from '../state/store';
import { Icon } from './icons';
import { Button, Key, Slider, Toggle } from './kit';

const POSES: { emote: Emote; label: string }[] = [
  { emote: 'wave', label: 'Wave' },
  { emote: 'cheer', label: 'Cheer' },
  { emote: 'dance', label: 'Dance' },
  { emote: 'point', label: 'Point' },
];

/** Replaces the HUD: a free camera, a few poses, and a button that saves the picture. */
export function PhotoMode() {
  const photo = useGameStore((state) => state.photo);
  const keys = useGameStore((state) => state.settings.keys);
  const set = useGameStore((state) => state.set);
  const toast = useGameStore((state) => state.toast);
  const [tools, setTools] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'KeyU' || event.repeat || event.ctrlKey || event.metaKey) return;
      setTools((shown) => !shown);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
    const url = URL.createObjectURL(picture);
    const link = document.createElement('a');
    link.href = url;
    link.download = `owlworld-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('info', 'Picture saved', 'It is in your downloads.');
  };
  const cap = (action: Parameters<typeof mainKey>[1]): string => keyName(mainKey(keys, action));

  return (
    <div className={`photo ${photo.drift ? 'is-film' : ''}`} data-testid="photo-mode">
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
          <Toggle
            label="Moving camera"
            hint="Circles you slowly, with film bars."
            checked={photo.drift}
            onChange={(drift) => set({ photo: { ...photo, drift } })}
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
