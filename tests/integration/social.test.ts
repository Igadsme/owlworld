import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOOSE_BALLS } from '../../shared/protocol/binary';
import { iceServers } from '../../server/src/app';
import { loadConfig } from '../../server/src/config';
import { onGround } from '../support/places';
import {
  PASSWORD,
  sleep,
  startHarness,
  until,
  type ApiClient,
  type GameSocket,
  type Harness,
} from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.close());

const sim = () => h.app.gateway.worlds[0].sim;
const befriend = async (a: ApiClient, b: ApiClient): Promise<void> => {
  await a.post('/api/friends', { id: b.id });
  expect((await b.post(`/api/friends/${a.id}/accept`)).status).toBe(200);
};
const chats = (socket: GameSocket) => socket.of('chat').map((message) => message.message.text);

describe('friends', () => {
  it('request, accept, list, and remove', async () => {
    const [a, b] = [await h.player('Fern'), await h.player('Moss')];
    const sb = await b.join();
    expect((await a.post('/api/friends', { id: b.id })).body.status).toBe('requested');
    await sb.waitFor('social', (message) => message.what === 'friends');
    expect((await b.get('/api/friends')).body.incoming).toEqual([{ id: a.id, name: 'Fern' }]);
    expect((await a.post(`/api/friends/${b.id}/accept`)).status).toBe(404);
    expect((await b.post(`/api/friends/${a.id}/accept`)).status).toBe(200);
    const [friend] = (await a.get('/api/friends')).body.friends;
    expect(friend).toEqual({ id: b.id, name: 'Moss', online: true, world: 'Maple' });
    const notes = (await a.get('/api/notifications')).body;
    expect(notes[0]).toMatchObject({ kind: 'friend-accepted', read: false });
    await a.post('/api/notifications/read');
    expect((await a.get('/api/notifications')).body[0].read).toBe(true);
    await a.del(`/api/friends/${b.id}`);
    expect((await b.get('/api/friends')).body.friends).toEqual([]);
    await sb.close();
  });
  it('turn crossed requests into a friendship', async () => {
    const [a, b] = [await h.player('Cross A'), await h.player('Cross B')];
    await a.post('/api/friends', { id: b.id });
    expect((await b.post('/api/friends', { id: a.id })).body.status).toBe('accepted');
  });
  it('share location and presence only when allowed', async () => {
    const [a, b] = [await h.player('Seeker'), await h.player('Shy')];
    await befriend(a, b);
    const [sa, sb] = [await a.join(), await b.join()];
    const view = async () => (await a.get('/api/friends')).body.friends[0];
    expect(await view()).not.toHaveProperty('location');
    const { privacy } = await b.me();
    await b.put('/api/me/privacy', { ...privacy, shareLocation: true });
    expect((await view()).location).toMatchObject({ zone: 'kennesaw' });
    await b.put('/api/me/privacy', { ...privacy, showOnline: false, shareLocation: true });
    expect(await view()).toEqual({ id: b.id, name: 'Shy', online: false });
    await sa.close();
    await sb.close();
  });
  it('are off limits to guests and people who opted out', async () => {
    const guest = h.client();
    await guest.post('/api/auth/guest', { name: 'Passerby' });
    const b = await h.player('Private');
    expect((await guest.post('/api/friends', { id: b.id })).status).toBe(403);
    const { privacy } = await b.me();
    await b.put('/api/me/privacy', { ...privacy, friendRequests: false });
    const a = await h.player('Eager');
    expect((await a.post('/api/friends', { id: b.id })).status).toBe(403);
    expect((await a.post('/api/friends', { id: a.id })).status).toBe(400);
  });
});

describe('chat', () => {
  it('reaches people nearby and nobody else', async () => {
    const [a, b, c] = [await h.player('Loud'), await h.player('Near'), await h.player('Far')];
    const [sa, sb, sc] = [await a.join(), await b.join(), await c.join()];
    sim().place(c.id, 'kennesaw', onGround('kennesaw', 32, -160));
    sa.send({ t: 'chat', channel: 'local', text: 'hello <b>there</b>' });
    const { message } = await sb.waitFor('chat');
    expect(message).toMatchObject({
      channel: 'local',
      text: 'hello <b>there</b>',
      from: { id: a.id, name: 'Loud' },
    });
    await sa.waitFor('chat');
    await sleep(80);
    expect(chats(sc)).toEqual([]);
    for (const socket of [sa, sb, sc]) await socket.close();
  });
  it('delivers, stores, and pages private messages', async () => {
    const [a, b, c] = [await h.player('Pen'), await h.player('Pal'), await h.player('Snoop')];
    const [sa, sb] = [await a.join(), await b.join()];
    sa.send({ t: 'chat', channel: 'dm', to: b.id, text: 'psst' });
    await sb.waitFor('chat', (m) => m.message.channel === 'dm');
    await sb.close();
    sa.send({ t: 'chat', channel: 'dm', to: b.id, text: 'while you were out' });
    await sa.waitFor('chat', (m) => m.message.text === 'while you were out');
    const history = (await b.get(`/api/messages/dm/${a.id}`)).body;
    expect(history.map((m: { text: string }) => m.text)).toEqual(['psst', 'while you were out']);
    const older = (await b.get(`/api/messages/dm/${a.id}?before=${history[1].id}`)).body;
    expect(older).toHaveLength(1);
    expect((await c.get(`/api/messages/dm/${a.id}`)).body).toEqual([]);
    const notes = await until(async () => {
      const list = (await b.get('/api/notifications')).body;
      return list.length > 0 ? list : null;
    }, 'offline notification');
    expect(notes[0].kind).toBe('message');
    await sa.close();
  });
  it('honours the recipient’s message settings', async () => {
    const [a, b] = [await h.player('Chatty'), await h.player('Reserved')];
    const { privacy } = await b.me();
    await b.put('/api/me/privacy', { ...privacy, directMessages: 'friends' });
    const sa = await a.join();
    sa.send({ t: 'chat', channel: 'dm', to: b.id, text: 'hi' });
    await sa.waitFor('chat-error');
    await befriend(a, b);
    sa.send({ t: 'chat', channel: 'dm', to: b.id, text: 'hi friend' });
    await sa.waitFor('chat');
    await sa.close();
  });
  it('stops spam and repeated lines', async () => {
    const strict = await startHarness({ RATE_LIMIT_SCALE: '1' });
    try {
      const socket = await (await strict.player('Spammer')).join();
      for (let i = 0; i < 3; i += 1) socket.send({ t: 'chat', channel: 'local', text: 'buy now' });
      expect((await socket.waitFor('chat-error')).reason).toContain('already');
      for (let i = 0; i < 6; i += 1)
        socket.send({ t: 'chat', channel: 'local', text: `line ${i}` });
      await socket.waitFor('chat-error', (message) => message.reason.includes('Slow'));
      expect(socket.of('chat').length).toBeLessThanOrEqual(5);
    } finally {
      await strict.close();
    }
  });
});

describe('blocking', () => {
  it('cuts off chat, messages, requests, visibility, and profiles both ways', async () => {
    const [a, b] = [await h.player('Blocker'), await h.player('Pest')];
    await befriend(a, b);
    const [sa, sb] = [await a.join(), await b.join()];
    await until(() => sa.snapshot?.entities.some(({ id }) => id < LOOSE_BALLS), 'see each other');
    expect((await a.post('/api/blocks', { id: b.id })).status).toBe(200);
    await sb.waitFor('player-leave', (message) => message.id === a.id);
    // Balls lie about whoever is there.
    await until(() => sa.snapshot?.entities.every(({ id }) => id >= LOOSE_BALLS), 'vanish');
    sb.send({ t: 'chat', channel: 'local', text: 'can you hear me' });
    await sb.waitFor('chat');
    sb.send({ t: 'chat', channel: 'dm', to: a.id, text: 'hey' });
    expect((await sb.waitFor('chat-error')).reason).not.toContain('block');
    expect((await b.post('/api/friends', { id: a.id })).status).toBe(403);
    expect((await b.get(`/api/players/${a.id}`)).status).toBe(404);
    expect((await a.get(`/api/players/${b.id}`)).body.relationship).toBe('blocked');
    expect((await a.get('/api/friends')).body).toMatchObject({
      friends: [],
      blocked: [{ id: b.id }],
    });
    await sleep(80);
    expect(chats(sa)).toEqual([]);
    await a.del(`/api/blocks/${b.id}`);
    await sa.waitFor(
      'player-join',
      (message) => message.player.id === b.id && sa.of('player-leave').length > 0,
    );
    sb.send({ t: 'chat', channel: 'local', text: 'sorry' });
    await sa.waitFor('chat', (message) => message.message.text === 'sorry');
    await sa.close();
    await sb.close();
  });
});

describe('groups', () => {
  it('invite, chat, hand over ownership, and close', async () => {
    const [a, b, c] = [await h.player('Lead'), await h.player('Mate'), await h.player('Outsider')];
    await befriend(a, b);
    const [sa, sb] = [await a.join(), await b.join('cedar')];
    expect((await a.post('/api/group/invites', { id: b.id })).status).toBe(400);
    expect((await a.post('/api/group', { name: 'Night Owls' })).status).toBe(201);
    expect((await a.post('/api/group', { name: 'Second One' })).status).toBe(400);
    expect((await a.post('/api/group/invites', { id: c.id })).status).toBe(403);
    expect((await a.post('/api/group/invites', { id: b.id })).status).toBe(200);
    const [invite] = (await b.get('/api/group')).body.invites;
    expect(invite).toMatchObject({ name: 'Night Owls', from: 'Lead' });
    expect((await c.post(`/api/group/invites/${invite.id}/accept`)).status).toBe(404);
    await b.post(`/api/group/invites/${invite.id}/accept`);
    sa.send({ t: 'chat', channel: 'group', text: 'across worlds' });
    await sb.waitFor('chat', (message) => message.message.channel === 'group');
    expect((await c.get(`/api/messages/group/${invite.id}`)).status).toBe(403);
    expect((await b.get(`/api/messages/group/${invite.id}`)).body).toHaveLength(1);
    expect((await b.del(`/api/group/members/${a.id}`)).status).toBe(403);
    await a.del('/api/group');
    expect((await b.get('/api/group')).body.group.owner).toBe(b.id);
    await b.del('/api/group');
    expect(await h.database.query('SELECT 1 FROM groups WHERE id = $1', [invite.id])).toHaveLength(
      0,
    );
    await sa.close();
    await sb.close();
  });
});

describe('groups under pressure', () => {
  it('outlive their owner', async () => {
    const [owner, mate] = [await h.player('Founder'), await h.player('Heir')];
    await befriend(owner, mate);
    await owner.post('/api/group', { name: 'Long Runners' });
    await owner.post('/api/group/invites', { id: mate.id });
    const [invite] = (await mate.get('/api/group')).body.invites;
    await mate.post(`/api/group/invites/${invite.id}/accept`);
    expect(
      (await owner.post('/api/me/delete', { password: 'not-the-password-9', confirm: 'DELETE' }))
        .status,
    ).toBe(403);
    expect((await owner.get('/api/group')).body.group.owner).toBe(owner.id);
    expect(
      (await owner.post('/api/me/delete', { password: PASSWORD, confirm: 'DELETE' })).status,
    ).toBe(200);
    expect((await mate.get('/api/group')).body.group).toMatchObject({ owner: mate.id });
  });

  it('allow one each, even when two are asked for at once', async () => {
    const player = await h.player('Twofold');
    const replies = await Promise.all(
      ['One Club', 'Other Club'].map((name) => player.post('/api/group', { name })),
    );
    expect(replies.map(({ status }) => status).sort()).toEqual([201, 400]);
  });
});

describe('voice signaling', () => {
  const offer = { type: 'offer' as const, sdp: 'v=0 test' };

  it('pairs opted-in neighbours, relays signals, and stops when they part', async () => {
    const [a, b] = [await h.player('Voice A'), await h.player('Voice B')];
    const [sa, sb] = [await a.join(), await b.join()];
    sa.send({ t: 'rtc', to: b.id, signal: offer });
    sa.send({ t: 'voice', enabled: true, mic: true });
    await sleep(700);
    expect(sa.of('voice-peers').flatMap((message) => message.peers)).toEqual([]);
    sb.send({ t: 'voice', enabled: true, mic: true });
    const [pa, pb] = await Promise.all([
      sa.waitFor('voice-peers', (message) => message.peers.length === 1),
      sb.waitFor('voice-peers', (message) => message.peers.length === 1),
    ]);
    expect(pa.peers[0].id).toBe(b.id);
    expect(pa.peers[0].initiator).not.toBe(pb.peers[0].initiator);
    sa.send({ t: 'rtc', to: b.id, signal: offer });
    expect(await sb.waitFor('rtc')).toEqual({ t: 'rtc', from: a.id, signal: offer });
    expect(sb.of('rtc')).toHaveLength(1);
    sim().place(b.id, 'kennesaw', onGround('kennesaw', 32, -100));
    await sa.waitFor(
      'voice-peers',
      (message) => message.peers.length === 0 && sa.of('voice-peers').length > 1,
    );
    sa.send({ t: 'rtc', to: b.id, signal: offer });
    await sleep(80);
    expect(sb.of('rtc')).toHaveLength(1);
    await sa.close();
    await sb.close();
  });
  it('respects blocks, mutes, and friends-only voice', async () => {
    const [a, b] = [await h.player('Voice C'), await h.player('Voice D')];
    const { privacy } = await a.me();
    await a.put('/api/me/privacy', { ...privacy, voice: 'friends' });
    const [sa, sb] = [await a.join(), await b.join()];
    sa.send({ t: 'voice', enabled: true, mic: true });
    sb.send({ t: 'voice', enabled: true, mic: true });
    await sleep(700);
    expect(sb.of('voice-peers').flatMap((message) => message.peers)).toEqual([]);
    await befriend(a, b);
    await sb.waitFor('voice-peers', (message) => message.peers.length === 1);
    await a.post('/api/blocks', { id: b.id });
    await until(() => {
      const last = sb.of('voice-peers').pop();
      return last && last.peers.length === 0;
    }, 'voice cut');
    await sa.close();
    await sb.close();
  });
  it('lets people listen without a microphone, but not pair up in silence', async () => {
    const [a, b] = [await h.player('Voice E'), await h.player('Voice F')];
    const [sa, sb] = [await a.join(), await b.join()];
    sa.send({ t: 'voice', enabled: true, mic: false });
    sb.send({ t: 'voice', enabled: true, mic: false });
    await sleep(700);
    expect(sb.of('voice-peers').flatMap((message) => message.peers)).toEqual([]);
    sa.send({ t: 'voice', enabled: true, mic: true });
    const [pa, pb] = await Promise.all([
      sa.waitFor('voice-peers', (message) => message.peers.length === 1),
      sb.waitFor('voice-peers', (message) => message.peers.length === 1),
    ]);
    expect([pa.peers[0].mic, pb.peers[0].mic]).toEqual([false, true]);
    // The other side hears about a microphone that came later, without a new pairing.
    sb.send({ t: 'voice', enabled: true, mic: true });
    const later = await sa.waitFor('voice-peers', (message) => message.peers[0]?.mic === true);
    expect(later.peers[0]).toEqual({ ...pa.peers[0], mic: true });
    await sa.close();
    await sb.close();
  });

  it('starts a new call when someone comes straight back', async () => {
    const [a, b] = [await h.player('Voice G'), await h.player('Voice H')];
    const [sa, sb] = [await a.join(), await b.join()];
    for (const socket of [sa, sb]) socket.send({ t: 'voice', enabled: true, mic: true });
    await sa.waitFor('voice-peers', (message) => message.peers.length === 1);
    // Faster than the pairing timer: the server must not take the new page for the old one.
    const again = await b.join();
    again.send({ t: 'voice', enabled: true, mic: true });
    await again.waitFor('voice-peers', (message) => message.peers.length === 1);
    expect(sa.of('voice-peers').map((message) => message.peers.length)).toEqual([1, 0, 1]);
    await sa.close();
    await sb.close();
    await again.close();
  });

  it('ignores voice messages that are not exactly right, and drops who keeps sending them', async () => {
    const [a, b] = [await h.player('Voice I'), await h.player('Voice J')];
    const [sa, sb] = [await a.join(), await b.join()];
    sb.send({ t: 'voice', enabled: true, mic: true });
    for (const bad of [
      { t: 'voice', enabled: true },
      { t: 'voice', enabled: 'yes', mic: true },
      { t: 'voice', enabled: true, mic: true, peers: [b.id] },
    ])
      sa.send(bad as never);
    // Claiming a microphone while leaving changes nothing for the others.
    sa.send({ t: 'voice', enabled: false, mic: true });
    await sleep(700);
    expect(sb.of('voice-peers').flatMap((message) => message.peers)).toEqual([]);
    for (let i = 0; i < 25; i += 1) sa.send({ t: 'voice', enabled: true } as never);
    expect(await sa.closed()).toBe(1008);
    await sb.close();
  });

  it('tells a player that a moderator muted them', async () => {
    const [a, b] = [await h.player('Voice M'), await h.player('Voice N')];
    const moderator = await h.player('Quiet Keeper');
    await h.app.moderation.setRole(null, moderator.id, 'moderator');
    const [sa, sb] = [await a.join(), await b.join()];
    for (const socket of [sa, sb]) socket.send({ t: 'voice', enabled: true, mic: true });
    await sa.waitFor('voice-peers', (message) => message.peers.length === 1);
    await moderator.post(`/api/admin/users/${a.id}/restrict`, {
      action: 'mute',
      minutes: 10,
      reason: 'shouting',
    });
    const message = await sa.waitFor('voice-peers', (last) => last.restricted);
    expect(message.peers).toEqual([]);
    await until(() => sb.of('voice-peers').at(-1)?.peers.length === 0, 'voice cut');
    await sa.close();
    await sb.close();
  });

  it('issues expiring TURN credentials and never the shared secret', () => {
    const secret = 'a-very-long-turn-shared-secret';
    const config = loadConfig({
      STUN_URLS: 'stun:s.example',
      TURN_URLS: 'turn:t.example',
      TURN_SECRET: secret,
    });
    const { iceServers: servers } = iceServers(config, 'user-1', 1_000_000);
    expect(servers).toHaveLength(2);
    expect(servers[1].username).toBe('4600:user-1');
    expect(JSON.stringify(servers)).not.toContain(secret);
    expect(iceServers(config, 'user-1').relayOnly).toBe(false);
  });

  it('keeps players from seeing addresses only when there is a relay to do it with', () => {
    expect(() => loadConfig({ VOICE_RELAY_ONLY: 'true' })).toThrow(/nobody could hear/);
    const relay = { TURN_URLS: 'turn:t.example', TURN_SECRET: 'a-very-long-turn-shared-secret' };
    const config = loadConfig({ ...relay, VOICE_RELAY_ONLY: 'true' });
    expect(iceServers(config, 'user-1').relayOnly).toBe(true);
    expect(() => loadConfig({ TLS_CERT: 'only-half.crt' })).toThrow(/go together/);
  });
});
