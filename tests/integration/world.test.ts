import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyProgress } from '../../shared/activities/quests';
import { DEFAULT_APPEARANCE } from '../../shared/core/appearance';
import { PlayerService } from '../../server/src/services/players';
import { getCampus } from '../../shared/world/campus';
import { PICKUPS } from '../../shared/activities/pickups';
import { beside, find, LIBRARY, onGround, UNION } from '../support/places';
import { PLACEHOLDER_ID } from './ids';
import { GameSocket, sleep, startHarness, until, type ApiClient, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.close());

const sim = (world = 0) => h.app.gateway.worlds[world].sim;
async function pairIn(
  a: string,
  b: string,
): Promise<{ a: ApiClient; b: ApiClient; sa: GameSocket; sb: GameSocket }> {
  const first = await h.player(a);
  const second = await h.player(b);
  const sa = await first.join();
  const sb = await second.join();
  return { a: first, b: second, sa, sb };
}

describe('joining', () => {
  it('requires a session, an allowed origin, a real world, and an owned character', async () => {
    const api = await h.player('Joiner');
    const denied: GameSocket[] = [
      new GameSocket(Object.assign(h.client(), { characterId: api.characterId }), 'maple'),
      new GameSocket(api, 'maple', { origin: 'https://evil.example' }),
      new GameSocket(api, 'atlantis'),
      new GameSocket(
        Object.assign(Object.create(api) as ApiClient, { characterId: PLACEHOLDER_ID }),
        'maple',
      ),
    ];
    for (const socket of denied) {
      await socket.closed();
      expect(socket.messages).toHaveLength(0);
    }
  });
  it('shows two players to each other with looks, movement, and rotation', async () => {
    const { sa, sb, b } = await pairIn('Mover', 'Watcher');
    const joined = await sa.waitFor('player-join', (message) => message.player.id === b.id);
    expect(joined.player).toMatchObject({ name: 'Watcher', appearance: DEFAULT_APPEARANCE });
    const [mover] = sb.of('welcome')[0].players.filter((player) => player.name === 'Mover');
    const view = () => sb.snapshot?.entities.find((entity) => entity.id === mover.entity);
    const before = await until(view, 'mover visible');
    const driving = sa.drive({ z: -1, x: 1 }, 900);
    await until(() => view()?.animation === 'walking', 'walking animation');
    await driving;
    const after = view()!;
    expect(after.z).toBeLessThan(before.z - 1);
    expect(after.x).toBeGreaterThan(before.x + 1);
    expect(Math.abs(after.facing - before.facing)).toBeGreaterThan(0.3);
    await sa.close();
    await sb.waitFor('player-leave');
    await sb.close();
  });
  it('enforces capacity', async () => {
    const small = await startHarness({ WORLD_CAPACITY: '1', WORLDS: 'Tiny' });
    try {
      await (await small.player('Early')).join('tiny');
      const late = new GameSocket(await small.player('Late'), 'tiny');
      expect((await late.waitFor('kicked')).reason).toBe('full');
      const worlds = (await small.client().get('/api/worlds')).status;
      expect(worlds).toBe(401);
    } finally {
      await small.close();
    }
  });
  it('replaces the older connection when the same account joins twice', async () => {
    const api = await h.player('Doubled');
    const first = await api.join();
    const second = await api.join('cedar');
    expect((await first.waitFor('kicked')).reason).toBe('replaced');
    expect(sim(0).get(api.id)).toBeUndefined();
    expect(sim(1).get(api.id)).toBeDefined();
    await second.close();
  });
});

describe('server authority', () => {
  it('drops malformed messages and disconnects repeat offenders', async () => {
    const api = await h.player('Fuzzer');
    const socket = await api.join();
    const position = [...sim().get(api.id)!.state.position];
    for (const raw of ['{', '{"t":"teleport","position":[0,0,0]}', '{"t":"interact"}', '[]'])
      socket.raw(raw);
    socket.raw(new Uint8Array([1, 200, 0, 0]));
    socket.raw(new Uint8Array(64));
    socket.send({ t: 'ping', time: 5 });
    await socket.waitFor('pong');
    expect(sim().get(api.id)!.state.position).toEqual(position);
    for (let i = 0; i < 40; i += 1) socket.raw('garbage');
    expect(await socket.closed()).toBe(1008);
  });
  it('closes connections that send oversized frames', async () => {
    const socket = await (await h.player('Flooder')).join();
    socket.raw('x'.repeat(40_000));
    expect(await socket.closed()).toBe(1009);
  });
  it('will not let a client act on things out of reach', async () => {
    const api = await h.player('Reacher');
    const socket = await api.join();
    socket.send({ t: 'interact', id: 'enter:sturgis-library' });
    socket.send({ t: 'interact', id: 'shuttle:kennesaw' });
    socket.send({ t: 'lift', floor: 1 });
    socket.send({ t: 'buy', item: 'owl-ears' });
    socket.send({ t: 'interact', id: PICKUPS[0].id });
    socket.send({ t: 'ping', time: 1 });
    await socket.waitFor('pong');
    const player = sim().get(api.id)!;
    expect(player.zone).toBe('kennesaw');
    expect(player.inventory).toEqual({});
    expect(player.progress.pickups).toEqual([]);
    await socket.close();
  });
});

describe('two campuses', () => {
  it('starts people on the campus they choose and refuses one that does not exist', async () => {
    const api = await h.player('Chooser');
    const socket = await api.join('maple', 'marietta');
    expect(socket.of('welcome')[0].zone).toBe('marietta');
    await socket.close();
    const back = await api.join();
    expect(back.of('welcome')[0].zone).toBe('marietta');
    await back.close();
    for (const campus of ['atlantis', 'marietta/norton-hall', '__proto__']) {
      const refused = new GameSocket(api, 'maple', { campus });
      await until(() => refused.closeCode !== null, 'a refusal');
      expect(refused.of('welcome')).toEqual([]);
    }
  });
  it('takes the shuttle and the lift, keeping what the player carries', async () => {
    const api = await h.player('Rider');
    const socket = await api.join();
    const { x, z } = getCampus('kennesaw').anchors.shuttle;
    sim().get(api.id)!.inventory.coffee = 1;
    const stop = find('kennesaw', (item) => item.kind === 'shuttle');
    expect(Math.hypot(stop.x - x, stop.z - z)).toBeLessThan(5);
    sim().place(api.id, 'kennesaw', beside('kennesaw', stop));
    socket.send({ t: 'interact', id: stop.id });
    await socket.waitFor('zone', (message) => message.zone === 'marietta');
    expect(sim().get(api.id)!.inventory).toEqual({ coffee: 1 });

    const lift = find(LIBRARY, (item) => item.kind === 'lift' && item.y === 0);
    sim().place(api.id, LIBRARY, beside(LIBRARY, lift));
    for (const floor of [-1, 0.5, 99, 'up']) socket.raw(JSON.stringify({ t: 'lift', floor }));
    socket.send({ t: 'ping', time: 2 });
    await socket.waitFor('pong');
    expect(sim().get(api.id)!.state.position[1]).toBeCloseTo(0, 1);
    socket.send({ t: 'lift', floor: 2 });
    await until(() => sim().get(api.id)!.state.position[1] > 7, 'the third floor');
    await socket.close();
  });
});

describe('persistence', () => {
  it('saves zone, position, quests, and items, and restores them on reconnect', async () => {
    const api = await h.player('Saver');
    const socket = await api.join();
    const door = find('kennesaw', (item) => item.id === 'enter:sturgis-library');
    sim().place(api.id, 'kennesaw', beside('kennesaw', door));
    socket.send({ t: 'interact', id: door.id });
    await socket.waitFor('zone');
    const counter = find(LIBRARY, (item) => item.tag === 'checkout');
    const spot = beside(LIBRARY, counter);
    sim().place(api.id, LIBRARY, spot);
    const desk = await until(() => sim().get(api.id), 'player');
    expect(desk.zone).toBe(LIBRARY);
    socket.send({ t: 'quest', action: 'start', id: 'quiet-hours' });
    socket.send({ t: 'interact', id: counter.id });
    await socket.waitFor('progress', (message) => message.inventory['library-book'] === 1);
    await socket.close();
    const again = await api.join();
    const [welcome] = again.of('welcome');
    expect(welcome.zone).toBe(LIBRARY);
    expect(welcome.inventory).toEqual({ 'library-book': 1 });
    expect(welcome.progress.quests['quiet-hours']).toMatchObject({ status: 'active', step: 1 });
    const snapshot = await until(() => again.snapshot, 'snapshot');
    expect(snapshot.self.position[0]).toBeCloseTo(spot[0], 1);
    await again.close();
    const me = await until(async () => {
      const value = await api.me();
      return value.inventory['library-book'] ? value : null;
    });
    expect(me.progress.quests['quiet-hours'].step).toBe(1);
  });
  it('removes spent items from storage and records history', async () => {
    const api = await h.player('Snacker');
    await h.database.query('INSERT INTO inventory_items VALUES ($1, $2, 1)', [api.id, 'pie']);
    await h.database.query('INSERT INTO player_progress (user_id, data) VALUES ($1, $2)', [
      api.id,
      JSON.stringify({ ...emptyProgress(), feathers: 500 }),
    ]);
    const socket = await api.join();
    socket.send({ t: 'use', item: 'pie' });
    await socket.waitFor('progress', (message) => !message.inventory.pie);
    sim().place(
      api.id,
      UNION,
      beside(
        UNION,
        find(UNION, (item) => item.kind === 'shop'),
      ),
    );
    socket.send({ t: 'buy', item: 'scarf' });
    await socket.waitFor('progress', (message) => message.inventory.scarf === 1);
    await socket.close();
    await until(async () => {
      const rows = await h.database.query<{ item_id: string }>(
        'SELECT item_id FROM inventory_items WHERE user_id = $1',
        [api.id],
      );
      return rows.length === 1 && rows[0].item_id === 'scarf';
    }, 'inventory rows');
    const history = (await api.get('/api/me/activity')).body;
    expect(history).toEqual([expect.objectContaining({ kind: 'purchase', ref: 'scarf' })]);
  });
  it('keeps a new look chosen on the menu while the character is still in a world', async () => {
    const api = await h.player('Restyled');
    const socket = await api.join();
    const appearance = { ...DEFAULT_APPEARANCE, hair: 'buzz' as const };
    expect(
      (await api.put(`/api/characters/${api.characterId}`, { name: 'Restyled', appearance }))
        .status,
    ).toBe(200);
    expect((await socket.waitFor('kicked')).reason).toBe('replaced');
    const again = await api.join();
    expect((await again.waitFor('welcome')).self.appearance).toEqual(appearance);
    await again.close();
  });
  it('tries a failed save again', async () => {
    const api = await h.player('Retry');
    const socket = await api.join();
    const save = vi
      .spyOn(PlayerService.prototype, 'saveState')
      .mockRejectedValueOnce(new Error('disk full'));
    const gateway = h.app.gateway as unknown as { flush: () => void };
    sim().place(api.id, 'kennesaw', onGround('kennesaw', 62, -12));
    await sleep(100);
    h.app.gateway.worlds[0].dirty.add(api.id);
    gateway.flush();
    await until(() => h.app.gateway.worlds[0].dirty.has(api.id), 'another try');
    gateway.flush();
    const saved = await until(async () => {
      const rows = await h.database.query<{ z: number }>(
        'SELECT z FROM characters WHERE user_id = $1',
        [api.id],
      );
      return Math.abs(rows[0].z + 12) < 1 && rows;
    }, 'the second save');
    expect(saved).toHaveLength(1);
    save.mockRestore();
    await socket.close();
  });
  it('drops connections that stop answering or whose session has ended', async () => {
    const [quiet, expired] = [await h.player('Quiet'), await h.player('Expired')];
    const [sq, se] = [await quiet.join(), await expired.join()];
    const gateway = h.app.gateway as unknown as {
      heartbeat: () => void;
      revalidate: () => Promise<void>;
    };
    await gateway.revalidate();
    gateway.heartbeat();
    await sleep(150);
    gateway.heartbeat();
    await sleep(100);
    expect([sq.closeCode, se.closeCode]).toEqual([null, null]);

    await h.database.query(
      "UPDATE sessions SET expires_at = now() - interval '1 day' WHERE user_id = $1",
      [expired.id],
    );
    await gateway.revalidate();
    expect((await se.waitFor('kicked')).reason).toBe('signed-out');

    // Stop reading, so that the next ping goes unanswered.
    sq.socket.pause();
    gateway.heartbeat();
    await sleep(150);
    gateway.heartbeat();
    await until(() => !sim().get(quiet.id), 'the silent player to leave');
    sq.socket.terminate();
  });
  it('saves everyone when the server shuts down', async () => {
    const other = await startHarness();
    const api = await other.player('Lastcall');
    const socket = await api.join();
    other.app.gateway.worlds[0].sim.place(api.id, 'kennesaw', onGround('kennesaw', 62, -12));
    await sleep(100);
    const stop = other.app.gateway.stop();
    expect((await socket.waitFor('kicked')).reason).toBe('shutdown');
    await stop;
    const [row] = await other.database.query<{ z: number }>(
      'SELECT z FROM characters WHERE user_id = $1',
      [api.id],
    );
    expect(row.z).toBeCloseTo(-12, 0);
    await other.close();
  });
});
