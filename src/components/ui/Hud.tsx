import { useGameStore } from '../../stores/gameStore';
import type { MovementState } from '../../types/game';

export function Hud({
  movementState,
  grounded,
  coordinates,
  cameraYaw,
  jumpPressed,
  inputAttached,
  frame,
  velocityY,
}: {
  movementState: MovementState;
  grounded: boolean;
  coordinates: [number, number, number];
  cameraYaw: number;
  jumpPressed: boolean;
  inputAttached: boolean;
  frame: number;
  velocityY: number;
}) {
  const debug = useGameStore((state) => state.debug);
  const phase = useGameStore((state) => state.phase);
  const graphicsQuality = useGameStore((state) => state.settings.graphicsQuality);
  return (
    <div className="hud" aria-live="polite">
      <div className="crosshair">+</div>
      <div className="hud-tip">
        <kbd>WASD</kbd> move <kbd>SHIFT</kbd> sprint <kbd>SPACE</kbd> jump <kbd>ESC</kbd> pause
      </div>
      <div
        data-testid="player-state"
        data-movement-state={movementState}
        data-grounded={grounded}
        data-player-x={coordinates[0]}
        data-player-y={coordinates[1]}
        data-player-z={coordinates[2]}
        data-camera-yaw={cameraYaw}
        data-jump-pressed={jumpPressed}
        data-input-attached={inputAttached}
        data-frame={frame}
        data-velocity-y={velocityY}
      />
      <div data-testid="render-ready" data-graphics-quality={graphicsQuality} />
      <div data-testid="game-phase" data-phase={phase} />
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
