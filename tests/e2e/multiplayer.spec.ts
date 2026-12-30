import { expect, test, type Browser, type Page } from '@playwright/test';
import { QUALITY_PRESETS } from '../../shared/core/settings';
import {
  createPlayer,
  enterWorld,
  hold,
  ORIGIN,
  place,
  read,
  state,
  uniqueName,
} from './support/game';

interface Player {
  page: Page;
  name: string;
  id: string;
}

/** An arm's length from where the first player of a pair stands. */
const BESIDE: [number, number, number] = [105.2, 0, 30.6];

const LIGHT = {
  graphicsQuality: 'low',
  ...QUALITY_PRESETS.low,
  resolutionScale: 0.5,
  crowdDensity: 'off',
};

/** Two signed-in players in separate browser contexts, standing face to face. */
async function pair(browser: Browser, world: string): Promise<[Player, Player]> {
  const join = async (prefix: string): Promise<Player> => {
    // One machine draws both pages without a graphics card, and these tests are not about the
    // picture, so it is a small and simple one.
    const context = await browser.newContext({
      baseURL: ORIGIN,
      viewport: { width: 960, height: 600 },
    });
    await context.addInitScript((settings) => {
      localStorage.setItem('owlworld.settings.v1', settings);
    }, JSON.stringify(LIGHT));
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
const close = (players: Player[]): Promise<unknown> =>
  Promise.all(players.map(({ page }) => page.context().close()));

const remote = (page: Page, id: string) =>
  page.evaluate((who) => window.__owlworld!.remotes().find((other) => other.id === who), id);
const say = async (page: Page, text: string): Promise<void> => {
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  await page.keyboard.press('Enter');
};

test.describe.configure({ timeout: 240_000 });

test('two players see each other move, chat, and reconnect', async ({ browser }) => {
  const players = await pair(browser, 'Maple');
  const [ada, ben] = players;

  await test.step('see each other', async () => {
    await expect.poll(async () => (await remote(ada.page, ben.id))?.name).toBe(ben.name);
    await expect.poll(async () => (await remote(ben.page, ada.id))?.name).toBe(ada.name);
    await expect(ada.page.locator('.label', { hasText: ben.name })).toBeVisible();
  });

  await test.step('see each other move', async () => {
    const before = await remote(ada.page, ben.id);
    await ben.page.evaluate(() => window.__owlworld!.look(0));
    await hold(ben.page, ['ShiftLeft', 'KeyW'], 1500);
    await expect
      .poll(async () => (await remote(ada.page, ben.id))?.z ?? 1e9)
      .toBeLessThan((before?.z ?? 0) - 3);
    // Once Ben stops, both screens agree on where he stands.
    await expect.poll(async () => (await state(ben.page)).movement).toBe('idle');
    await expect
      .poll(async () => {
        const [seen, actual] = await Promise.all([remote(ada.page, ben.id), state(ben.page)]);
        return Math.abs((seen?.z ?? 1e9) - actual.z);
      })
      .toBeLessThan(0.05);
    await place(ben.page, 'kennesaw', BESIDE, Math.PI);
  });

  await test.step('chat', async () => {
    await say(ada.page, 'is this seat taken?');
    await expect(ben.page.getByRole('list', { name: 'Recent messages' })).toContainText(
      'is this seat taken?',
    );
    await expect(
      ben.page.locator('.label-bubble', { hasText: 'is this seat taken?' }),
    ).toBeVisible();
  });

  await test.step('reconnect where they left off', async () => {
    await ada.page.evaluate(() => window.__owlworld!.dropConnection());
    await expect(ada.page.getByTestId('reconnecting')).toBeVisible();
    await expect(ada.page.getByTestId('reconnecting')).toBeHidden();
    await expect.poll(async () => (await remote(ada.page, ben.id))?.name).toBe(ben.name);
    const z = await ada.page
      .getByTestId('player-state')
      .evaluate((node) => Number((node as HTMLElement).dataset.playerZ));
    expect(z).toBeCloseTo(32, 0);
    await say(ada.page, 'back again');
    await expect(ben.page.getByRole('list', { name: 'Recent messages' })).toContainText(
      'back again',
    );
  });
  await close(players);
});

test('friend request, acceptance, private message, and blocking', async ({ browser }) => {
  const players = await pair(browser, 'Cedar');
  const [ada, ben] = players;

  await test.step('request and accept', async () => {
    await ada.page.keyboard.press('KeyP');
    await ada.page
      .getByRole('listitem')
      .filter({ hasText: ben.name })
      .getByRole('button', { name: 'View' })
      .click();
    await ada.page.getByRole('button', { name: 'Add friend' }).click();
    await expect(ada.page.getByRole('button', { name: 'Cancel friend request' })).toBeVisible();
    await ada.page.keyboard.press('Escape');
    await expect(ben.page.locator('.dock .badge')).toBeVisible();
    await ben.page.keyboard.press('KeyP');
    await ben.page.getByRole('tab', { name: /Friends/ }).click();
    await ben.page.getByRole('button', { name: 'Accept' }).click();
    await expect(ben.page.getByRole('button', { name: 'Message' })).toBeVisible();
    await expect.poll(() => read(ada.page, (store) => store.friends?.friends.length)).toBe(1);
  });

  await test.step('private message', async () => {
    await ben.page.getByRole('button', { name: 'Message' }).click();
    await ben.page.getByRole('textbox', { name: 'Message' }).fill('lunch at the nest?');
    await ben.page.keyboard.press('Enter');
    await expect(ada.page.getByRole('list', { name: 'Recent messages' })).toContainText(
      'lunch at the nest?',
    );
  });

  await test.step('blocking ends every kind of contact', async () => {
    await ada.page.keyboard.press('KeyP');
    await ada.page
      .getByRole('listitem')
      .filter({ hasText: ben.name })
      .getByRole('button', { name: 'View' })
      .click();
    await ada.page.getByRole('button', { name: 'Block' }).click();
    await ada.page.getByRole('button', { name: 'Yes' }).click();
    await expect.poll(async () => await remote(ada.page, ben.id)).toBeUndefined();
    await expect.poll(async () => await remote(ben.page, ada.id)).toBeUndefined();
    await ada.page.keyboard.press('Escape');
    const heard = await read(ada.page, (store) => store.chat.length);
    const said = await read(ben.page, (store) => store.chat.length);
    await say(ben.page, 'can you read this?'); // still on the private channel
    await read(ben.page, (store) => store.set({ chatChannel: { kind: 'local' } }));
    await say(ben.page, 'can you hear me?');
    await expect
      .poll(() => read(ben.page, (store) => store.chat.at(-1)?.text))
      .toBe('can you hear me?');
    expect(await read(ben.page, (store) => store.chat.length)).toBe(said + 1);
    await ada.page.waitForTimeout(1000);
    expect(await read(ada.page, (store) => store.chat.length)).toBe(heard);
    const request = await ben.page.request.post(`${ORIGIN}/api/friends`, {
      headers: { origin: ORIGIN },
      data: { id: ada.id },
    });
    expect(request.ok()).toBe(false);
  });
  await close(players);
});

test(
  'voice is opt-in, carries sound nearby, fades with distance, and mutes',
  { tag: '@microphone' },
  async ({ browser }) => {
    const players = await pair(browser, 'Juniper');
    const [ada, ben] = players;

    await test.step('the microphone is untouched until asked', async () => {
      for (const { page } of players) {
        await expect(page.getByTestId('voice')).toHaveAttribute('data-voice', 'off');
        await page.evaluate(() => {
          const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          Object.assign(window, { micRequests: 0 });
          navigator.mediaDevices.getUserMedia = (constraints) => {
            (window as unknown as { micRequests: number }).micRequests += 1;
            return original(constraints);
          };
        });
      }
      expect(
        await ada.page.evaluate(() => (window as unknown as { micRequests: number }).micRequests),
      ).toBe(0);
    });

    await test.step('both turn voice on and Ben talks', async () => {
      for (const { page } of players) {
        await page.getByRole('button', { name: 'Turn on voice chat' }).click();
        const intro = page.getByRole('dialog', { name: 'Turn on voice chat?' });
        await expect(intro).toContainText('Nothing is recorded');
        await intro.getByRole('button', { name: 'Turn on', exact: true }).click();
        await expect(page.getByTestId('voice')).toHaveAttribute('data-voice', 'on');
      }
      await ben.page.keyboard.down('KeyV');
      await expect(ada.page.getByTestId('voice')).toContainText(`${ben.name} talking nearby`, {
        timeout: 25_000,
      });
    });

    await test.step('distance lowers the volume to nothing', async () => {
      const gain = (): Promise<number> =>
        ada.page.evaluate((id) => window.__owlworld!.voice()?.gainOf(id) ?? 0, ben.id);
      await expect.poll(gain).toBeGreaterThan(0.8);
      await place(ben.page, 'kennesaw', [105.2, 0, 20], Math.PI);
      await expect.poll(gain).toBeLessThan(0.7);
      expect(await gain()).toBeGreaterThan(0);
      await place(ben.page, 'kennesaw', [105.2, 0, -8], Math.PI);
      await expect.poll(gain).toBeLessThan(0.02);
      await expect(ada.page.getByTestId('voice')).not.toContainText('talking nearby');
      await place(ben.page, 'kennesaw', BESIDE, Math.PI);
      await expect(ada.page.getByTestId('voice')).toContainText('talking nearby', {
        timeout: 25_000,
      });
    });

    await test.step('muting silences at once', async () => {
      await ben.page.getByRole('button', { name: 'Mute microphone' }).click();
      await expect(ben.page.getByTestId('voice')).toContainText('You are muted');
      await expect(ada.page.getByTestId('voice')).not.toContainText('talking nearby');
      await ben.page.keyboard.up('KeyV');
      await ben.page.getByRole('button', { name: 'Leave' }).click();
      await expect(ben.page.getByTestId('voice')).toHaveAttribute('data-voice', 'off');
    });
    await close(players);
  },
);

test('the server rejects malformed and dishonest messages', async ({ page }) => {
  const { id } = await createPlayer(page);
  await page.goto('/');
  const outcome = await page.evaluate(async () => {
    const open = async (): Promise<WebSocket> => {
      const session = (await (await fetch('/api/session')).json()) as {
        me: { characters: { id: string }[] };
      };
      const socket = new WebSocket(
        `ws://${location.host}/ws?world=maple&character=${session.me.characters[0].id}`,
      );
      socket.binaryType = 'arraybuffer';
      await new Promise((resolve, reject) => {
        socket.onmessage = resolve;
        socket.onclose = reject;
      });
      return socket;
    };
    const closed = (socket: WebSocket): Promise<number> =>
      new Promise((resolve) => {
        socket.onclose = (event) => resolve(event.code);
        setTimeout(() => resolve(0), 5000);
      });
    const garbage = await open();
    const garbageClosed = closed(garbage);
    for (let i = 0; i < 200; i += 1) garbage.send('{"t":"give-me-feathers","amount":999999}');
    const huge = await open().catch(() => null);
    const hugeClosed = huge ? closed(huge) : Promise.resolve(-1);
    huge?.send('x'.repeat(300_000));
    return { garbage: await garbageClosed, huge: await hugeClosed };
  });
  expect(outcome.garbage).toBeGreaterThanOrEqual(1000);
  expect(outcome.huge).toBeGreaterThanOrEqual(1000);
  const session = (await (await page.request.get(`${ORIGIN}/api/session`)).json()) as {
    me: { id: string; progress: { feathers: number } };
  };
  expect(session.me.id).toBe(id);
  expect(session.me.progress.feathers).toBeLessThan(100);
});
