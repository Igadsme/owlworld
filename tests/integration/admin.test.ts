import { readFileSync } from 'node:fs';
import { getTableColumns } from 'drizzle-orm';
import { getTableName } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../server/src/config';
import { migrate, openDatabase } from '../../server/src/db/client';
import { TABLES } from '../../server/src/db/schema';
import { PASSWORD, startHarness, type ApiClient, type Harness } from './harness';

let h: Harness;
let admin: ApiClient;
let moderator: ApiClient;
beforeAll(async () => {
  h = await startHarness({ METRICS_TOKEN: 'metrics-token-for-tests' });
  admin = await h.player('Keeper');
  moderator = await h.player('Warden');
  await h.app.moderation.setRole(null, admin.id, 'admin');
  await h.app.moderation.setRole(null, moderator.id, 'moderator');
});
afterAll(() => h.close());

describe('admin authorization', () => {
  it('denies players everything and moderators the admin-only parts', async () => {
    const player = await h.player('Regular');
    const target = await h.player('Bystander');
    for (const path of ['overview', 'users', 'reports', 'audit'])
      expect((await player.get(`/api/admin/${path}`)).status, path).toBe(403);
    const ban = { action: 'ban', reason: 'testing' };
    expect((await player.post(`/api/admin/users/${target.id}/restrict`, ban)).status).toBe(403);
    expect(
      (await player.post(`/api/admin/users/${player.id}/role`, { role: 'admin' })).status,
    ).toBe(403);
    expect(
      (await moderator.post(`/api/admin/users/${player.id}/role`, { role: 'admin' })).status,
    ).toBe(403);
    expect((await moderator.post(`/api/admin/users/${target.id}/restrict`, ban)).status).toBe(403);
    expect(
      (await moderator.post(`/api/admin/users/${admin.id}/restrict`, { ...ban, action: 'mute' }))
        .status,
    ).toBe(403);
    expect((await admin.post(`/api/admin/users/${admin.id}/role`, { role: 'player' })).status).toBe(
      400,
    );
    expect((await player.me()).role).toBe('player');
  });
  it('drops staff access the moment a role is removed', async () => {
    const temp = await h.player('Temp Staff');
    await admin.post(`/api/admin/users/${temp.id}/role`, { role: 'moderator' });
    expect((await temp.get('/api/admin/overview')).status).toBe(200);
    await admin.post(`/api/admin/users/${temp.id}/role`, { role: 'player' });
    expect((await temp.get('/api/admin/overview')).status).toBe(403);
  });
});

describe('moderation', () => {
  it('takes a report with evidence through to a resolved mute', async () => {
    const [victim, troll] = [await h.player('Victim'), await h.player('Troll')];
    const [sv, st] = [await victim.join(), await troll.join()];
    st.send({ t: 'chat', channel: 'local', text: 'something unkind' });
    await sv.waitFor('chat');
    expect(
      (
        await victim.post('/api/reports', {
          target: troll.id,
          reason: 'harassment',
          details: 'rude',
        })
      ).status,
    ).toBe(201);
    expect((await victim.post('/api/reports', { target: victim.id, reason: 'spam' })).status).toBe(
      400,
    );
    expect((await victim.post('/api/reports', { target: troll.id, reason: 'vibes' })).status).toBe(
      400,
    );
    const [report] = (await moderator.get('/api/admin/reports')).body;
    expect(report).toMatchObject({
      reason: 'harassment',
      target: { name: 'Troll' },
      evidence: [{ text: 'something unkind' }],
    });
    await moderator.post(`/api/admin/users/${troll.id}/restrict`, {
      action: 'mute',
      minutes: 10,
      reason: 'be kind',
    });
    await st.waitFor('social', (message) => message.what === 'notifications');
    st.send({ t: 'chat', channel: 'local', text: 'more' });
    expect((await st.waitFor('chat-error')).reason).toContain('muted');
    expect(
      (
        await moderator.post(`/api/admin/reports/${report.id}`, {
          status: 'actioned',
          note: 'muted',
        })
      ).status,
    ).toBe(200);
    expect(
      (await moderator.post(`/api/admin/reports/${report.id}`, { status: 'dismissed' })).status,
    ).toBe(404);
    const audit = (await admin.get('/api/admin/audit')).body;
    expect(audit.map((entry: { action: string }) => entry.action)).toEqual(
      expect.arrayContaining(['mute', 'report actioned', 'role']),
    );
    await sv.close();
    await st.close();
  });
  it('disconnects suspended and banned players and keeps them out', async () => {
    const target = await h.player('Trouble');
    const socket = await target.join();
    await admin.post(`/api/admin/users/${target.id}/restrict`, {
      action: 'suspend',
      minutes: 5,
      reason: 'cool off',
    });
    expect((await socket.waitFor('kicked')).reason).toBe('restricted');
    expect(await target.me()).toBeNull();
    const email = (await admin.get('/api/admin/users?q=Trouble')).body[0].email;
    const login = await h.client().post('/api/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.message).toContain('suspended until');
    await admin.post(`/api/admin/users/${target.id}/restrict`, {
      action: 'lift',
      reason: 'served',
    });
    expect((await h.client().post('/api/auth/login', { email, password: PASSWORD })).status).toBe(
      200,
    );
    await admin.post(`/api/admin/users/${target.id}/restrict`, { action: 'ban', reason: 'again' });
    expect(
      (await h.client().post('/api/auth/login', { email, password: PASSWORD })).body.message,
    ).toContain('banned');
  });
  it('lets only admins change a ban', async () => {
    const target = await h.player('Banned');
    const url = `/api/admin/users/${target.id}/restrict`;
    await admin.post(url, { action: 'ban', reason: 'enough' });
    for (const action of ['lift', 'suspend'])
      expect((await moderator.post(url, { action, minutes: 5, reason: 'mercy' })).status).toBe(403);
    expect(await target.me()).toBeNull();
    expect((await admin.post(url, { action: 'lift', reason: 'appeal' })).status).toBe(200);
    expect(await target.me()).not.toBeNull();
  });
  it('kicks without restricting', async () => {
    const target = await h.player('Kicked');
    const socket = await target.join();
    expect((await moderator.post(`/api/admin/users/${target.id}/kick`)).status).toBe(200);
    await socket.waitFor('kicked');
    await (await target.join()).close();
  });
  it('searches users literally', async () => {
    expect((await admin.get('/api/admin/users?q=%25')).body).toEqual([]);
    expect((await admin.get('/api/admin/users?q=Keep')).body[0].username).toBe('Keeper');
  });
});

describe('monitoring', () => {
  it('reports live sessions and world health', async () => {
    const socket = await (await h.player('Counted')).join();
    const { body } = await admin.get('/api/admin/overview');
    expect(body.database).toBe('ok');
    expect(body.sessions).toEqual([expect.objectContaining({ name: 'Counted', zone: 'kennesaw' })]);
    expect(body.worlds[0].players).toBe(1);
    await socket.close();
  });
  it('serves metrics only with the token', async () => {
    expect((await admin.get('/metrics')).status).toBe(404);
    const response = await fetch(`${h.baseUrl}/metrics`, {
      headers: { Authorization: 'Bearer metrics-token-for-tests' },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/owlworld_players\{world="maple"\} \d/);
  });
});

describe('database', () => {
  it('migrates from empty, is idempotent, and matches the typed schema', async () => {
    expect(await migrate(h.database)).toEqual([]);
    const rows = await h.database.query<{
      table_name: string;
      column_name: string;
      is_nullable: string;
    }>(
      "SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public'",
    );
    const actual = new Map(
      rows.map((row) => [`${row.table_name}.${row.column_name}`, row.is_nullable === 'NO']),
    );
    let count = 0;
    for (const table of Object.values(TABLES))
      for (const column of Object.values(getTableColumns(table))) {
        const key = `${getTableName(table)}.${column.name}`;
        expect(actual.has(key), key).toBe(true);
        expect(actual.get(key), `${key} nullability`).toBe(column.notNull);
        count += 1;
      }
    expect(count).toBe(
      [...actual.keys()].filter((key) => !key.startsWith('schema_migrations')).length,
    );
  });
  it('moves characters saved in the old campus to the plaza of the real one', async () => {
    const api = await h.player('Settler');
    const old = await h.player('Oldtimer');
    await h.database.query(
      "UPDATE characters SET zone = 'library', x = 4, y = 0, z = 8 WHERE user_id = $1",
      [old.id],
    );
    await h.database.query(
      "UPDATE characters SET zone = 'marietta', x = 38, y = 0, z = -242 WHERE user_id = $1",
      [api.id],
    );
    await h.database.query(readFileSync('server/migrations/0002_real_campuses.sql', 'utf8'));
    const rows = await h.database.query<{ zone: string; x: number | null }>(
      'SELECT zone, x FROM characters WHERE user_id = ANY($1) ORDER BY zone',
      [[api.id, old.id]],
    );
    expect(rows).toEqual([
      { zone: 'kennesaw', x: null },
      { zone: 'marietta', x: 38 },
    ]);
    const socket = await old.join();
    expect(socket.of('welcome')[0].zone).toBe('kennesaw');
    await socket.close();
  });
  it('lets several servers migrate at the same time', async () => {
    const other = await startHarness();
    await other.database.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    const url = (
      await other.database.query<{ name: string }>('SELECT current_database() AS name')
    )[0].name;
    const base = new URL(
      process.env.TEST_DATABASE_URL ?? (await import('vitest')).inject('databaseUrl'),
    );
    base.pathname = `/${url}`;
    const servers = await Promise.all(Array.from({ length: 6 }, () => openDatabase(base.href)));
    await Promise.all(servers.map((server) => server.query('SELECT 1')));
    const results = await Promise.all(servers.map(migrate));
    expect(results.flat().filter((name) => name === '0001_initial')).toHaveLength(1);
    await Promise.all(servers.map((server) => server.close()));
    await other.close();
  });
  it('runs the same migrations on the embedded development database', async () => {
    process.env.EMBEDDED_DATABASE_DIR = 'memory://';
    const embedded = await openDatabase(null);
    expect(await migrate(embedded)).toContain('0001_initial');
    expect(await migrate(embedded)).toEqual([]);
    expect(embedded.kind).toBe('embedded');
    await embedded.close();
  });
});

describe('configuration', () => {
  it('refuses unsafe production settings', () => {
    const base = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://x',
      PUBLIC_URL: 'https://owl.example',
      SMTP_URL: 'smtp://x',
    };
    expect(loadConfig(base)).toMatchObject({ secureCookies: true, requireVerification: true });
    expect(() => loadConfig({ ...base, DATABASE_URL: '' })).toThrow('DATABASE_URL');
    expect(() => loadConfig({ ...base, PUBLIC_URL: 'http://owl.example' })).toThrow('https');
    expect(() => loadConfig({ ...base, SMTP_URL: '' })).toThrow('SMTP_URL');
    expect(() => loadConfig({ ...base, TURN_URLS: 'turn:x', TURN_SECRET: 'short' })).toThrow(
      'TURN_SECRET',
    );
    expect(() => loadConfig({ ...base, RATE_LIMIT_SCALE: '50' })).toThrow('RATE_LIMIT_SCALE');
    expect(() => loadConfig({ PORT: 'banana' })).toThrow('PORT');
  });
});
