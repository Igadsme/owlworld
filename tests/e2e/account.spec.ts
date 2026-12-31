import { expect, test } from '@playwright/test';
import { EVENTS } from '../../shared/env/events';
import { UNION } from '../support/places';
import {
  createPlayer,
  enterWorld,
  interact,
  onCampus,
  ORIGIN,
  PASSWORD,
  place,
  read,
  standBy,
  state,
  uniqueName,
  visitRowan,
  watchErrors,
} from './support/game';

test('a newcomer signs up, makes a character, finishes a quest, and finds it all after a reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const name = uniqueName('Wren');

  await test.step('create an account', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Email').fill(`${name.toLowerCase()}@example.test`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
  });

  await test.step('create and customize a character', async () => {
    await expect(page.getByRole('heading', { name: 'Make your character' })).toBeVisible();
    await page.getByLabel('Character name').fill(name);
    await page.getByRole('tab', { name: 'Face and hair' }).click();
    await page.getByRole('radio', { name: 'Dark updo', exact: true }).check();
    await page.getByRole('tab', { name: 'Clothes' }).click();
    await page.getByRole('radio', { name: 'Violet shirt and skirt', exact: true }).check();
    await page.getByRole('button', { name: 'Save character' }).click();
  });

  await test.step('enter campus', async () => {
    await page.getByRole('button', { name: /^Maple/ }).click();
    await onCampus(page);
    expect(
      await read(page, (store) => [store.self?.appearance.person, store.self?.appearance.outfit]),
    ).toEqual(['f-adult-11', 'f-adult-15']);
  });

  await test.step('complete the orientation quest', async () => {
    await visitRowan(page);
    await interact(page, 'Rowan');
    await page.getByRole('button', { name: 'Give me the tour.' }).click();
    await expect(page.getByTestId('quest-note')).toContainText('Campus Orientation');
    await page.getByRole('button', { name: 'On it.' }).click();
    await place(page, 'kennesaw', [62, 0, -8]);
    // Teleporting skips the walk, so wait until the visit to the green has counted.
    await expect(page.getByTestId('quest-note')).toContainText('event board');
    const board = await standBy(page, 'kennesaw', (item) => item.tag === 'board');
    await interact(page, board.label);
    await expect(page.getByTestId('quest-note')).toContainText('Carmichael');
    await page.keyboard.press('Escape');
    await standBy(page, 'kennesaw', (item) => item.id === 'enter:carmichael-student-center');
    await interact(page, 'Carmichael Student Center');
    await expect(page.getByTestId('quest-note')).toContainText('info desk');
    const desk = await standBy(page, UNION, (item) => item.tag === 'info-desk');
    await interact(page, desk.label);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('quest-note')).toContainText('Rowan');
    await visitRowan(page);
    await interact(page, 'Rowan');
    await expect
      .poll(() => read(page, (store) => store.progress.quests.orientation?.status))
      .toBe('done');
  });

  await test.step('progress survives a reload', async () => {
    const before = await read(page, (store) => store.progress);
    await page.waitForTimeout(500);
    await page.reload();
    await page.getByRole('button', { name: 'Enter campus' }).click();
    await page.getByRole('button', { name: /^Maple/ }).click();
    await onCampus(page);
    const after = await read(page, (store) => store.progress);
    expect(after.quests.orientation.status).toBe('done');
    expect(after.xp).toBe(before.xp);
    // A campus event nearby may have thanked them in the meantime, which is saved as well.
    const thanked = EVENTS.filter(({ id }) => {
      const key = `attended:${id}`;
      return after.stats[key] !== before.stats[key];
    }).reduce((sum, event) => sum + event.reward, 0);
    expect(after.feathers).toBe(before.feathers + thanked);
    // They come back beside Rowan, where they stood.
    const { x, z } = await state(page);
    expect(Math.hypot(x - 36, z + 0.6)).toBeLessThan(1);
    await page.keyboard.press('KeyJ');
    await page.getByRole('tab', { name: 'Finished' }).click();
    await expect(page.getByRole('heading', { name: 'Campus Orientation' })).toBeVisible();
  });

  expect(errors).toEqual([]);
});

test('logging out and in keeps the account; a wrong password does not work', async ({ page }) => {
  const { email, name } = await createPlayer(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText(name)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enter campus' })).toBeVisible();
});

test('a forgotten password is replaced through the emailed link', async ({ page }) => {
  const { email } = await createPlayer(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: 'Forgot password' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  let link = '';
  await expect
    .poll(async () => {
      const reply = await page.request.get(`${ORIGIN}/__test/mail?to=${email}`);
      const mails = (await reply.json()) as { text: string }[];
      link = /http\S+reset=\S+/.exec(mails.map((mail) => mail.text).join('\n'))?.[0] ?? '';
      return link;
    })
    .not.toBe('');
  await page.goto(link);
  await page.getByLabel('New password').fill('quiet-meadow-lamp-42');
  // The one-time token must not linger in the address bar.
  expect(page.url()).not.toContain('reset=');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('quiet-meadow-lamp-42');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('button', { name: 'Enter campus' })).toBeVisible();
});

test('settings follow the account to another browser', async ({ page, browser }) => {
  const { email } = await createPlayer(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Comfort' }).click();
  const saved = page.waitForResponse((reply) => reply.url().endsWith('/api/me/settings'));
  await page.getByLabel('Larger text').check();
  expect((await saved).status()).toBe(200);
  const elsewhere = await browser.newPage();
  await elsewhere.request.post(`${ORIGIN}/api/auth/login`, {
    headers: { origin: ORIGIN },
    data: { email, password: PASSWORD },
  });
  await elsewhere.goto(ORIGIN);
  await expect(elsewhere.locator('html')).toHaveAttribute('data-text', 'large');
  await elsewhere.close();
});

test('only staff can reach the campus office', async ({ page }) => {
  const { name } = await createPlayer(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Enter campus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Campus office' })).toHaveCount(0);
  for (const path of ['overview', 'users', 'reports', 'audit'])
    expect((await page.request.get(`${ORIGIN}/api/admin/${path}`)).status()).toBe(403);
  // Forcing the screen open in the page still shows nothing: the server decides.
  await page.evaluate(() => window.__owlworld!.store().setMenu('admin'));
  await expect(page.getByRole('main')).not.toContainText('Up for');

  await page.request.post(`${ORIGIN}/__test/role`, { data: { username: name, role: 'admin' } });
  await page.reload();
  await page.getByRole('button', { name: 'Campus office' }).click();
  await expect(page.getByText('Up for')).toBeVisible();
  await page.getByRole('tab', { name: 'Players' }).click();
  await expect(page.getByRole('rowheader').first()).toBeVisible();
});

test('deleting an account removes it', async ({ page }) => {
  const { email } = await createPlayer(page);
  await enterWorld(page, 'Juniper');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Account and privacy' }).click();
  await page.getByRole('tab', { name: 'Security' }).click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
  const again = await page.request.post(`${ORIGIN}/api/auth/login`, {
    headers: { origin: ORIGIN },
    data: { email, password: PASSWORD },
  });
  expect(again.status()).toBe(401);
});
