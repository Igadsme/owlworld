import { z } from 'zod';
import {
  appearanceSchema,
  LOCKED_WEARABLES,
  type Appearance,
  type Keep,
} from '../../shared/core/appearance';
import { likeness, personCard } from '../../shared/core/people';

/** Everything that is put on, as opposed to what a person looks like. */
const clothesSchema = appearanceSchema.pick({
  top: true,
  topColor: true,
  accentColor: true,
  bottom: true,
  bottomColor: true,
  shoes: true,
  shoeColor: true,
  head: true,
  eyewear: true,
  back: true,
  wrist: true,
  outfit: true,
  keep: true,
});
export type Clothes = z.infer<typeof clothesSchema>;

/** A set of clothes the player gave a name. It stays in this browser. */
export interface Outfit {
  name: string;
  clothes: Clothes;
}

const KEY = 'owlworld.outfits.v1';
export const OUTFIT_LIMIT = 12;
export const OUTFIT_NAME = 24;

const outfitSchema = z.object({
  name: z.string().trim().min(1).max(OUTFIT_NAME),
  clothes: clothesSchema,
});

/** Reads each outfit on its own, so one that no longer fits does not lose the others. */
export function readOutfits(): Outfit[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored
      .flatMap((each) => {
        const outfit = outfitSchema.safeParse(each);
        return outfit.success ? [outfit.data] : [];
      })
      .slice(0, OUTFIT_LIMIT);
  } catch {
    return [];
  }
}

export function writeOutfits(outfits: readonly Outfit[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(outfits));
  } catch {
    // Outfits then last until the page closes.
  }
}

const WORN: readonly Keep[] = ['top', 'bottom', 'shoes'];

export const clothesOf = (look: Appearance): Clothes => clothesSchema.strip().parse(look);

/** Keeps an outfit under a name. The same name replaces what was there. */
export function keepOutfit(
  outfits: readonly Outfit[],
  name: string,
  look: Appearance,
): readonly Outfit[] {
  const named = outfitSchema.safeParse({ name, clothes: clothesOf(look) });
  if (!named.success) return outfits;
  const at = outfits.findIndex((each) => each.name === named.data.name);
  if (at >= 0) return outfits.map((each, i) => (i === at ? named.data : each));
  return outfits.length >= OUTFIT_LIMIT ? outfits : [...outfits, named.data];
}

/** Puts an outfit on, apart from pieces this character does not own. */
export function wearOutfit(
  look: Appearance,
  { clothes }: Outfit,
  inventory: Readonly<Record<string, number>>,
): Appearance {
  const owned = Object.fromEntries(
    Object.entries(clothes).filter(([, piece]) => {
      const item = LOCKED_WEARABLES[String(piece)];
      return !item || Boolean(inventory[item]);
    }),
  );
  const outfit = owned.outfit as Appearance['outfit'];
  const mine = likeness(look);
  // Kept under another build, or before 5.0: only the colours and the extras can be used.
  const fits = outfit && personCard(outfit).cut === personCard(mine.person).cut;
  return {
    ...look,
    ...owned,
    ...mine,
    outfit: fits ? outfit : mine.outfit,
    // Skin and hair are not part of what somebody wears.
    keep: [
      ...look.keep.filter((part) => !WORN.includes(part)),
      ...clothes.keep.filter((part) => WORN.includes(part)),
    ],
  };
}
