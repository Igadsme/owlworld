import * as THREE from 'three';

/** Waits before the second and third try, in milliseconds. */
const WAITS = [250, 1000];

/**
 * Loads a picture as a texture, trying again when the browser drops it. One lost request must not
 * leave a campus without furniture or a character editor without a character.
 */
export async function loadPicture(url: string): Promise<THREE.Texture> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await new THREE.TextureLoader().loadAsync(url);
    } catch {
      if (attempt >= WAITS.length) throw new Error(`The picture ${url} did not load.`);
      await new Promise((resolve) => setTimeout(resolve, WAITS[attempt]));
    }
  }
}
