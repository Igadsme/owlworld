import type * as THREE from 'three';
import { learnActs } from './acts';
import { Wardrobe } from './avatars';
import { wearMaterial } from './wear';

/** What it takes to draw anyone: heads and outfits, and the material of hats and bags. */
export interface PeopleKit {
  wardrobe: Wardrobe;
  wear: THREE.Material;
  /** Drawn onto the page itself. */
  direct: boolean;
  dispose: () => void;
}

/** Everything needed to draw people in one renderer. */
export async function openPeople(options: {
  rich: boolean;
  /** Drawn onto the page itself, not into the game's own picture. */
  direct?: boolean;
  /** Asked which compressed pictures it can take. Without one, small plain pictures are used. */
  renderer?: THREE.WebGLRenderer | null;
}): Promise<PeopleKit> {
  const { rich, direct = false, renderer = null } = options;
  const wardrobe = new Wardrobe(rich, renderer);
  await Promise.all([
    wardrobe.open(),
    // People can stand and walk without it, so a lost file must not keep anybody out.
    learnActs().catch((error: unknown) => console.error(error)),
  ]);
  const wear = wearMaterial(rich, direct);
  return {
    wardrobe,
    wear,
    direct,
    dispose: () => {
      wardrobe.dispose();
      wear.dispose();
    },
  };
}
