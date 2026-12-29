import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { DEFAULT_SETTINGS } from '../../shared/core/settings';
import { GameSocket, PASSWORD, startHarness, until, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.close());

const credentials = (name: string) => ({
  email: `${name}@example.test`,
  username: name,
  password: PASSWORD,
});

describe('accounts', () => {
  it('registers, signs in, and signs out', async () => {
    const api = h.client();
    expect((await api.get('/api/session')).body.me).toBeNull();
    const registered = await api.post('/api/auth/register', credentials('wren'));
    expect(registered.status).toBe(201);
    const cookie = registered.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(await api.me()).toMatchObject({
      username: 'wren',
      guest: false,
      role: 'player',
      emailVerified: false,
    });
    const stale = api.cookie;
    await api.post('/api/auth/logout');
    api.cookie = stale;
    expect(await api.me()).toBeNull();
    expect(
      (await api.post('/api/auth/login', { email: 'WREN@example.test', password: PASSWORD }))
        .status,
    ).toBe(200);
    expect((await api.me()).username).toBe('wren');
  });
  it('stores neither passwords nor session tokens in the clear', async () => {
    const api = h.client();
    await api.post('/api/auth/register', credentials('hashcheck'));
    const [user] = await h.database.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE username = 'hashcheck'",
    );
    expect(user.password_hash).toMatch(/^scrypt\$/);
    expect(user.password_hash).not.toContain(PASSWORD);
    const stored = await h.database.query('SELECT token_hash FROM sessions WHERE token_hash = $1', [
      api.cookie.split('=')[1],
    ]);
    expect(stored).toHaveLength(0);
  });
  it('rejects bad input with field messages', async () => {
    const api = h.client();
    const cases: [object, string][] = [
      [{ ...credentials('bad1'), password: 'short' }, 'password'],
      [{ ...credentials('bad2'), password: 'password123' }, 'password'],
      [{ ...credentials('badname'), password: 'badname-badname-1' }, 'password'],
      [{ ...credentials('bad4'), email: 'nope' }, 'email'],
      [{ ...credentials('bad5'), username: 'Adm1n' }, 'username'],
      [{ ...credentials('bad6'), username: '<script>' }, 'username'],
      [{ ...credentials('bad7'), role: 'admin' }, 'form'],
    ];
    for (const [body, field] of cases) {
      const reply = await api.post('/api/auth/register', body);
      expect(reply.status, JSON.stringify(body)).toBe(400);
      if (field !== 'form') expect(reply.body.fields, JSON.stringify(body)).toHaveProperty(field);
    }
    expect(
      (await api.post('/api/auth/login', { email: { $ne: null }, password: 'x' })).status,
    ).toBe(400);
  });
  it('treats look-alike usernames as taken', async () => {
    const original = await h
      .client()
      .post('/api/auth/register', { ...credentials('billowl'), username: 'Bill Owl' });
    expect(original.status).toBe(201);
    const reply = await h.client().post('/api/auth/register', {
      ...credentials('copycat'),
      username: 'BiII 0wI',
    });
    expect(reply.status).toBe(409);
  });
  it('gives the same answer for unknown emails and wrong passwords, then locks out guessing', async () => {
    const strict = await startHarness({ RATE_LIMIT_SCALE: '1' });
    try {
      const api = strict.client();
      await api.post('/api/auth/register', credentials('target'));
      const wrong = await strict
        .client()
        .post('/api/auth/login', { email: 'target@example.test', password: 'wrong-guess-1' });
      const unknown = await strict
        .client()
        .post('/api/auth/login', { email: 'ghost@example.test', password: 'wrong-guess-1' });
      expect(wrong.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
      let status = 401;
      for (let i = 0; i < 10 && status === 401; i += 1)
        status = (
          await strict
            .client()
            .post('/api/auth/login', { email: 'target@example.test', password: `guess-${i}-guess` })
        ).status;
      expect(status).toBe(429);
      // Even the right password waits out the lock.
      expect(
        (
          await strict
            .client()
            .post('/api/auth/login', { email: 'target@example.test', password: PASSWORD })
        ).status,
      ).toBe(429);
    } finally {
      await strict.close();
    }
  });
  it('verifies email with a one-time link', async () => {
    const api = h.client();
    await api.post('/api/auth/register', credentials('verifyme'));
    const message = h.mail.find((mail) => mail.to === 'verifyme@example.test')!;
    const token = /verify=([\w-]+)/.exec(message.text)![1];
    expect((await api.post('/api/auth/verify', { token })).status).toBe(200);
    expect((await api.me()).emailVerified).toBe(true);
    expect((await api.post('/api/auth/verify', { token })).status).toBe(400);
  });
  it('resets a password, ends every session, and never confirms unknown addresses', async () => {
    const api = h.client();
    await api.post('/api/auth/register', credentials('forgetful'));
    const known = await h.client().post('/api/auth/forgot', { email: 'forgetful@example.test' });
    const unknown = await h.client().post('/api/auth/forgot', { email: 'nobody@example.test' });
    expect(known.body).toEqual(unknown.body);
    const message = await until(
      () => h.mail.find((mail) => mail.text.includes('reset=')),
      'reset mail',
    );
    expect(h.mail.some((mail) => mail.to === 'nobody@example.test')).toBe(false);
    const token = /reset=([\w-]+)/.exec(message.text)![1];
    const next = 'another-fine-passphrase-7';
    expect((await h.client().post('/api/auth/reset', { token, password: next })).status).toBe(200);
    expect(await api.me()).toBeNull();
    expect((await h.client().post('/api/auth/reset', { token, password: next })).status).toBe(400);
    expect(
      (
        await h
          .client()
          .post('/api/auth/login', { email: 'forgetful@example.test', password: PASSWORD })
      ).status,
    ).toBe(401);
    expect(
      (
        await h
          .client()
          .post('/api/auth/login', { email: 'forgetful@example.test', password: next })
      ).status,
    ).toBe(200);
  });
  it('expires sessions', async () => {
    const api = h.client();
    await api.post('/api/auth/register', credentials('expiring'));
    await h.database.query(
      "UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE username = 'expiring')",
    );
    expect(await api.me()).toBeNull();
    await h.app.auth.cleanup();
    const left = await h.database.query(
      "SELECT 1 FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'expiring')",
    );
    expect(left).toHaveLength(0);
  });
  it('changes passwords only with the current one and signs out other devices', async () => {
    const api = h.client();
    await api.post('/api/auth/register', credentials('changer'));
    const other = h.client();
    await other.post('/api/auth/login', { email: 'changer@example.test', password: PASSWORD });
    const next = 'a-newer-longer-phrase-2';
    expect((await api.post('/api/me/password', { current: 'nope', next })).status).toBe(403);
    expect((await api.post('/api/me/password', { current: PASSWORD, next })).status).toBe(200);
    expect(await api.me()).not.toBeNull();
    expect(await other.me()).toBeNull();
  });
  it('lets guests play and later keep their progress', async () => {
    const api = h.client();
    expect((await api.post('/api/auth/guest', { name: 'Visitor' })).status).toBe(201);
    await api.createCharacter('Visitor');
    const { id } = api;
    expect(
      (await api.post('/api/me/upgrade', { email: 'visitor@example.test', password: PASSWORD }))
        .status,
    ).toBe(200);
    const me = await api.me();
    expect(me).toMatchObject({ id, guest: false, email: 'visitor@example.test' });
    expect(me.characters).toHaveLength(1);
  });
  it('deletes an account and everything attached to it', async () => {
    const api = await h.player('Goner');
    expect(
      (await api.post('/api/me/delete', { confirm: 'DELETE', password: 'wrong' })).status,
    ).toBe(403);
    expect((await api.post('/api/me/delete', { confirm: 'yes', password: PASSWORD })).status).toBe(
      400,
    );
    expect(
      (await api.post('/api/me/delete', { confirm: 'DELETE', password: PASSWORD })).status,
    ).toBe(200);
    for (const table of ['characters', 'sessions', 'player_progress'])
      expect(
        await h.database.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [api.id]),
        table,
      ).toHaveLength(0);
  });
});

describe('verification-required mode', () => {
  it('hides whether an email is registered and blocks sign-in until confirmed', async () => {
    const strict = await startHarness({ REQUIRE_EMAIL_VERIFICATION: 'true' });
    try {
      const first = await strict.client().post('/api/auth/register', credentials('solo'));
      const again = await strict
        .client()
        .post('/api/auth/register', { ...credentials('solo2'), email: 'solo@example.test' });
      expect(first.status).toBe(202);
      expect(again.status).toBe(first.status);
      expect(again.body).toEqual(first.body);
      expect(strict.mail.map((mail) => mail.subject)).toEqual([
        'Confirm your OwlWorld email',
        'You already have an OwlWorld account',
      ]);
      const login = { email: 'solo@example.test', password: PASSWORD };
      expect((await strict.client().post('/api/auth/login', login)).body.error).toBe(
        'verify-email',
      );
      const token = /verify=([\w-]+)/.exec(strict.mail[strict.mail.length - 1].text)![1];
      await strict.client().post('/api/auth/verify', { token });
      expect((await strict.client().post('/api/auth/login', login)).status).toBe(200);
    } finally {
      await strict.close();
    }
  });
});

describe('request protection', () => {
  it('refuses cross-site and origin-less writes', async () => {
    const api = await h.player('Origin Check');
    for (const origin of ['https://evil.example', null]) {
      api.origin = origin;
      expect((await api.post('/api/auth/logout')).status).toBe(403);
    }
    expect(await api.me()).not.toBeNull();
  });
  it('requires a session on every private route', async () => {
    const api = h.client();
    for (const path of [
      '/api/friends',
      '/api/me/activity',
      '/api/me/export',
      '/api/worlds',
      '/api/notifications',
      '/api/group',
      '/api/voice/ice',
      '/api/admin/overview',
    ])
      expect((await api.get(path)).status, path).toBe(401);
  });
  it('sends security headers and hides internals', async () => {
    const reply = await h.client().get('/api/session');
    expect(reply.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(reply.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(reply.headers.get('x-content-type-options')).toBe('nosniff');
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect((await h.client().get('/metrics')).status).toBe(404);
    expect((await h.client().get('/healthz')).body.status).toBe('ok');
    expect((await h.client().get('/readyz')).body.status).toBe('ready');
    expect((await h.client().get('/api/players/not-a-uuid')).status).toBe(401);
  });
  it('survives injection attempts', async () => {
    const api = h.client();
    const evil = "'; DROP TABLE users; --";
    await api.post('/api/auth/login', { email: 'a@example.test', password: evil });
    await api.post('/api/auth/register', { ...credentials('x'), username: evil });
    expect(await h.database.query('SELECT 1 FROM users LIMIT 1')).toHaveLength(1);
  });
});

describe('characters and settings', () => {
  it('creates, edits, limits, and deletes characters', async () => {
    const api = await h.player('Artist');
    const appearance = { ...DEFAULT_APPEARANCE, hair: 'afro', topColor: 3 };
    const edited = await api.put(`/api/characters/${api.characterId}`, {
      name: 'Artist Two',
      appearance,
    });
    expect(edited.body).toMatchObject({ name: 'Artist Two', appearance });
    for (const name of ['Second Look', 'Third Look'])
      expect((await api.post('/api/characters', { name, appearance })).status).toBe(201);
    expect((await api.post('/api/characters', { name: 'Fourth Look', appearance })).status).toBe(
      400,
    );
    expect((await api.del(`/api/characters/${api.characterId}`)).status).toBe(200);
    expect((await api.me()).characters).toHaveLength(2);
  });
  it('keeps the character limit under parallel requests', async () => {
    const api = await h.player('Racer');
    const replies = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        api.post('/api/characters', {
          name: `Racer ${'abcdef'[i]}x`,
          appearance: DEFAULT_APPEARANCE,
        }),
      ),
    );
    expect(replies.filter((reply) => reply.status === 201)).toHaveLength(2);
  });
  it('refuses to touch someone else’s character', async () => {
    const owner = await h.player('Owner');
    const thief = await h.player('Thief');
    const path = `/api/characters/${owner.characterId}`;
    expect((await thief.put(path, { name: 'Stolen', appearance: DEFAULT_APPEARANCE })).status).toBe(
      404,
    );
    expect((await thief.del(path)).status).toBe(404);
    thief.characterId = owner.characterId;
    expect(await new GameSocket(thief, 'maple').closed()).not.toBe(1000);
  });
  it('rejects locked items and duplicate names', async () => {
    const api = await h.player('Fancy');
    const locked = { ...DEFAULT_APPEARANCE, head: 'grad-cap' };
    expect(
      (await api.post('/api/characters', { name: 'Fancy Cap', appearance: locked })).status,
    ).toBe(400);
    expect(
      (await api.post('/api/characters', { name: 'FANCY', appearance: DEFAULT_APPEARANCE })).status,
    ).toBe(409);
  });
  it('persists settings, privacy, and bio, and validates them', async () => {
    const api = await h.player('Settler');
    const settings = { ...DEFAULT_SETTINGS, graphicsQuality: 'low', volumeMaster: 0.3 };
    expect((await api.put('/api/me/settings', settings)).status).toBe(200);
    expect((await api.put('/api/me/settings', { ...settings, volumeMaster: 9 })).status).toBe(400);
    expect((await api.put('/api/me/settings', { ...settings, extra: 1 })).status).toBe(400);
    const { privacy } = await api.me();
    expect((await api.put('/api/me/privacy', { ...privacy, shareLocation: true })).status).toBe(
      200,
    );
    await api.put('/api/me/profile', { bio: 'Hello \u202e there' });
    expect(await api.me()).toMatchObject({
      settings,
      privacy: { shareLocation: true },
      bio: 'Hello there',
    });
    const exported = (await api.get('/api/me/export')).body;
    expect(exported.account.username).toBe('Settler');
    expect(JSON.stringify(exported)).not.toContain('scrypt');
  });
});
