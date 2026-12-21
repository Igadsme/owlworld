import { Modal } from './Modal';

export function ControlsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Controls" onClose={onClose}>
      <div className="controls-list">
        <div>
          <kbd>W A S D</kbd>
          <span>Move around campus</span>
        </div>
        <div>
          <kbd>SHIFT</kbd>
          <span>Sprint</span>
        </div>
        <div>
          <kbd>SPACE</kbd>
          <span>Jump</span>
        </div>
        <div>
          <kbd>Mouse</kbd>
          <span>Orbit camera</span>
        </div>
        <div>
          <kbd>ESC</kbd>
          <span>Pause or release camera</span>
        </div>
        <div>
          <kbd>R</kbd>
          <span>Reset position</span>
        </div>
      </div>
    </Modal>
  );
}
