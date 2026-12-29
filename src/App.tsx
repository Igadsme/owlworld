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
  return (
    <svg
      className="backdrop"
      viewBox="0 0 1200 800"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <rect width="1200" height="800" fill="#f3c98f" />
      <rect width="1200" height="420" fill="#efb27a" />
      <rect width="1200" height="250" fill="#e2a184" />
      <circle cx="830" cy="380" r="74" fill="#fff0c9" />
      <path d="M0 470c160-70 300-60 470-20s330-60 730-10v360H0Z" fill="#8d9f73" />
      <g fill="#6d7f63">
        {[60, 130, 250, 1010, 1090, 1160].map((x, i) => (
          <path key={x} d={`M${x} ${360 + (i % 3) * 16}l44 130h-88z`} />
        ))}
      </g>
      <g>
        <path d="M560 210h70l-35-66z" fill="#3f4a63" />
        <rect x="566" y="210" width="58" height="260" fill="#b4694c" />
        <circle cx="595" cy="250" r="21" fill="#fbf6ea" />
        <path d="M595 236v15l9 6" stroke="#232a45" strokeWidth="3" fill="none" />
        <rect x="660" y="340" width="270" height="140" fill="#c07a58" />
        <path d="M648 340h294l-40-46H688z" fill="#4a5470" />
        <rect x="330" y="372" width="210" height="106" fill="#e8d9b8" />
        <rect x="320" y="360" width="230" height="14" fill="#3f4a63" />
        {[682, 726, 770, 814, 858, 896].map((x) => (
          <rect key={x} x={x} y="368" width="22" height="42" fill="#ffe3a1" />
        ))}
        {[350, 398, 446, 494].map((x) => (
          <rect key={x} x={x} y="396" width="30" height="40" fill="#8fb4b8" />
        ))}
      </g>
      <path d="M0 520c210-52 420-30 620-16s380-34 580-6v302H0Z" fill="#6f8f55" />
      <path d="M640 800c-10-120-60-190-46-296h28c10 96 90 180 170 296z" fill="#efe2c4" />
      <g fill="#4f7043">
        <circle cx="1010" cy="520" r="62" />
        <circle cx="1070" cy="550" r="52" />
        <circle cx="950" cy="556" r="44" />
      </g>
      <path d="M1000 560h20v90h-20z" fill="#74513a" />
      <path d="M0 660c260-44 520-10 1200-34v174H0Z" fill="#5a7b48" opacity=".7" />
    </svg>
  );
}

export function App() {
  const supported = useMemo(isWebGLSupported, []);
  const phase = useGameStore((state) => state.phase);
  const menu = useGameStore((state) => state.menu);
  const sessionId = useGameStore((state) => state.sessionId);
  const software = useGameStore((state) => state.softwareRenderer);
  const { graphicsQuality, shadows, textures } = useGameStore((state) => state.settings);
  useEffect(() => {
    if (!supported) return;
    const stop = watchSettings();
    void boot();
    return stop;
  }, [supported]);

  if (!supported) return <Unsupported />;
  const inGame = phase === 'LOADING' || phase === 'PLAYING' || phase === 'PAUSED';
  // The creator has its own 3D view, so the campus behind it is put away rather than drawn unseen.
  const liveMenu = phase === 'MAIN_MENU' && !software && menu !== 'creator' && menu !== 'admin';
  return (
    <div className="app" data-testid="game-phase" data-phase={phase}>
      {phase !== 'ERROR' && !inGame && <Backdrop />}
      {(inGame || liveMenu) && (
        <World key={`${sessionId}:${graphicsQuality}:${shadows}:${textures}`} />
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
