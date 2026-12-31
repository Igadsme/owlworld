import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../server/src/config';
import { BETA_NOTICE, INVITE_LENGTH, normalizeInvite } from '../../shared/protocol/beta';
import { VERSION } from '../../shared/version';
import { PASSWORD, startHarness, type ApiClient, type Harness, type Reply } from './harness';

let h: Harness;
let admin: ApiClient;
let count = 0;

const invite = async (uses = 1, days = 7): Promise<string> =>
  (await h.app.invites.create(null, { label: 'Test', uses, days })).code;
const account = (username: string, extra: object = {}) => ({
  email: `beta${(count += 1)}@example.test`,
  username,
  password: PASSWORD,
  agreed: true,
  ...extra,
});
const join = async (username: string, extra: object = {}): Promise<[ApiClient, Reply]> => {
  const api = h.client();
  const reply = await api.post('/api/auth/register', account(username, extra));
  return [api, reply];
};
const report = (extra: object = {}) => ({
  kind: 'bug',
  text: 'The library door sticks.',
  version: VERSION,
  context: null,
  ...extra,
});

beforeAll(async () => {
  h = await startHarness({ INVITE_ONLY: 'true' });
  [admin] = await join('Keeper', { invite: await invite() });
  await h.app.moderation.setRole(null, (await admin.me()).id, 'admin');
});
afterAll(() => h.close());

describe('a private test', () => {
  it('lets nobody in without a code, and says the same whatever is wrong with it', async () => {
    expect((await h.client().get('/api/session')).body).toMatchObject({
      guests: false,
      inviteOnly: true,
    });
    expect((await h.client().post('/api/auth/guest', { name: 'Visitor' })).status).toBe(403);
    const used = await invite();
    expect((await join('First', { invite: used }))[1].status).toBe(201);
    const expired = await invite();
    await h.database.query("UPDATE invites SET expires_at = now() - interval '1 minute'");
    const withdrawn = await invite();
    const [row] = (await admin.get('/api/admin/invites')).body;
    expect((await admin.del(`/api/admin/invites/${row.id}`)).status).toBe(200);
    expect((await admin.del(`/api/admin/invites/${row.id}`)).status).toBe(404);
    const answers = [];
    for (const code of ['', 'nonsense', 'AAAA-AAAA-AAAA', used, expired, withdrawn])
      answers.push((await join('Second', { invite: code }))[1]);
    // Even a taken name is not mentioned to someone without a code.
    answers.push((await join('Keeper', { invite: 'AAAA-AAAA-AAAA' }))[1]);
    for (const answer of answers) {
      expect(answer.status).toBe(400);
      expect(answer.body).toEqual(answers[0].body);
      expect(answer.body.fields.invite).toBeTruthy();
    }
  });

  it('records what each person agreed to and when', async () => {
    const code = await invite();
    const [, refused] = await join('Reader', { invite: code, agreed: false });
    expect(refused).toMatchObject({
      status: 400,
      body: { fields: { agreed: expect.any(String) } },
    });
    const [api, accepted] = await join('Reader', { invite: ` ${code.toLowerCase()} ` });
    expect(accepted.status).toBe(201);
    const data = (await api.get('/api/me/export')).body;
    expect(data.agreed.version).toBe(BETA_NOTICE.version);
    expect(Date.parse(data.agreed.at)).toBeGreaterThan(Date.now() - 60_000);
  });

  it('gives a use back when signing up fails, and never sells the last one twice', async () => {
    const code = await invite();
    expect((await join('Keeper', { invite: code }))[1].status).toBe(409);
    const rush = await Promise.all(
      Array.from({ length: 6 }, (_, i) => join(`Rusher ${i}`, { invite: code })),
    );
    expect(rush.map(([, reply]) => reply.status).filter((status) => status === 201)).toHaveLength(
      1,
    );
  });

  it('keeps codes as hashes, shows them once, and leaves them to admins', async () => {
    const made = await admin.post('/api/admin/invites', { label: 'Ada', uses: 2, days: 3 });
    expect(made.status).toBe(201);
    const code = normalizeInvite(made.body.code) ?? '';
    expect(code).toHaveLength(INVITE_LENGTH);
    const stored = JSON.stringify(await h.database.query('SELECT * FROM invites'));
    expect(stored).not.toContain(code);
    const listed = await admin.get('/api/admin/invites');
    expect(JSON.stringify(listed.body)).not.toContain(code);
    expect(listed.body[0]).toMatchObject({ label: 'Ada', uses: 0, maxUses: 2, state: 'open' });
    for (const bad of [
      { label: '', uses: 1, days: 1 },
      { label: 'Ada', uses: 101, days: 1 },
      { label: 'Ada', uses: 1, days: 0 },
      { label: 'Ada', uses: 1.5, days: 1, extra: true },
    ])
      expect((await admin.post('/api/admin/invites', bad)).status).toBe(400);
    const [warden] = await join('Warden', { invite: code });
    const { id } = await warden.me();
    for (const role of ['player', 'moderator'] as const) {
      await h.app.moderation.setRole(null, id, role);
      expect((await warden.get('/api/admin/invites')).status).toBe(403);
      expect(
        (await warden.post('/api/admin/invites', { label: 'Me', uses: 9, days: 9 })).status,
      ).toBe(403);
      expect((await warden.del(`/api/admin/invites/${listed.body[0].id}`)).status).toBe(403);
    }
  });

  it('turns guests off whatever the guest setting says', () => {
    expect(loadConfig({ INVITE_ONLY: 'true', ALLOW_GUESTS: 'true' }).allowGuests).toBe(false);
  });
});

describe('feedback', () => {
  const context = {
    zone: 'kennesaw',
    position: [57, 0, 16],
    quality: 'high',
    fps: 58,
    screen: '1440 x 900',
    graphics: 'A graphics card',
    browser: 'A browser',
  };

  it('reaches staff, can be closed, and leaves with its author', async () => {
    expect((await h.client().post('/api/feedback', report())).status).toBe(401);
    const [api] = await join('Tester', { invite: await invite() });
    expect((await api.post('/api/feedback', report({ context }))).status).toBe(201);
    expect((await api.get('/api/admin/feedback')).status).toBe(403);
    const [entry] = (await admin.get('/api/admin/feedback')).body;
    expect(entry).toMatchObject({
      from: { name: 'Tester' },
      kind: 'bug',
      version: VERSION,
      context,
      status: 'open',
    });
    expect((await api.get('/api/me/export')).body.feedback).toHaveLength(1);
    expect((await api.post(`/api/admin/feedback/${entry.id}`, { status: 'closed' })).status).toBe(
      403,
    );
    expect((await admin.post(`/api/admin/feedback/${entry.id}`, { status: 'closed' })).status).toBe(
      200,
    );
    expect((await admin.get('/api/admin/feedback')).body).toHaveLength(0);
    expect((await admin.get('/api/admin/feedback?status=closed')).body).toHaveLength(1);
    await api.post('/api/me/delete', { password: PASSWORD, confirm: 'DELETE' });
    expect((await admin.get('/api/admin/feedback?status=closed')).body).toHaveLength(0);
    expect((await admin.post(`/api/admin/feedback/${entry.id}`, { status: 'open' })).status).toBe(
      404,
    );
  });

  it('refuses what does not fit and stops a flood', async () => {
    const [api] = await join('Flooder', { invite: await invite() });
    for (const bad of [
      { text: '    ' },
      { text: 'x'.repeat(2001) },
      { kind: 'praise' },
      { context: { ...context, secret: 'x' } },
      { context: { ...context, browser: 'x'.repeat(301) } },
      { context: { ...context, position: [1, 2] } },
      { user: 'someone else' },
    ])
      expect((await api.post('/api/feedback', report(bad))).status, JSON.stringify(bad)).toBe(400);
    const strict = await startHarness({ RATE_LIMIT_SCALE: '1' });
    try {
      const player = await strict.player('Chatty');
      const statuses = [];
      for (let i = 0; i < 11; i += 1)
        statuses.push((await player.post('/api/feedback', report())).status);
      expect(statuses.slice(0, 10).every((status) => status === 201)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      await strict.close();
    }
  });
});
