import { z } from 'zod';
import { createRng } from './math';

export const SKIN_TONES = [
  '#fbe3d0',
  '#f3cfb3',
  '#e6b590',
  '#d69c73',
  '#c08457',
  '#a56b43',
  '#895434',
  '#6d4029',
  '#543022',
  '#3d2219',
] as const;
export const HAIR_COLORS = [
  '#1d1715',
  '#3b2519',
  '#5f3b22',
  '#8a5a30',
  '#c08f4e',
  '#e6c583',
  '#a33f22',
  '#8d8a88',
  '#e9e5dc',
  '#3f7f86',
  '#8a4f9e',
  '#d9688d',
] as const;
export const CLOTH_COLORS = [
  '#f4eee1',
  '#2a2d38',
  '#6b7180',
  '#c8553d',
  '#e08a3c',
  '#e7b93f',
  '#6f9a53',
  '#2f6f73',
  '#4f7db0',
  '#34466f',
  '#7a4a83',
  '#d67a9b',
  '#8a5f41',
  '#d5b993',
] as const;
export const EYE_COLORS = [
  '#4a2f1d',
  '#7a5230',
  '#4d7a4a',
  '#4a7ba6',
  '#6c7480',
  '#2a2222',
] as const;

export const HAIR_STYLES = [
  'none',
  'buzz',
  'short',
  'swept',
  'curly',
  'afro',
  'bob',
  'long',
  'ponytail',
  'bun',
  'braids',
  'locs',
] as const;
export const EYE_SHAPES = ['round', 'almond', 'wide', 'sleepy'] as const;
export const BROW_SHAPES = ['soft', 'straight', 'bold', 'arched'] as const;
export const MOUTH_SHAPES = ['smile', 'grin', 'neutral', 'smirk'] as const;
export const NOSE_SHAPES = ['button', 'straight', 'broad'] as const;
export const FACE_DETAILS = ['none', 'freckles', 'blush', 'beard', 'stubble', 'moustache'] as const;
export const BODY_TYPES = ['slim', 'average', 'athletic', 'curvy', 'broad'] as const;
export const TOP_STYLES = [
  'tee',
  'long-sleeve',
  'hoodie',
  'button-up',
  'sweater',
  'jacket',
  'tank',
  'varsity',
] as const;
export const BOTTOM_STYLES = [
  'jeans',
  'joggers',
  'shorts',
  'skirt',
  'chinos',
  'long-skirt',
] as const;
export const SHOE_STYLES = ['sneakers', 'high-tops', 'boots', 'sandals'] as const;
export const HEADWEAR = [
  'none',
  'cap',
  'beanie',
  'headband',
  'hijab',
  'headphones',
  'bucket-hat',
  'owl-ears',
  'grad-cap',
] as const;
export const EYEWEAR = ['none', 'glasses', 'round-glasses', 'sunglasses'] as const;
export const BACKWEAR = ['none', 'backpack', 'satchel', 'scarf', 'owl-wings'] as const;

/** Wearables that must be bought or earned before they can be worn. */
export const LOCKED_WEARABLES: Record<string, string> = {
  'bucket-hat': 'bucket-hat',
  'owl-ears': 'owl-ears',
  'grad-cap': 'grad-cap',
  sunglasses: 'sunglasses',
  scarf: 'scarf',
  'owl-wings': 'owl-wings',
};

const index = (list: readonly unknown[]) =>
  z
    .number()
    .int()
    .min(0)
    .max(list.length - 1);

export const appearanceSchema = z.strictObject({
  body: z.enum(BODY_TYPES),
  height: z.number().min(0.92).max(1.08),
  skin: index(SKIN_TONES),
  eyes: z.enum(EYE_SHAPES),
  eyeColor: index(EYE_COLORS),
  brows: z.enum(BROW_SHAPES),
  mouth: z.enum(MOUTH_SHAPES),
  nose: z.enum(NOSE_SHAPES),
  detail: z.enum(FACE_DETAILS),
  hair: z.enum(HAIR_STYLES),
  hairColor: index(HAIR_COLORS),
  top: z.enum(TOP_STYLES),
  topColor: index(CLOTH_COLORS),
  accentColor: index(CLOTH_COLORS),
  bottom: z.enum(BOTTOM_STYLES),
  bottomColor: index(CLOTH_COLORS),
  shoes: z.enum(SHOE_STYLES),
  shoeColor: index(CLOTH_COLORS),
  head: z.enum(HEADWEAR),
  eyewear: z.enum(EYEWEAR),
  back: z.enum(BACKWEAR),
});

export type Appearance = z.infer<typeof appearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = {
  body: 'average',
  height: 1,
  skin: 4,
  eyes: 'round',
  eyeColor: 0,
  brows: 'soft',
  mouth: 'smile',
  nose: 'button',
  detail: 'none',
  hair: 'curly',
  hairColor: 1,
  top: 'hoodie',
  topColor: 7,
  accentColor: 5,
  bottom: 'jeans',
  bottomColor: 9,
  shoes: 'sneakers',
  shoeColor: 0,
  head: 'none',
  eyewear: 'none',
  back: 'backpack',
};

export function randomAppearance(seed: number): Appearance {
  const rng = createRng(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
  const color = (): number => Math.floor(rng() * CLOTH_COLORS.length);
  const free = <T extends string>(list: readonly T[]): T =>
    pick(list.filter((item) => !(item in LOCKED_WEARABLES)));
  return {
    body: pick(BODY_TYPES),
    height: 0.94 + Math.round(rng() * 12) / 100,
    skin: Math.floor(rng() * SKIN_TONES.length),
    eyes: pick(EYE_SHAPES),
    eyeColor: Math.floor(rng() * EYE_COLORS.length),
    brows: pick(BROW_SHAPES),
    mouth: pick(MOUTH_SHAPES),
    nose: pick(NOSE_SHAPES),
    detail: rng() < 0.55 ? 'none' : pick(FACE_DETAILS),
    hair: pick(HAIR_STYLES.slice(1)),
    hairColor: rng() < 0.8 ? Math.floor(rng() * 7) : 7 + Math.floor(rng() * 5),
    top: pick(TOP_STYLES),
    topColor: color(),
    accentColor: color(),
    bottom: pick(BOTTOM_STYLES),
    bottomColor: color(),
    shoes: pick(SHOE_STYLES),
    shoeColor: color(),
    head: rng() < 0.65 ? 'none' : free(HEADWEAR),
    eyewear: rng() < 0.7 ? 'none' : free(EYEWEAR),
    back: rng() < 0.5 ? 'backpack' : free(BACKWEAR),
  };
}

/** Items a player would need to own to wear this look. */
export function requiredItems(appearance: Appearance): string[] {
  return [appearance.head, appearance.eyewear, appearance.back]
    .map((wearable) => LOCKED_WEARABLES[wearable])
    .filter((item): item is string => item !== undefined);
}
