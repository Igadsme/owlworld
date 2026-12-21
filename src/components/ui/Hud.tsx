import { useGameStore } from '../../stores/gameStore';
import type { MovementState } from '../../types/game';

export function Hud({
  movementState,
  grounded,
  coordinates,
}: {
  movementState: MovementState;
  grounded: boolean;
  coordinates: [number, number, number];
}) {
  const debug = useGameStore((state) => state.debug);
  return (
    <div className="hud" aria-live="polite">
      <div className="crosshair">+</div>
      <div className="hud-tip">
        <kbd>WASD</kbd> move <kbd>SHIFT</kbd> sprint <kbd>SPACE</kbd> jump <kbd>ESC</kbd> pause
      </div>
      {debug && (
        <div className="debug-panel">
          <strong>DEBUG</strong>
          <span>state: {movementState}</span>
          <span>grounded: {String(grounded)}</span>
          <span>pos: {coordinates.map((value) => value.toFixed(1)).join(', ')}</span>
        </div>
      )}
    </div>
  );
}
