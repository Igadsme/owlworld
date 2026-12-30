import { expect, test, type Page } from '@playwright/test';
import { place } from './support/game';
import { BESIDE, close, pair } from './support/pair';
import { giveMicrophone, listen } from './support/sound';

test.describe.configure({ timeout: 240_000 });

const turnOn = async (page: Page, how = 'Turn on'): Promise<void> => {
  await page.getByRole('button', { name: 'Turn on voice chat' }).click();
  await page
    .getByRole('dialog', { name: 'Turn on voice chat?' })
    .getByRole('button', { name: how, exact: true })
    .click();
  await expect(page.getByTestId('voice')).toHaveAttribute('data-voice', 'on');
};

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
        await expect(page.getByTestId('voice')).toHaveAttribute('data-mic', 'on');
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

test(
  'the very sound one player makes reaches another who has no microphone, from the right side',
  { tag: '@microphone' },
  async ({ browser }) => {
    const players = await pair(browser, 'Juniper', (context, who) =>
      giveMicrophone(context, who === 'Ada' ? 'refused' : { pitch: 440 }),
    );
    const [ada, ben] = players;

    await test.step('Ada may not use a microphone, and is told so', async () => {
      await turnOn(ada.page);
      await expect(ada.page.getByTestId('voice')).toHaveAttribute('data-mic', 'denied');
      await expect(ada.page.getByTestId('voice')).toContainText('Microphone blocked');
      await expect(ada.page.getByTestId('voice-nearby')).toHaveText('Nobody nearby has voice on');
      await turnOn(ben.page);
      await expect(ben.page.getByTestId('voice')).toHaveAttribute('data-mic', 'on');
      await expect(ada.page.getByTestId('voice-nearby')).toHaveText(`Connected with ${ben.name}`, {
        timeout: 25_000,
      });
    });

    await test.step('she hears nothing until he holds the key, then his 440 hertz', async () => {
      const quiet = await listen(ada.page);
      expect(quiet.left + quiet.right).toBeLessThan(0.002);
      await ben.page.keyboard.down('KeyV');
      await expect.poll(async () => (await listen(ada.page)).pitch).toBeGreaterThan(425);
      const heard = await listen(ada.page);
      expect(heard.pitch).toBeLessThan(455);
      expect(heard.left + heard.right).toBeGreaterThan(0.05);
    });

    await test.step('he sounds from the side he stands on, and fainter from afar', async () => {
      await ada.page.evaluate(() => window.__owlworld!.look(0));
      await place(ben.page, 'kennesaw', [109, 0, 32], Math.PI);
      await expect
        .poll(async () => {
          const { left, right } = await listen(ada.page);
          return right / Math.max(left, 1e-4);
        })
        .toBeGreaterThan(5);
      const near = (await listen(ada.page)).right;
      await place(ben.page, 'kennesaw', [99, 0, 32], Math.PI);
      await expect
        .poll(async () => {
          const { left, right } = await listen(ada.page);
          return left / Math.max(right, 1e-4);
        })
        .toBeGreaterThan(5);
      await place(ben.page, 'kennesaw', [105.2, 0, 18], Math.PI);
      await expect
        .poll(async () => {
          const { left, right } = await listen(ada.page);
          return left + right;
        })
        .toBeLessThan(near * 0.7);
    });

    await test.step('the voice check shows the link', async () => {
      await place(ben.page, 'kennesaw', BESIDE, Math.PI);
      await ada.page.getByRole('button', { name: 'Voice settings' }).click();
      const check = ada.page.getByRole('region', { name: 'Voice check' });
      await expect(check).toContainText('This browser blocks the microphone here');
      await expect(check).toContainText(/kB of sound received/, { timeout: 15_000 });
      await check.getByRole('button', { name: 'Test connection' }).click();
      await expect(check).toContainText('This server has no voice relay', { timeout: 15_000 });
    });
    await close(players);
  },
);

test(
  'voice comes back by itself after the connection drops',
  { tag: '@microphone' },
  async ({ browser }) => {
    const players = await pair(browser, 'Cedar', (context, who) =>
      giveMicrophone(context, { pitch: who === 'Ada' ? 330 : 440 }),
    );
    const [ada, ben] = players;
    for (const { page } of players) {
      await page.evaluate(() => window.__owlworld!.store().updateSettings({ pushToTalk: false }));
      await turnOn(page);
    }
    const hears = (page: Page, pitch: number) =>
      expect
        .poll(async () => Math.abs((await listen(page)).pitch - pitch), { timeout: 40_000 })
        .toBeLessThan(15);
    await Promise.all([hears(ada.page, 440), hears(ben.page, 330)]);
    for (const { page } of players) {
      await page.evaluate(() => window.__owlworld!.dropConnection());
      await expect(page.getByTestId('reconnecting')).toBeVisible();
      await expect(page.getByTestId('reconnecting')).toBeHidden();
      await Promise.all([hears(ada.page, 440), hears(ben.page, 330)]);
    }
    await close(players);
  },
);
