import { beforeEach, describe, expect, it } from 'vitest';
import { startingQuality } from '../../src/game/rendering';
import { DEFAULT_SETTINGS, QUALITY_PRESETS } from '../../shared/core/settings';
import { freshSession, hasStoredSettings, readSettings, useGameStore } from '../../src/state/store';

const store = () => useGameStore.getState();

describe('game lifecycle and settings', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.setState({ ...freshSession(), phase: 'BOOTING', error: null, toasts: [] });
    store().resetSettings();
    localStorage.clear();
  });
  it('transitions through the playable lifecycle', () => {
    for (const phase of ['MAIN_MENU', 'LOADING', 'PLAYING', 'PAUSED'] as const) {
      store().setPhase(phase);
      expect(store().phase).toBe(phase);
    }
  });
  it('keeps an error until the player moves on', () => {
    store().fail('Lost the campus', 'The connection dropped.');
    expect(store()).toMatchObject({ phase: 'ERROR', error: { title: 'Lost the campus' } });
    store().setPhase('MAIN_MENU');
    expect(store().error).toBeNull();
  });
  it('persists and validates settings', () => {
    expect(hasStoredSettings()).toBe(false);
    store().updateSettings({ cameraDistance: 8, mouseSensitivity: 1.2 });
    const saved = JSON.parse(localStorage.getItem('owlworld.settings.v1')!);
    expect(saved.cameraDistance).toBe(8);
    expect(saved.mouseSensitivity).toBe(1.2);
    expect(hasStoredSettings()).toBe(true);
  });
  it('recovers malformed settings', () => {
    localStorage.setItem('owlworld.settings.v1', '{bad');
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);
    localStorage.setItem('owlworld.settings.v1', '{"cameraDistance":"far","volumeMaster":0.2}');
    expect(readSettings().cameraDistance).toBe(DEFAULT_SETTINGS.cameraDistance);
    expect(readSettings().volumeMaster).toBe(0.2);
  });
  it('starts with graphics that suit the computer', () => {
    // Nothing to measure with, as here in the tests: trust the machine.
    expect(startingQuality(null)).toBe('high');
    expect(startingQuality(3)).toBe('high');
    expect(startingQuality(20)).toBe('medium');
    expect(startingQuality(300)).toBe('low');
  });
  it('applies a quality preset as a whole and resets settings', () => {
    store().applyPreset('low');
    expect(store().settings).toMatchObject({ graphicsQuality: 'low', ...QUALITY_PRESETS.low });
    store().resetSettings();
    expect(store().settings).toEqual(DEFAULT_SETTINGS);
  });
  it('opens panels about someone', () => {
    store().openPanel('profile', { id: 'a', name: 'Ada' });
    expect(store()).toMatchObject({ panel: 'profile', subject: { id: 'a', name: 'Ada' } });
    store().openPanel(null);
    expect(store().panel).toBeNull();
  });
  it('increments the restart session without touching the phase', () => {
    store().setPhase('PLAYING');
    const before = store().sessionId;
    store().restartSession();
    expect(store().sessionId).toBe(before + 1);
    expect(store().phase).toBe('PLAYING');
  });
  it('keeps the four newest toasts and dismisses one', () => {
    for (let i = 0; i < 6; i += 1) store().toast('info', `toast ${i}`);
    expect(store().toasts.map((toast) => toast.title)).toEqual([
      'toast 2',
      'toast 3',
      'toast 4',
      'toast 5',
    ]);
    store().dismissToast(store().toasts[0].id);
    expect(store().toasts).toHaveLength(3);
  });
});
