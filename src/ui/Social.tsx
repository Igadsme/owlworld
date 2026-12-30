import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ACHIEVEMENTS } from '../../shared/activities/quests';
import { distance2d } from '../../shared/core/math';
import { REPORT_REASONS, type PlayerProfile } from '../../shared/protocol/api';
import { del, get, post } from '../net/api';
import { getClient } from '../game/client/GameClient';
import { refreshSocial } from '../game/session';
import { useGameStore } from '../state/store';
import { openChat } from './Chat';
import { useTicker } from './moment';
import {
  Button,
  ConfirmButton,
  Dialog,
  Empty,
  Field,
  FormError,
  Slider,
  Tabs,
  useSubmit,
} from './kit';

type Tab = 'nearby' | 'friends' | 'group' | 'inbox';

function Nearby() {
  useTicker(600);
  const { roster, speakers, mutedPlayers, openPanel } = useGameStore();
  const client = getClient();
  const people = Object.values(roster)
    .map((player) => {
      const remote = client?.remotes.get(player.id);
      const at =
        remote && client?.isPresent(remote) ? remote.motion.sample(client.remoteTime) : null;
      return {
        player,
        distance:
          at && client ? distance2d(at.x, at.z, client.position[0], client.position[2]) : null,
      };
    })
    .sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
  if (people.length === 0) return <Empty>You have the campus to yourself for now.</Empty>;
  return (
    <ul className="people-list">
      {people.map(({ player, distance }) => (
        <li key={player.id}>
          <div>
            <strong>{player.name}</strong>
            <span>
              {distance === null
                ? 'Elsewhere on campus'
                : `${Math.max(1, Math.round(distance))} m away`}
              {speakers[player.id] ? ', talking' : ''}
              {mutedPlayers[player.id] ? ', muted' : ''}
              {player.staff ? ', staff' : ''}
            </span>
          </div>
          <Button onClick={() => openPanel('profile', player)}>View</Button>
        </li>
      ))}
    </ul>
  );
}

function Friends() {
  const { friends, openPanel } = useGameStore();
  const submit = useSubmit('queue');
  if (!friends) return <Empty>Loading your friends…</Empty>;
  const act = (work: () => Promise<unknown>): void =>
    void submit.run(async () => {
      await work();
      await refreshSocial('friends');
    });
  return (
    <>
      <FormError>{submit.error}</FormError>
      {friends.incoming.length > 0 && (
        <section>
          <h3>Requests</h3>
          <ul className="people-list">
            {friends.incoming.map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <span className="row">
                  <Button
                    kind="primary"
                    onClick={() => act(() => post(`/api/friends/${person.id}/accept`))}
                  >
                    Accept
                  </Button>
                  <Button kind="quiet" onClick={() => act(() => del(`/api/friends/${person.id}`))}>
                    Decline
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>Friends</h3>
        {friends.friends.length === 0 && (
          <Empty>Meet someone on campus, open their profile, and add them.</Empty>
        )}
        <ul className="people-list">
          {friends.friends.map((friend) => (
            <li key={friend.id}>
              <div>
                <strong>{friend.name}</strong>
                <span>
                  {friend.online ? `Online${friend.world ? ` on ${friend.world}` : ''}` : 'Away'}
                </span>
              </div>
              <span className="row">
                <Button onClick={() => openChat({ kind: 'dm', id: friend.id, name: friend.name })}>
                  Message
                </Button>
                <Button kind="quiet" onClick={() => openPanel('profile', friend)}>
                  View
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </section>
      {friends.outgoing.length > 0 && (
        <section>
          <h3>Sent</h3>
          <ul className="people-list">
            {friends.outgoing.map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <Button kind="quiet" onClick={() => act(() => del(`/api/friends/${person.id}`))}>
                  Cancel request
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {friends.blocked.length > 0 && (
        <section>
          <h3>Blocked</h3>
          <ul className="people-list">
            {friends.blocked.map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <Button kind="quiet" onClick={() => act(() => del(`/api/blocks/${person.id}`))}>
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Group() {
  const { groups, friends, me } = useGameStore();
  const submit = useSubmit('queue');
  const act = (work: () => Promise<unknown>): void =>
    void submit.run(async () => {
      await work();
      await refreshSocial('groups');
    });
  if (!groups) return <Empty>Loading your group…</Empty>;
  const { group } = groups;
  const create = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    act(() => post('/api/group', { name }));
  };
  const members = new Set(group?.members.map((member) => member.id));
  return (
    <>
      <FormError>{submit.error}</FormError>
      {groups.invites.length > 0 && (
        <section>
          <h3>Invitations</h3>
          <ul className="people-list">
            {groups.invites.map((invite) => (
              <li key={invite.id}>
                <div>
                  <strong>{invite.name}</strong>
                  <span>from {invite.from}</span>
                </div>
                <span className="row">
                  <Button
                    kind="primary"
                    onClick={() => act(() => post(`/api/group/invites/${invite.id}/accept`))}
                  >
                    Join
                  </Button>
                  <Button
                    kind="quiet"
                    onClick={() => act(() => del(`/api/group/invites/${invite.id}`))}
                  >
                    Decline
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!group && (
        <form onSubmit={create} noValidate>
          <Field
            label="Group name"
            name="name"
            maxLength={20}
            required
            error={submit.fields.name}
            hint="A group shares a private chat anywhere on campus."
          />
          <Button kind="primary" type="submit" busy={submit.busy}>
            Start a group
          </Button>
        </form>
      )}
      {group && (
        <section>
          <h3>{group.name}</h3>
          <ul className="people-list">
            {group.members.map((member) => (
              <li key={member.id}>
                <div>
                  <strong>{member.name}</strong>
                  <span>
                    {member.online ? 'Online' : 'Away'}
                    {member.id === group.owner ? ', started the group' : ''}
                  </span>
                </div>
                {group.owner === me?.id && member.id !== me.id && (
                  <ConfirmButton
                    label="Remove"
                    confirm={`Remove ${member.name}?`}
                    onConfirm={() => act(() => del(`/api/group/members/${member.id}`))}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="row">
            <Button kind="primary" onClick={() => openChat({ kind: 'group' })}>
              Open group chat
            </Button>
            <ConfirmButton
              label="Leave group"
              confirm="Leave this group?"
              onConfirm={() => act(() => del('/api/group'))}
            />
          </div>
          <h3>Invite friends</h3>
          <ul className="people-list">
            {friends?.friends
              .filter((friend) => !members.has(friend.id))
              .map((friend) => (
                <li key={friend.id}>
                  <strong>{friend.name}</strong>
                  <Button
                    onClick={() =>
                      void submit.run(async () => {
                        await post('/api/group/invites', { id: friend.id });
                        useGameStore.getState().toast('social', 'Invitation sent', friend.name);
                      })
                    }
                  >
                    Invite
                  </Button>
                </li>
              ))}
          </ul>
          {friends?.friends.every((friend) => members.has(friend.id)) && (
            <Empty>No one left to invite.</Empty>
          )}
        </section>
      )}
    </>
  );
}

function Inbox() {
  const { notifications, set } = useGameStore();
  useEffect(() => {
    if (!notifications.some((item) => !item.read)) return;
    void post('/api/notifications/read')
      .then(() =>
        set({
          notifications: useGameStore
            .getState()
            .notifications.map((item) => ({ ...item, read: true })),
        }),
      )
      .catch(() => undefined);
  }, [notifications, set]);
  if (notifications.length === 0) return <Empty>No news yet.</Empty>;
  return (
    <ul className="people-list">
      {notifications.map((item) => (
        <li key={item.id}>
          <div>
            <strong>{item.text}</strong>
            <span>
              {new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Social({ onClose }: { onClose: () => void }) {
  const { online, friends, groups, notifications } = useGameStore();
  const [tab, setTab] = useState<Tab>('nearby');
  useEffect(() => void refreshSocial('all'), []);
  if (!online)
    return (
      <Dialog title="People" size="small" onClose={onClose}>
        <p className="lead">
          You are playing solo, so there is nobody to add yet. Sign in from the main menu to join a
          shared campus.
        </p>
        <Button kind="primary" data-autofocus onClick={onClose}>
          Done
        </Button>
      </Dialog>
    );
  return (
    <Dialog title="People" onClose={onClose}>
      <Tabs
        label="People"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'nearby', label: 'On campus' },
          { id: 'friends', label: 'Friends', count: friends?.incoming.length ?? 0 },
          { id: 'group', label: 'Group', count: groups?.invites.length ?? 0 },
          { id: 'inbox', label: 'Inbox', count: notifications.filter((item) => !item.read).length },
        ]}
      >
        {tab === 'nearby' && <Nearby />}
        {tab === 'friends' && <Friends />}
        {tab === 'group' && <Group />}
        {tab === 'inbox' && <Inbox />}
      </Tabs>
    </Dialog>
  );
}

export function Profile({ onClose }: { onClose: () => void }) {
  const { subject, roster, mutedPlayers, playerVolumes, set, toast, openPanel } = useGameStore();
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const submit = useSubmit('queue');
  const { run } = submit;
  const id = subject?.id ?? '';
  const load = useCallback(
    () => run(async () => setProfile(await get<PlayerProfile>(`/api/players/${id}`))),
    [run, id],
  );
  useEffect(() => void load(), [load]);
  if (!subject) return null;
  const act = (work: () => Promise<unknown>, done?: string): void =>
    void submit
      .run(async () => {
        await work();
        await refreshSocial('friends');
      })
      .then((ok) => {
        if (!ok) return;
        if (done) toast('social', done);
        void load();
      });
  const muted = Boolean(mutedPlayers[id]);
  const relation = profile?.relationship;
  return (
    <Dialog title={profile?.name ?? subject.name} onClose={onClose}>
      {!profile && !submit.error && <Empty>Looking them up…</Empty>}
      <FormError>{submit.error}</FormError>
      {profile && (
        <>
          <p className="profile-line">
            Level {profile.level}
            {profile.guest && <span className="tag">Visitor</span>}
            {profile.staff && <span className="tag">Staff</span>}
            <span>{profile.online ? 'Online now' : 'Away'}</span>
          </p>
          {roster[id] && roster[id].name !== profile.name && (
            <p className="field-hint">Playing as {roster[id].name}</p>
          )}
          <p className="profile-bio">{profile.bio || 'No bio yet.'}</p>
          {profile.achievements.length > 0 && (
            <ul className="tag-list" aria-label="Achievements">
              {profile.achievements.map((key) => (
                <li key={key} className="tag">
                  {ACHIEVEMENTS.find((achievement) => achievement.id === key)?.name ?? key}
                </li>
              ))}
            </ul>
          )}
          {relation !== 'self' && (
            <>
              <div className="row">
                {relation === 'none' && (
                  <Button
                    kind="primary"
                    icon="plus"
                    onClick={() => act(() => post('/api/friends', { id }), 'Friend request sent')}
                  >
                    Add friend
                  </Button>
                )}
                {relation === 'incoming' && (
                  <Button
                    kind="primary"
                    onClick={() =>
                      act(() => post(`/api/friends/${id}/accept`), 'You are friends now')
                    }
                  >
                    Accept friend request
                  </Button>
                )}
                {relation === 'outgoing' && (
                  <Button onClick={() => act(() => del(`/api/friends/${id}`))}>
                    Cancel friend request
                  </Button>
                )}
                {relation === 'friends' && (
                  <ConfirmButton
                    label="Remove friend"
                    confirm={`Remove ${profile.name}?`}
                    onConfirm={() => act(() => del(`/api/friends/${id}`))}
                  />
                )}
                {relation !== 'blocked' && (
                  <Button onClick={() => openChat({ kind: 'dm', id, name: profile.name })}>
                    Message
                  </Button>
                )}
              </div>
              {relation !== 'blocked' && (
                <Slider
                  label="Their voice volume"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={playerVolumes[id] ?? 1}
                  format={(value) => `${Math.round(value * 100)}%`}
                  onChange={(value) => set({ playerVolumes: { ...playerVolumes, [id]: value } })}
                />
              )}
              <div className="row danger-row">
                <Button
                  kind="quiet"
                  aria-pressed={muted}
                  onClick={() => set({ mutedPlayers: { ...mutedPlayers, [id]: !muted } })}
                >
                  {muted ? 'Unmute' : 'Mute'}
                </Button>
                {relation === 'blocked' ? (
                  <Button onClick={() => act(() => del(`/api/blocks/${id}`), 'Unblocked')}>
                    Unblock
                  </Button>
                ) : (
                  <ConfirmButton
                    label="Block"
                    confirm="Block? You will not see or hear each other."
                    onConfirm={() => act(() => post('/api/blocks', { id }), 'Blocked')}
                  />
                )}
                <Button kind="quiet" icon="flag" onClick={() => openPanel('report', subject)}>
                  Report
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </Dialog>
  );
}

const REASONS: Record<(typeof REPORT_REASONS)[number], string> = {
  harassment: 'Harassment or bullying',
  hate: 'Hate speech',
  spam: 'Spam',
  impersonation: 'Pretending to be someone else',
  cheating: 'Cheating',
  other: 'Something else',
};

export function Report({ onClose }: { onClose: () => void }) {
  const { subject, toast } = useGameStore();
  const submit = useSubmit();
  if (!subject) return null;
  return (
    <Dialog title={`Report ${subject.name}`} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void submit
            .run(() =>
              post('/api/reports', {
                target: subject.id,
                reason: data.get('reason'),
                details: data.get('details'),
              }),
            )
            .then((ok) => {
              if (!ok) return;
              toast(
                'info',
                'Report sent',
                'A moderator will take a look. Blocking works right away if you need it.',
              );
              onClose();
            });
        }}
      >
        <fieldset className="choice">
          <legend>What happened?</legend>
          {REPORT_REASONS.map((reason, i) => (
            <label key={reason} className="radio">
              <input
                type="radio"
                name="reason"
                value={reason}
                defaultChecked={i === 0}
                data-autofocus={i === 0 || undefined}
              />{' '}
              {REASONS[reason]}
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="report-details">Anything that would help us understand</label>
          <textarea id="report-details" name="details" rows={4} maxLength={1000} />
          <p className="field-hint">
            Their recent public chat is attached automatically. Private messages and voice are not.
          </p>
        </div>
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" busy={submit.busy}>
          Send report
        </Button>
      </form>
    </Dialog>
  );
}
