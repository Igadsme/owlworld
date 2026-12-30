import '@testing-library/jest-dom/vitest';

// jsdom has no canvas paths and never lays anything out.
if (typeof window !== 'undefined' && typeof Path2D === 'undefined') {
  const ignore = (): void => undefined;
  class FakePath {}
  for (const name of ['moveTo', 'lineTo', 'closePath', 'arc', 'rect', 'addPath'])
    Object.defineProperty(FakePath.prototype, name, { value: ignore });
  class FakeObserver {
    observe = ignore;
    disconnect = ignore;
  }
  Object.assign(globalThis, { Path2D: FakePath, ResizeObserver: FakeObserver });
}
