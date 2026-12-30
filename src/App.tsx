import { useEffect, useMemo } from 'react';
import { boot, watchSettings } from './game/session';
import { isWebGLSupported } from './game/rendering';
import { useGameStore } from './state/store';
import { ErrorScreen, Game, Panels, World } from './ui/Game';
import { Icon, OwlMark, type IconName } from './ui/icons';
import { Menu } from './ui/Menu';

const TOAST_ICONS: Record<string, IconName> = {
  quest: 'journal',
  item: 'backpack',
  achievement: 'star',
  event: 'flag',
  info: 'check',
  warning: 'bell',
  social: 'people',
};

function Toasts() {
  const toasts = useGameStore((state) => state.toasts);
  const dismiss = useGameStore((state) => state.dismissToast);
  const latest = toasts[toasts.length - 1]?.id;
  useEffect(() => {
    if (toasts.length === 0) return;
    const [first] = toasts;
    const timer = window.setTimeout(() => dismiss(first.id), toasts.length > 2 ? 2400 : 4600);
    return () => window.clearTimeout(timer);
  }, [toasts, latest, dismiss]);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`}>
          <Icon name={TOAST_ICONS[toast.kind] ?? 'check'} />
          <div>
            <strong>{toast.title}</strong>
            {toast.body && <span>{toast.body}</span>}
          </div>
          <button
            type="button"
            className="icon-button small"
            aria-label="Dismiss"
            onClick={() => dismiss(toast.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

function Unsupported() {
  return (
    <main className="menu">
      <div className="menu-panel">
        <section className="menu-card" role="alert" data-testid="unsupported">
          <OwlMark size={54} />
          <h1 className="error-title">This browser cannot show the campus</h1>
          <p className="lead">
            OwlWorld draws in 3D with WebGL 2, and it is missing or turned off here. A current
            version of Chrome, Edge, Firefox, or Safari on a computer will work. If you already use
            one, turn on hardware acceleration in its settings and reload.
          </p>
        </section>
      </div>
    </main>
  );
}

/** Still picture behind the menu when a live one would be too much work. */
function Backdrop() {
  return <img className="backdrop" src="/assets/menu.webp" alt="" aria-hidden="true" />;
}

export function App() {
  const supported = useMemo(isWebGLSupported, []);
  const phase = useGameStore((state) => state.phase);
  const menu = useGameStore((state) => state.menu);
  const sessionId = useGameStore((state) => state.sessionId);
  const software = useGameStore((state) => state.softwareRenderer);
  const still = useGameStore((state) => state.stillMenu);
  const { graphicsQuality, shadows, textures, effects } = useGameStore((state) => state.settings);
  useEffect(() => {
    if (!supported) return;
    const stop = watchSettings();
    void boot();
    return stop;
  }, [supported]);

  if (!supported) return <Unsupported />;
  const inGame = phase === 'LOADING' || phase === 'PLAYING' || phase === 'PAUSED';
  // The creator has its own 3D view, so the campus behind it is put away rather than drawn unseen.
  const liveMenu =
    phase === 'MAIN_MENU' && !software && !still && menu !== 'creator' && menu !== 'admin';
  return (
    <div className="app" data-testid="game-phase" data-phase={phase}>
      {phase !== 'ERROR' && !inGame && <Backdrop />}
      {(inGame || liveMenu) && (
        <World key={`${sessionId}:${graphicsQuality}:${shadows}:${textures}:${effects}`} />
      )}
      {phase === 'BOOTING' && (
        <div className="loading" role="status">
          <OwlMark size={72} />
          <p>Opening OwlWorld</p>
        </div>
      )}
      {phase === 'MAIN_MENU' && <Menu />}
      {inGame && <Game />}
      {(phase === 'MAIN_MENU' || phase === 'PLAYING' || phase === 'PAUSED') && <Panels />}
      {phase === 'ERROR' && <ErrorScreen />}
      <Toasts />
    </div>
  );
}
