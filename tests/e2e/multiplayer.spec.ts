import { expect, test, type Page } from '@playwright/test';
import { createPlayer, ORIGIN, place, read, state } from './support/game';
import { BESIDE, close, pair } from './support/pair';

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
    // He keeps running until she has seen him go three metres: how long that takes is up to the machine.
    await ben.page.keyboard.down('ShiftLeft');
    await ben.page.keyboard.down('KeyW');
    await expect
      .poll(async () => (await remote(ada.page, ben.id))?.z ?? 1e9)
      .toBeLessThan((before?.z ?? 0) - 3);
    await ben.page.keyboard.up('KeyW');
    await ben.page.keyboard.up('ShiftLeft');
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

test('two players shake hands and meet up', async ({ browser }) => {
  const players = await pair(browser, 'Juniper');
  const [ada, ben] = players;
  const shown = (page: Page, id: string) =>
    page.evaluate((who) => window.__owlworld!.shownBy(who), id);
  /** Counted by the server, for each player who shook hands. */
  const shaken = (page: Page) => read(page, (store) => store.progress.stats.gesture ?? 0);

  await test.step('nothing happens until both agree', async () => {
    await expect.poll(async () => (await remote(ada.page, ben.id))?.name).toBe(ben.name);
    await expect.poll(async () => (await remote(ben.page, ada.id))?.name).toBe(ada.name);
    await shown(ada.page, ben.id);
    await shown(ben.page, ada.id);
    await ada.page.keyboard.press('KeyG');
    await ada.page.getByRole('button', { name: /handshake|shake hands/i }).click();
    // Standing close already offers Ada's profile under the same key, so wait for the offer itself.
    await expect(ben.page.getByTestId('prompt')).toContainText(`with ${ada.name}`);
    expect(await shown(ben.page, ada.id)).not.toContain('handshake');
    expect([await shaken(ada.page), await shaken(ben.page)]).toEqual([0, 0]);
    await ben.page.keyboard.press('KeyE');
    await expect.poll(() => shown(ada.page, ben.id)).toContain('handshake');
    await expect.poll(() => shown(ben.page, ada.id)).toContain('handshake');
    await expect.poll(() => shaken(ada.page)).toBe(1);
    await expect.poll(() => shaken(ben.page)).toBe(1);
  });

  await test.step('a gathering shows up on the other phone, with directions', async () => {
    await ada.page.keyboard.press('KeyY');
    await ada.page.getByRole('button', { name: 'Calendar' }).click();
    await ada.page.getByRole('tab', { name: /^Meet/ }).click();
    await ada.page.getByRole('combobox', { name: 'What for' }).selectOption('picnic');
    await ada.page.getByRole('button', { name: 'Start here' }).click();
    await expect(ada.page.getByTestId('phone')).toContainText('Picnic with');

    // Far enough off that there is a way to go.
    await place(ben.page, 'kennesaw', [57, 0, 16]);
    await ben.page.keyboard.press('KeyY');
    await ben.page.getByRole('button', { name: /^\d*\s*Calendar/ }).click();
    await ben.page.getByRole('tab', { name: /^Meet/ }).click();
    await ben.page.getByRole('button', { name: `Go to ${ada.name}'s picnic` }).click();
    await expect
      .poll(() => read(ben.page, (store) => store.waypoint?.label))
      .toBe(`Picnic with ${ada.name}`);

    await ada.page.getByRole('button', { name: 'End it' }).click();
    await expect.poll(() => read(ben.page, (store) => store.gatherings.length)).toBe(0);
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
