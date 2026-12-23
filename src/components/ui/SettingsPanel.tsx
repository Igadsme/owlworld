import { useGameStore } from '../../stores/gameStore';
import { Modal } from './Modal';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const settings = useGameStore((state) => state.settings);
  const update = useGameStore((state) => state.updateSettings);
  const reset = useGameStore((state) => state.resetSettings);
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="settings-form">
        <label>
          Graphics quality
          <select
            value={settings.graphicsQuality}
            onChange={(e) =>
              update({ graphicsQuality: e.target.value as typeof settings.graphicsQuality })
            }
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        <label>
          Mouse sensitivity <output>{settings.mouseSensitivity.toFixed(2)}</output>
          <input
            type="range"
            min="0.25"
            max="2"
            step="0.05"
            value={settings.mouseSensitivity}
            onChange={(e) => update({ mouseSensitivity: Number(e.target.value) })}
          />
        </label>
        <label>
          Camera distance <output>{settings.cameraDistance.toFixed(1)}m</output>
          <input
            type="range"
            min="4"
            max="11"
            step="0.5"
            value={settings.cameraDistance}
            onChange={(e) => update({ cameraDistance: Number(e.target.value) })}
          />
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={settings.shadows}
            onChange={(e) => update({ shadows: e.target.checked })}
          />{' '}
          Dynamic shadows
        </label>
        <button className="secondary-button" onClick={reset}>
          Reset to defaults
        </button>
      </div>
    </Modal>
  );
}
