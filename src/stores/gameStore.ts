import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../game/config';
import type { AppPhase, Settings } from '../types/game';

const SETTINGS_KEY = 'owlworld.settings.v1';

export function readSettings(): Settings {
  try {
    const stored = JSON.parse(
      localStorage.getItem(SETTINGS_KEY) ?? 'null',
    ) as Partial<Settings> | null;
    return {
      graphicsQuality:
        stored?.graphicsQuality === 'low' ||
        stored?.graphicsQuality === 'medium' ||
        stored?.graphicsQuality === 'high'
          ? stored.graphicsQuality
          : DEFAULT_SETTINGS.graphicsQuality,
      mouseSensitivity:
        typeof stored?.mouseSensitivity === 'number' && stored.mouseSensitivity > 0
          ? Math.min(2, stored.mouseSensitivity)
          : DEFAULT_SETTINGS.mouseSensitivity,
      cameraDistance:
        typeof stored?.cameraDistance === 'number' && stored.cameraDistance >= 4
          ? Math.min(11, stored.cameraDistance)
          : DEFAULT_SETTINGS.cameraDistance,
      shadows: typeof stored?.shadows === 'boolean' ? stored.shadows : DEFAULT_SETTINGS.shadows,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage is optional */
  }
}

interface GameStore {
  phase: AppPhase;
  error: string | null;
  settings: Settings;
  showSettings: boolean;
  showControls: boolean;
  debug: boolean;
  sessionId: number;
  setPhase: (phase: AppPhase) => void;
  setError: (error: string | null) => void;
  openSettings: (open: boolean) => void;
  openControls: (open: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;
  toggleDebug: () => void;
  restartSession: () => void;
}

export const useGameStore = create<GameStore>((set) => ({
  phase: 'BOOTING',
  error: null,
  settings: readSettings(),
  showSettings: false,
  showControls: false,
  debug: false,
  sessionId: 0,
  setPhase: (phase) =>
    set({ phase, error: phase === 'ERROR' ? 'The game could not initialize.' : null }),
  setError: (error) => set({ error, phase: error ? 'ERROR' : 'MAIN_MENU' }),
  openSettings: (showSettings) => set({ showSettings }),
  openControls: (showControls) => set({ showControls }),
  updateSettings: (patch) =>
    set((state) => {
      const settings = { ...state.settings, ...patch };
      persistSettings(settings);
      return { settings };
    }),
  resetSettings: () => {
    persistSettings(DEFAULT_SETTINGS);
    set({ settings: { ...DEFAULT_SETTINGS } });
  },
  toggleDebug: () => set((state) => ({ debug: !state.debug })),
  restartSession: () => set((state) => ({ sessionId: state.sessionId + 1, phase: 'PLAYING' })),
}));
