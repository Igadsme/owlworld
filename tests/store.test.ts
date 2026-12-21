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
});
