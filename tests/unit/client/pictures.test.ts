import * as THREE from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { loadPicture } from '../../../src/game/render/pictures';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('asks again when the browser drops a picture', async () => {
  const texture = new THREE.Texture();
  const load = vi
    .spyOn(THREE.TextureLoader.prototype, 'loadAsync')
    .mockRejectedValueOnce(new Event('error'))
    .mockResolvedValueOnce(texture);
  const result = loadPicture('/assets/people.webp');
  await vi.runAllTimersAsync();
  expect(await result).toBe(texture);
  expect(load).toHaveBeenCalledTimes(2);
});

test('gives up after three tries and says which picture is missing', async () => {
  const load = vi
    .spyOn(THREE.TextureLoader.prototype, 'loadAsync')
    .mockRejectedValue(new Event('error'));
  const result = expect(loadPicture('/assets/people.webp')).rejects.toThrow('/assets/people.webp');
  await vi.runAllTimersAsync();
  await result;
  expect(load).toHaveBeenCalledTimes(3);
});
