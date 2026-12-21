import { useEffect } from 'react';
import { GameScene } from './game/GameScene';
import { useGameStore } from './stores/gameStore';
import { Menu } from './components/ui/Menu';
import { SettingsPanel } from './components/ui/SettingsPanel';
import { ControlsPanel } from './components/ui/ControlsPanel';

export function App() {
  const phase = useGameStore((state) => state.phase);
  const setPhase = useGameStore((state) => state.setPhase);
  const showSettings = useGameStore((state) => state.showSettings);
  const showControls = useGameStore((state) => state.showControls);
  const openSettings = useGameStore((state) => state.openSettings);
  const openControls = useGameStore((state) => state.openControls);
  const setError = useGameStore((state) => state.setError);

  useEffect(() => {
    const timer = window.setTimeout(() => setPhase('MAIN_MENU'), 450);
    return () => window.clearTimeout(timer);
  }, [setPhase]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Escape' && phase === 'PLAYING') setPhase('PAUSED');
      else if (event.code === 'Escape' && phase === 'PAUSED') setPhase('PLAYING');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, setPhase]);

  if (phase === 'BOOTING' || phase === 'LOADING')
    return (
      <div className="loading-screen">
        <div className="brand-small">
          OWL<span>WORLD</span>
        </div>
        <div className="loading-bar">
          <span />
        </div>
        <p>Preparing your campus...</p>
      </div>
    );
  if (phase === 'ERROR')
    return (
      <div className="loading-screen">
        <div className="error-card">
          <div className="eyebrow">INITIALIZATION ERROR</div>
          <h1>Campus unavailable</h1>
          <p>{useGameStore.getState().error}</p>
          <button
            className="primary-button"
            onClick={() => {
              setError(null);
              setPhase('MAIN_MENU');
            }}
          >
            Return to menu
          </button>
        </div>
      </div>
    );
  return (
    <div className="app-shell">
      {phase === 'MAIN_MENU' ? <Menu onPlay={() => setPhase('PLAYING')} /> : <GameScene />}
      {phase === 'PAUSED' && (
        <div className="pause-overlay">
          <div className="pause-card">
            <div className="eyebrow">CAMPUS PAUSED</div>
            <h2>Take a breath.</h2>
            <button className="primary-button" onClick={() => setPhase('PLAYING')}>
              Resume
            </button>
            <button className="text-button" onClick={() => openSettings(true)}>
              Settings
            </button>
            <button
              className="text-button"
              onClick={() => {
                setPhase('MAIN_MENU');
              }}
            >
              Return to menu
            </button>
          </div>
        </div>
      )}
      {showSettings && <SettingsPanel onClose={() => openSettings(false)} />}
      {showControls && <ControlsPanel onClose={() => openControls(false)} />}
    </div>
  );
}
