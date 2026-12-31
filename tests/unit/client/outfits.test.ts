import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../shared/core/appearance';
import {
  clothesOf,
  keepOutfit,
  OUTFIT_LIMIT,
  readOutfits,
  wearOutfit,
  writeOutfits,
  type Outfit,
} from '../../../src/state/outfits';

const rainy = { ...DEFAULT_APPEARANCE, top: 'jacket', head: 'bucket-hat', skin: 2 } as const;

describe('outfits', () => {
  beforeEach(() => localStorage.clear());

  it('keeps clothes and leaves the person alone', () => {
    const [outfit] = keepOutfit([], ' Rainy day ', rainy);
    expect(outfit.name).toBe('Rainy day');
    expect(outfit.clothes).not.toHaveProperty('skin');
    const worn = wearOutfit(DEFAULT_APPEARANCE, outfit, { 'bucket-hat': 1 });
    expect(worn).toMatchObject({
      top: 'jacket',
      head: 'bucket-hat',
      skin: DEFAULT_APPEARANCE.skin,
    });
  });

  it('puts the same outfit on, but only on a body it was cut for', () => {
    const worn = { ...DEFAULT_APPEARANCE, person: 'f-adult-05', outfit: 'f-adult-13' } as const;
    const [outfit] = keepOutfit([], 'Waistcoat', { ...worn, keep: ['top', 'hair'] });
    const friend = { ...DEFAULT_APPEARANCE, person: 'f-adult-01', outfit: 'f-adult-01' } as const;
    expect(wearOutfit({ ...friend, keep: ['skin', 'shoes'] }, outfit, {})).toMatchObject({
      person: 'f-adult-01',
      outfit: 'f-adult-13',
      keep: ['skin', 'top'],
    });
    const other = wearOutfit(DEFAULT_APPEARANCE, outfit, {});
    expect(other).toMatchObject({ outfit: DEFAULT_APPEARANCE.outfit });
  });

  it('leaves out pieces that this character does not own', () => {
    const [outfit] = keepOutfit([], 'Rainy day', rainy);
    const worn = wearOutfit(DEFAULT_APPEARANCE, outfit, {});
    expect(worn).toMatchObject({ top: 'jacket', head: DEFAULT_APPEARANCE.head });
  });

  it('replaces an outfit of the same name, refuses no name, and stops at the limit', () => {
    let outfits: readonly Outfit[] = keepOutfit([], 'A', rainy);
    outfits = keepOutfit(outfits, 'A', DEFAULT_APPEARANCE);
    expect(outfits).toEqual([{ name: 'A', clothes: clothesOf(DEFAULT_APPEARANCE) }]);
    expect(keepOutfit(outfits, '  ', rainy)).toBe(outfits);
    for (let i = 0; i < OUTFIT_LIMIT + 3; i += 1) outfits = keepOutfit(outfits, `B${i}`, rainy);
    expect(outfits).toHaveLength(OUTFIT_LIMIT);
  });

  it('survives a reload and drops only what is broken', () => {
    const outfits = keepOutfit([], 'Rainy day', rainy);
    writeOutfits(outfits);
    expect(readOutfits()).toEqual(outfits);
    localStorage.setItem(
      'owlworld.outfits.v1',
      JSON.stringify([...outfits, { name: 'Old', clothes: { top: 'toga' } }, 7]),
    );
    expect(readOutfits()).toEqual(outfits);
    localStorage.setItem('owlworld.outfits.v1', '{');
    expect(readOutfits()).toEqual([]);
  });
});
