import { useGameStore } from '../../stores/gameStore';

export function Menu({ onPlay }: { onPlay: () => void }) {
  const openSettings = useGameStore((state) => state.openSettings);
  const openControls = useGameStore((state) => state.openControls);
  return (
    <main className="menu-screen">
      <div className="menu-glow" />
      <div className="menu-content">
        <div className="eyebrow">A CAMPUS TO CALL YOUR OWN</div>
        <h1>
          Owl<span>World</span>
        </h1>
        <p className="tagline">Explore. Belong. Find your way.</p>
        <div className="menu-actions">
          <button className="primary-button" onClick={onPlay}>
            Enter Campus <span>→</span>
          </button>
          <button className="text-button" onClick={() => openSettings(true)}>
            Settings
          </button>
          <button className="text-button" onClick={() => openControls(true)}>
            Controls
          </button>
        </div>
        <div className="menu-meta">
          <span>DEMO BUILD 0.1</span>
          <span>DESKTOP EXPERIENCE</span>
        </div>
      </div>
      <div className="menu-landmark" aria-hidden="true">
        <div className="moon" />
        <div className="landmark-line line-one" />
        <div className="landmark-line line-two" />
        <div className="owl-mark">◒</div>
      </div>
    </main>
  );
}
