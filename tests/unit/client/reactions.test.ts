import { describe, expect, it } from 'vitest';
import { Reactions } from '../../../src/game/scene/reactions';

describe('how the crowd reacts', () => {
  it('waves back after a moment, once, and only from close by', () => {
    const crowd = new Reactions();
    crowd.see('ada', 'wave', 0, 0, 0, 10);
    expect(crowd.answer(0, 3, 0, 0, 10.1)).toBeNull();
    expect(crowd.answer(0, 3, 0, 0, 11)).toEqual({ clip: 'wave', toward: [0, 1.6, 0] });
    expect(crowd.answer(0, 30, 0, 0, 11)).toBeNull();
    expect(crowd.answer(0, 3, 4, 0, 11)).toBeNull();
    // Whoever goes on waving is looked at, not waved at for ever.
    crowd.see('ada', 'wave', 1, 0, 0, 20);
    expect(crowd.answer(0, 3, 0, 0, 20)).toEqual({ toward: [1, 1.6, 0] });
    crowd.see('ada', 'idle', 1, 0, 0, 21);
    expect(crowd.answer(0, 3, 0, 0, 21)).toBeNull();
  });
  it('leaves some people too shy to answer', () => {
    const crowd = new Reactions();
    crowd.see('ada', 'cheer', 0, 0, 0, 0);
    const answers = Array.from({ length: 40 }, (_, seed) => crowd.answer(seed, 2, 0, 0, 1.8)?.clip);
    expect(answers.filter((clip) => clip === 'clap')).toHaveLength(30);
  });
  it('turns to a horn for a moment', () => {
    const crowd = new Reactions();
    crowd.hear(10, 0, 0, 5);
    expect(crowd.answer(1, 0, 0, 0, 6)?.toward).toEqual([10, 1, 0]);
    expect(crowd.answer(1, 0, 0, 0, 8)).toBeNull();
    expect(crowd.answer(1, -30, 0, 0, 6)).toBeNull();
    crowd.hear(10, 0, 0, 9);
    crowd.clear();
    expect(crowd.answer(1, 0, 0, 0, 9.5)).toBeNull();
  });
});
