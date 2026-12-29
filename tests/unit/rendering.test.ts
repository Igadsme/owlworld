import { describe, expect, it, vi } from 'vitest';
import { isWebGLSupported } from '../../src/game/rendering';

describe('WebGL capability detection', () => {
  it('returns false when the browser exposes no rendering context', () => {
    const canvas = { getContext: vi.fn().mockReturnValue(null) } as unknown as HTMLCanvasElement;
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    expect(isWebGLSupported()).toBe(false);
    vi.restoreAllMocks();
  });

  it('accepts WebGL2 and recovers from context creation errors', () => {
    const canvas = { getContext: vi.fn().mockReturnValue({}) } as unknown as HTMLCanvasElement;
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    expect(isWebGLSupported()).toBe(true);
    createElement.mockImplementation(() => {
      throw new Error('context unavailable');
    });
    expect(isWebGLSupported()).toBe(false);
    vi.restoreAllMocks();
  });
});
