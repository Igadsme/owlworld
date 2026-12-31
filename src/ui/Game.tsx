import { Phone, useReminders } from './Phone';
import { useEffect, useRef } from 'react';
import { keysFor, type Action } from '../../shared/core/bindings';
import { getClient } from '../game/client/GameClient';
import { leaveCampus, returnToGate, retryAfterError } from '../game/session';
import { setViewport, Viewport } from '../game/scene/Viewport';
import { useGameStore, type Panel } from '../state/store';
import { Chat } from './Chat';
import { Feedback } from './Feedback';
import { Hud } from './Hud';
import { Icon, OwlMark, type IconName } from './icons';
import { Button, Dialog } from './kit';
import { CampusMap } from './CampusMap';
import { Backpack, Emotes, EventsBoard, Journal, Shop, Wardrobe } from './Panels';
import { Account, SettingsPanel } from './Settings';
import { VoiceIntro } from './Voice';
import { Profile, Report, Social } from './Social';
import { DialogueBox, Minigame, Notice } from './Talk';

/** Hosts the 3D surface. Changing a structural graphics option rebuilds it from scratch. */
export function World() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const restartSession = useGameStore((state) => state.restartSession);
  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    let view: Viewport;
    const fail = (error: unknown): void => {
      console.error(error);
      useGameStore
        .getState()
        .failScene(
          'The campus could not be drawn',
          'Your browser could not start 3D graphics or load the scenery. Check your connection and that hardware acceleration is on, then try again.',
        );
    };
    try {
      view = new Viewport(canvas.current, labels.current, restartSession);
    } catch (error) {
      fail(error);
      return;
    }
    setViewport(view);
    let live = true;
    view.load().catch((error: unknown) => {
      if (live) fail(error);
    });
    return () => {
      live = false;
      setViewport(null);
      view.dispose();
    };
  }, [restartSession]);
  return (
    <div className="world">
      <canvas ref={canvas} className="campus" tabIndex={0} aria-label="OwlWorld 3D campus" />
      <div ref={labels} className="labels" />
    </div>
  );
}

const PANELS: Record<Panel, (props: { onClose: () => void }) => React.ReactNode> = {
  settings: SettingsPanel,
  controls: SettingsPanel,
  map: CampusMap,
  journal: Journal,
  backpack: Backpack,
  social: Social,
  profile: Profile,
  shop: Shop,
  events: EventsBoard,
  emotes: Emotes,
  wardrobe: Wardrobe,
  report: Report,
  feedback: Feedback,
  account: Account,
  voice: VoiceIntro,
  lift: LiftPanel,
  phone: Phone,
};

/** Floor buttons, shown while the player stands at a lift. */
function LiftPanel({ onClose }: { onClose: () => void }) {
  const lift = useGameStore((state) => state.lift);
  if (!lift) return null;
  return (
    <Dialog title="Lift" size="small" onClose={onClose}>
      <ul className="lift-floors">
        {Array.from({ length: lift.floors }, (_, floor) => (
          <li key={floor}>
            <Button
              disabled={floor === lift.floor}
              data-autofocus={floor === lift.floor ? undefined : true}
              onClick={() => {
                getClient()?.send({ t: 'lift', floor });
                onClose();
              }}
            >
              {`Floor ${floor + 1}${floor === lift.floor ? ', you are here' : ''}`}
            </Button>
          </li>
        )).reverse()}
      </ul>
    </Dialog>
  );
}

export function Panels() {
  const panel = useGameStore((state) => state.panel);
  const openPanel = useGameStore((state) => state.openPanel);
  if (!panel) return null;
  const Active = PANELS[panel];
  return <Active key={panel} onClose={() => openPanel(null)} />;
}

export function Loading() {
  const { loading, connection } = useGameStore();
  const done = loading.fraction >= 0.96;
  return (
    <div className="loading" role="status" data-testid="loading">
      <OwlMark size={72} />
      <p>{done && connection !== 'open' ? 'Waiting for the server' : loading.label}</p>
      <div
        className="progress"
        role="progressbar"
        aria-label="Loading campus"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(loading.fraction * 100)}
      >
        <span style={{ transform: `scaleX(${loading.fraction})` }} />
      </div>
      <Button kind="quiet" onClick={() => void leaveCampus()}>
        Cancel
      </Button>
    </div>
  );
}

const PAUSE_TILES: [Panel, IconName, string][] = [
  ['settings', 'sliders', 'Settings'],
  ['map', 'map', 'Map'],
  ['journal', 'journal', 'Journal'],
  ['events', 'calendar', 'Events'],
  ['controls', 'target', 'Controls'],
];

function Pause() {
  const { setPhase, openPanel, me, online, set, settings } = useGameStore();
  return (
    <Dialog title="Campus paused" size="small" onClose={() => setPhase('PLAYING')}>
      <p className="lead">
        {online
          ? 'Everyone else keeps going while you take a break.'
          : 'Your progress is saved in this browser.'}
      </p>
      <div className="stack">
        <Button kind="primary" data-autofocus onClick={() => setPhase('PLAYING')}>
          Resume
        </Button>
        <div className="pause-tiles">
          {PAUSE_TILES.map(([panel, icon, label]) => (
            <button key={panel} type="button" onClick={() => openPanel(panel)}>
              <Icon name={icon} />
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPhase('PLAYING');
              set({ photo: { drift: false, fov: settings.fieldOfView } });
            }}
          >
            <Icon name="camera" />
            Photo mode
          </button>
        </div>
        {me && online && <Button onClick={() => openPanel('account')}>Account and privacy</Button>}
        {me && online && <Button onClick={() => openPanel('feedback')}>Send feedback</Button>}
        <Button onClick={returnToGate}>Go back to the plaza</Button>
        <Button onClick={() => void leaveCampus()}>Return to menu</Button>
      </div>
    </Dialog>
  );
}

export function ErrorScreen() {
  const error = useGameStore((state) => state.error);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="menu">
      <div className="menu-panel">
        <section className="menu-card" role="alert" data-testid="error-screen">
          <OwlMark size={54} />
          <h1 ref={heading} tabIndex={-1} className="error-title">
            {error?.title ?? 'Something went wrong'}
          </h1>
          <p className="lead">{error?.message ?? 'Please try again.'}</p>
          <div className="stack">
            <Button kind="primary" className="wide" onClick={retryAfterError}>
              Back to the menu
            </Button>
            <Button onClick={() => window.location.reload()}>Reload the page</Button>
          </div>
        </section>
      </div>
    </main>
  );
}

/** Escape always closes the topmost thing, and pauses when nothing is open. */
function useEscape(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.repeat) return;
      const store = useGameStore.getState();
      event.preventDefault();
      if (store.panel) store.openPanel(null);
      else if (store.phase === 'PAUSED') store.setPhase('PLAYING');
      else if (store.phase !== 'PLAYING') return;
      else if (store.photo) store.set({ photo: null });
      else if (store.notice) store.set({ notice: null });
      else if (store.minigameResult) store.set({ minigameResult: null });
      else if (store.minigame)
        document.querySelector<HTMLElement>('.sheet-head .icon-button')?.click();
      else if (store.dialogue) getClient()?.send({ t: 'end-talk' });
      else if (store.chatOpen) store.set({ chatOpen: false });
      else store.setPhase('PAUSED');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The same key that opens a panel closes it. */
const PANEL_ACTIONS: [Action, Panel][] = [
  ['phone', 'phone'],
  ['map', 'map'],
  ['journal', 'journal'],
  ['backpack', 'backpack'],
  ['people', 'social'],
  ['emotes', 'emotes'],
];
function usePanelKeys(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const store = useGameStore.getState();
      const { keys } = store.settings;
      const panel = PANEL_ACTIONS.find(([action]) =>
        keysFor(keys, action).includes(event.code),
      )?.[1];
      const { target } = event;
      const typing =
        target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (
        !panel ||
        event.repeat ||
        typing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        store.panel !== panel
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      store.openPanel(null);
    };
    // Capture phase, so closing wins before the game sees the same press and reopens it.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

export function Game() {
  useEscape();
  usePanelKeys();
  useReminders();
  const { phase, dialogue, notice, minigame, minigameResult, panel, photo } = useGameStore();
  if (phase === 'LOADING') return <Loading />;
  return (
    <>
      <div className="play-layer" inert={phase === 'PAUSED' || undefined}>
        <Hud />
        {!photo && <Chat />}
        {dialogue && !panel && <DialogueBox />}
        {notice && !panel && <Notice />}
        {(minigame || minigameResult) && !panel && <Minigame />}
      </div>
      {phase === 'PAUSED' && !panel && <Pause />}
    </>
  );
}
