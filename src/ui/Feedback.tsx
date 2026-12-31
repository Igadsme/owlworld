import { useState } from 'react';
import type { FEEDBACK_KINDS, FeedbackContext } from '../../shared/protocol/api';
import { VERSION } from '../../shared/version';
import { getClient } from '../game/client/GameClient';
import { getViewport, rendererName } from '../game/scene/Viewport';
import { post } from '../net/api';
import { useGameStore } from '../state/store';
import { Button, Dialog, FormError, useSubmit } from './kit';

const KINDS: Record<(typeof FEEDBACK_KINDS)[number], string> = {
  bug: 'Something is broken',
  idea: 'An idea',
  other: 'Something else',
};

/** Where the player is and what their computer draws with: what a fault report usually lacks. */
export function gatherContext(): FeedbackContext {
  const client = getClient();
  const { settings, zone } = useGameStore.getState();
  const [x, y, z] = client?.position ?? [0, 0, 0];
  return {
    zone: client ? zone : 'menu',
    position: [Math.round(x), Math.round(y), Math.round(z)],
    quality: settings.graphicsQuality,
    fps: Math.min(1000, Math.round(getViewport()?.stats.fps ?? 0)),
    screen: `${window.innerWidth} x ${window.innerHeight}`,
    graphics: rendererName().slice(0, 160),
    browser: navigator.userAgent.slice(0, 300),
  };
}

export function Feedback({ onClose }: { onClose: () => void }) {
  const toast = useGameStore((state) => state.toast);
  const [context] = useState(gatherContext);
  const [attach, setAttach] = useState(true);
  const submit = useSubmit();
  return (
    <Dialog title="Send feedback" onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void submit
            .run(() =>
              post('/api/feedback', {
                kind: data.get('kind'),
                text: data.get('text'),
                version: VERSION,
                context: attach ? context : null,
              }),
            )
            .then((ok) => {
              if (!ok) return;
              toast('info', 'Feedback sent', 'Thank you. The people running this server read it.');
              onClose();
            });
        }}
      >
        <fieldset className="choice">
          <legend>What is it about?</legend>
          {Object.entries(KINDS).map(([kind, label], i) => (
            <label key={kind} className="radio">
              <input
                type="radio"
                name="kind"
                value={kind}
                defaultChecked={i === 0}
                data-autofocus={i === 0 || undefined}
              />{' '}
              {label}
            </label>
          ))}
        </fieldset>
        <div className={`field ${submit.fields.text ? 'has-error' : ''}`}>
          <label htmlFor="feedback-text">What happened, and what did you expect?</label>
          <textarea id="feedback-text" name="text" rows={5} maxLength={2000} />
          {submit.fields.text && (
            <p className="field-error" role="alert">
              {submit.fields.text}
            </p>
          )}
        </div>
        <label className="radio">
          <input
            type="checkbox"
            checked={attach}
            onChange={(event) => setAttach(event.target.checked)}
          />{' '}
          Attach these details
        </label>
        <p className="field-hint">
          {context.zone === 'menu'
            ? 'In the menu'
            : `At ${context.zone}, ${context.position.join(', ')}`}
          . {context.quality} graphics, {context.fps} frames a second, window {context.screen}.{' '}
          {context.graphics}. {context.browser}
        </p>
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" busy={submit.busy}>
          Send
        </Button>
      </form>
    </Dialog>
  );
}
