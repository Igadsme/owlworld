import { describe, expect, it, beforeEach } from 'vitest';
import { readSettings, useGameStore } from '../src/stores/gameStore';

describe('game lifecycle and settings', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.setState({
      phase: 'BOOTING',
      error: null,
      showSettings: false,
      showControls: false,
    });
  });
  it('transitions through the playable lifecycle', () => {
    useGameStore.getState().setPhase('MAIN_MENU');
    expect(useGameStore.getState().phase).toBe('MAIN_MENU');
    useGameStore.getState().setPhase('PLAYING');
    expect(useGameStore.getState().phase).toBe('PLAYING');
    useGameStore.getState().setPhase('PAUSED');
    expect(useGameStore.getState().phase).toBe('PAUSED');
  });
  it('persists and validates settings', () => {
    useGameStore.getState().updateSettings({ cameraDistance: 8, mouseSensitivity: 1.2 });
    const saved = JSON.parse(localStorage.getItem('owlworld.settings.v1')!);
    expect(saved.cameraDistance).toBe(8);
    expect(saved.mouseSensitivity).toBe(1.2);
  });
  it('recovers malformed settings', () => {
    localStorage.setItem('owlworld.settings.v1', '{bad');
    expect(readSettings().graphicsQuality).toBe('high');
  });
  it('toggles UI state and resets settings', () => {
    useGameStore.getState().openSettings(true);
    useGameStore.getState().openControls(true);
    expect(useGameStore.getState().showSettings).toBe(true);
    expect(useGameStore.getState().showControls).toBe(true);
    useGameStore.getState().updateSettings({ cameraDistance: 10 });
    useGameStore.getState().resetSettings();
    expect(useGameStore.getState().settings.cameraDistance).toBe(7);
    useGameStore.getState().toggleDebug();
    expect(useGameStore.getState().debug).toBe(true);
  });
  it('increments the restart session and keeps gameplay active', () => {
    const before = useGameStore.getState().sessionId;
    useGameStore.getState().restartSession();
    expect(useGameStore.getState().sessionId).toBe(before + 1);
    expect(useGameStore.getState().phase).toBe('PLAYING');
  });
});
