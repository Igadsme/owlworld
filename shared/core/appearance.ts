import { z } from 'zod';
import { createRng } from './math';
import { PEOPLE, PERSON_IDS, personCard } from './people';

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
  '#e9e4d8',
  '#2b2d33',
  '#666c76',
  '#9e4436',
  '#b5672f',
  '#c79a35',
  '#5f7a4a',
  '#2c5f63',
  '#6f93b5',
  '#2a3853',
  '#5e3f66',
  '#b56f84',
  '#6b4a34',
  '#c4ab86',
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
  'crop',
  'waves',
  'fringe',
  'straight',
  'plait',
  'fade',
  // New in 4.0. Saved looks name their style, so the order is only the order in the editor.
  'coils',
  'high-top',
  'beach-waves',
  'long-curls',
  'puffs',
  'box-braids',
  'twists',
  'cornrows',
] as const;
export const FRAMES = ['feminine', 'neutral', 'masculine'] as const;
export const AGES = ['young', 'older'] as const;
/** How many distinct faces there are to start from. */
export const FACES = 16;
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
  // New in 4.0.
  'fitted-tee',
  'raglan',
] as const;
export const BOTTOM_STYLES = [
  'jeans',
  'joggers',
  'shorts',
  'skirt',
  'chinos',
  'long-skirt',
  'cargo-pants',
  'dress',
  'long-dress',
  // New in 4.0.
  'leggings',
  'denim-shorts',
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

export const WRISTWEAR = ['none', 'watch', 'smartwatch', 'bracelet'] as const;

/** Wearables that must be bought or earned before they can be worn. */
export const LOCKED_WEARABLES: Record<string, string> = {
  'bucket-hat': 'bucket-hat',
  'owl-ears': 'owl-ears',
  'grad-cap': 'grad-cap',
  sunglasses: 'sunglasses',
  scarf: 'scarf',
  'owl-wings': 'owl-wings',
};

/** Parts of somebody that can keep the colours they were photographed in. */
export const KEEPS = ['skin', 'hair', 'eyes', 'top', 'bottom', 'shoes'] as const;
export type Keep = (typeof KEEPS)[number];

const index = (list: readonly unknown[]) =>
  z
    .number()
    .int()
    .min(0)
    .max(list.length - 1);

export const appearanceSchema = z.strictObject({
  // The first three came with 2.0; looks saved before then get the middle of the road.
  frame: z.enum(FRAMES).default('neutral'),
  age: z.enum(AGES).default('young'),
  face: z
    .number()
    .int()
    .min(0)
    .max(FACES - 1)
    .default(0),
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
  // New in 3.0; everyone from before then has bare wrists.
  wrist: z.enum(WRISTWEAR).default('none'),
  // New in 5.0. Looks from before then name nobody; `likeness` finds who comes closest.
  person: z.enum(PERSON_IDS).optional(),
  outfit: z.enum(PERSON_IDS).optional(),
  keep: z.array(z.enum(KEEPS)).max(KEEPS.length).default([]),
});

export type Appearance = z.infer<typeof appearanceSchema>;

/** A look saved by an earlier release, with everything added since filled in. */
export const completeLook = (saved: Partial<Appearance>): Appearance => ({
  ...DEFAULT_APPEARANCE,
  person: undefined,
  outfit: undefined,
  keep: [],
  ...saved,
});

export const DEFAULT_APPEARANCE: Appearance = {
  frame: 'neutral',
  age: 'young',
  face: 0,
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
  wrist: 'none',
  person: 'm-adult-02',
  outfit: 'm-adult-06',
  keep: ['skin', 'hair', 'eyes', 'bottom', 'shoes'],
};

export function randomAppearance(seed: number): Appearance {
  const rng = createRng(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
  // Most people dress in quiet colours, with something brighter now and then.
  const color = (): number =>
    rng() < 0.6 ? pick([0, 1, 2, 9, 12, 13]) : Math.floor(rng() * CLOTH_COLORS.length);
  const trousers = {
    jeans: [9, 8, 1, 2, 9],
    chinos: [13, 12, 9, 1, 2],
    joggers: [1, 2, 9],
    'cargo-pants': [13, 6, 1, 2],
    'denim-shorts': [9, 8, 9],
    leggings: [1, 1, 2, 9],
  };
  const free = <T extends string>(list: readonly T[]): T =>
    pick(list.filter((item) => !(item in LOCKED_WEARABLES)));
  const frame = rng() < 0.12 ? 'neutral' : pick(['feminine', 'masculine'] as const);
  const womanly = frame === 'feminine';
  const skin = Math.floor(rng() * SKIN_TONES.length);
  const styles: readonly Appearance['hair'][] = womanly
    ? HAIR_STYLES.filter(
        (style) => !['none', 'buzz', 'crop', 'short', 'fade', 'high-top'].includes(style),
      )
    : frame === 'masculine'
      ? ['buzz', 'short', 'swept', 'curly', 'waves', 'crop', 'afro', 'locs', 'fade', 'crop']
      : HAIR_STYLES.slice(1);
  const natural = skin >= 5 ? [0, 0, 1, 1, 2] : [0, 1, 2, 3, 4, 5, 6];
  const bottom = pick(
    womanly
      ? BOTTOM_STYLES
      : BOTTOM_STYLES.filter((style) => !/skirt|dress|leggings|denim/.test(style)),
  );
  const facial = womanly
    ? (['none', 'freckles', 'blush'] as const)
    : (['none', 'stubble', 'beard', 'moustache', 'freckles'] as const);
  const chosen = pick(
    PEOPLE.filter(
      (one) => one.cut === (womanly || (frame === 'neutral' && rng() < 0.5) ? 'f' : 'm'),
    ).filter((one) => !one.formal && (one.age === 'young' || rng() < 0.15)),
  );
  const wardrobe = PEOPLE.filter((one) => one.cut === chosen.cut && !one.formal);
  // Most wear something of their own; hoods and caps go with the clothes they came with.
  const outfit = chosen.covered || rng() < 0.35 ? chosen : pick(wardrobe);
  const keep: Keep[] = ['eyes'];
  // The faces lean light, so many get another tone; hair then goes dark along with it.
  if (rng() < 0.55 || Math.abs(chosen.skin - skin) < 2) keep.push('skin', 'hair');
  if (rng() < 0.45) keep.push('top');
  if (rng() < 0.7) keep.push('bottom');
  if (rng() < 0.75) keep.push('shoes');
  return {
    person: chosen.id,
    outfit: outfit.id,
    keep,
    frame,
    age: personCard(chosen.id).age,
    face: Math.floor(rng() * FACES),
    body: pick(BODY_TYPES),
    height: (womanly ? 0.94 : 0.97) + Math.round(rng() * 9) / 100,
    skin,
    eyes: pick(EYE_SHAPES),
    eyeColor: skin >= 5 ? pick([0, 0, 1, 5]) : Math.floor(rng() * EYE_COLORS.length),
    brows: pick(BROW_SHAPES),
    mouth: pick(MOUTH_SHAPES),
    nose: pick(NOSE_SHAPES),
    detail: rng() < 0.5 ? 'none' : pick(facial),
    hair: pick(styles),
    hairColor: rng() < 0.93 ? pick(natural) : 7 + Math.floor(rng() * 5),
    top: pick(womanly ? TOP_STYLES : TOP_STYLES.filter((style) => style !== 'fitted-tee')),
    topColor: color(),
    accentColor: color(),
    bottom,
    bottomColor: bottom in trousers ? pick(trousers[bottom as keyof typeof trousers]) : color(),
    shoes: pick(SHOE_STYLES),
    shoeColor: pick([0, 0, 1, 1, 2, 9, 12, 3]),
    head: chosen.covered || rng() < 0.8 ? 'none' : free(HEADWEAR),
    eyewear: rng() < 0.7 ? 'none' : free(EYEWEAR),
    back: rng() < 0.5 ? 'backpack' : free(BACKWEAR),
    wrist: rng() < 0.55 ? 'none' : pick(WRISTWEAR),
  };
}

/** Items a player would need to own to wear this look. */
export function requiredItems(appearance: Appearance): string[] {
  return [appearance.head, appearance.eyewear, appearance.back]
    .map((wearable) => LOCKED_WEARABLES[wearable])
    .filter((item): item is string => item !== undefined);
}
