import type { Browser, BrowserContext, Page } from '@playwright/test';
import { QUALITY_PRESETS } from '../../../shared/core/settings';
import { createPlayer, enterWorld, ORIGIN, place, uniqueName } from './game';

export interface Player {
  page: Page;
  name: string;
  id: string;
}

/** An arm's length from where the first player of a pair stands. */
export const BESIDE: [number, number, number] = [105.2, 0, 30.6];

const LIGHT = {
  graphicsQuality: 'low',
  ...QUALITY_PRESETS.low,
  resolutionScale: 0.5,
  crowdDensity: 'off',
};

/** Two signed-in players in separate browser contexts, standing face to face. */
export async function pair(
  browser: Browser,
  world: string,
  prepare: (context: BrowserContext, who: 'Ada' | 'Ben') => Promise<void> = async () => undefined,
): Promise<[Player, Player]> {
  const join = async (prefix: 'Ada' | 'Ben'): Promise<Player> => {
    // One machine draws both pages without a graphics card, and these tests are not about the
    // picture, so it is a small and simple one.
    const context = await browser.newContext({
      baseURL: ORIGIN,
      viewport: { width: 960, height: 600 },
    });
    await context.addInitScript((settings) => {
      localStorage.setItem('owlworld.settings.v1', settings);
    }, JSON.stringify(LIGHT));
    await prepare(context, prefix);
    const page = await context.newPage();
    const { name, id } = await createPlayer(page, uniqueName(prefix));
    await enterWorld(page, world);
    return { page, name, id };
  };
  const players = await Promise.all([join('Ada'), join('Ben')]);
  await place(players[0].page, 'kennesaw', [104, 0, 32], 0);
  await place(players[1].page, 'kennesaw', BESIDE, Math.PI);
  return players as [Player, Player];
}
export const close = (players: Player[]): Promise<unknown> =>
  Promise.all(players.map(({ page }) => page.context().close()));
