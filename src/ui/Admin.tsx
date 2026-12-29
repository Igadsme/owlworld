import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type {
  AdminOverview,
  AdminReport,
  AdminUser,
  AuditEntry,
  Role,
} from '../../shared/protocol/api';
import { get, post } from '../net/api';
import { useGameStore } from '../state/store';
import { Icon } from './icons';
import {
  Button,
  ConfirmButton,
  Dialog,
  Empty,
  Field,
  FormError,
  Tabs,
  useSubmit,
  type Submission,
} from './kit';

type Tab = 'overview' | 'reports' | 'players' | 'audit';
const when = (iso: string): string =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Loads a list and keeps the last good copy while refreshing. */
function useList<T>(path: string, submit: Submission): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null);
  const { run } = submit;
  const load = useCallback(() => void run(async () => setData(await get<T>(path))), [run, path]);
  useEffect(load, [load]);
  return [data, load];
}

function Overview() {
  const submit = useSubmit();
  const [data, load] = useList<AdminOverview>('/api/admin/overview', submit);
  useEffect(() => {
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, [load]);
  if (!data) return submit.error ? <FormError>{submit.error}</FormError> : <Empty>Loading…</Empty>;
  const hours = Math.floor(data.uptimeSeconds / 3600);
  return (
    <>
      <FormError>{submit.error}</FormError>
      <dl className="stats">
        {[
          ['Database', data.database === 'ok' ? 'Healthy' : 'Down'],
          ['Accounts', data.users],
          ['Open reports', data.openReports],
          ['Up for', hours > 0 ? `${hours} h` : `${Math.floor(data.uptimeSeconds / 60)} min`],
          ['Memory', `${data.memoryMb} MB`],
          ['CPU', `${data.cpuPercent}%`],
          ['Out', `${(data.traffic.sentPerSecond / 1024).toFixed(1)} KB/s`],
          ['Rejected messages', data.traffic.rejected],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3>Campuses</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Players</th>
            <th scope="col">Tick</th>
            <th scope="col">Slowest tick</th>
          </tr>
        </thead>
        <tbody>
          {data.worlds.map((world) => (
            <tr key={world.id}>
              <th scope="row">{world.name}</th>
              <td>
                {world.players} of {world.capacity}
              </td>
              <td>{world.tickMs} ms</td>
              <td>{world.tickMaxMs} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Playing now</h3>
      {data.sessions.length === 0 ? (
        <Empty>Nobody is on campus.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Character</th>
              <th scope="col">Campus</th>
              <th scope="col">Zone</th>
              <th scope="col">Since</th>
              <th scope="col">Voice</th>
            </tr>
          </thead>
          <tbody>
            {data.sessions.map((session) => (
              <tr key={session.id}>
                <th scope="row">{session.name}</th>
                <td>{session.world}</td>
                <td>{session.zone}</td>
                <td>{when(session.since)}</td>
                <td>{session.voice ? 'On' : 'Off'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Recent errors</h3>
      {data.errors.length === 0 ? (
        <Empty>None since the server started.</Empty>
      ) : (
        <ul className="people-list">
          {data.errors.map((error) => (
            <li key={`${error.at}${error.message}`}>
              <div>
                <strong>{error.message}</strong>
                <span>
                  {error.where}, {when(error.at)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RestrictForm({
  user,
  onDone,
}: {
  user: { id: string; name: string };
  onDone: () => void;
}) {
  const submit = useSubmit();
  return (
    <Dialog title={`Restrict ${user.name}`} size="small" onClose={onDone}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void submit
            .run(() =>
              post(`/api/admin/users/${user.id}/restrict`, {
                action: data.get('action'),
                minutes: Number(data.get('minutes')),
                reason: data.get('reason'),
              }),
            )
            .then((ok) => ok && onDone());
        }}
      >
        <div className="field">
          <label htmlFor="restrict-action">Action</label>
          <select id="restrict-action" name="action" data-autofocus>
            <option value="mute">Mute chat and voice</option>
            <option value="suspend">Suspend</option>
            <option value="ban">Ban for good</option>
            <option value="lift">Lift restrictions</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="restrict-minutes">For how long</label>
          <select id="restrict-minutes" name="minutes" defaultValue="1440">
            <option value="60">One hour</option>
            <option value="1440">One day</option>
            <option value="10080">One week</option>
            <option value="43200">30 days</option>
          </select>
        </div>
        <Field
          label="Reason"
          name="reason"
          maxLength={500}
          error={submit.fields.reason}
          hint="The player and the audit log both see this."
        />
        <FormError>{submit.error}</FormError>
        <Button kind="danger" type="submit" busy={submit.busy}>
          Apply
        </Button>
      </form>
    </Dialog>
  );
}

function Reports() {
  const [status, setStatus] = useState<AdminReport['status']>('open');
  const [restricting, setRestricting] = useState<{ id: string; name: string } | null>(null);
  const list = useSubmit();
  const act = useSubmit('queue');
  const [reports, reload] = useList<AdminReport[]>(`/api/admin/reports?status=${status}`, list);
  const resolve = (id: string, outcome: 'actioned' | 'dismissed'): void =>
    void act
      .run(() => post(`/api/admin/reports/${id}`, { status: outcome, note: '' }))
      .then((ok) => ok && reload());
  return (
    <>
      <label className="inline-check">
        Show
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as AdminReport['status'])}
        >
          <option value="open">Open</option>
          <option value="actioned">Acted on</option>
          <option value="dismissed">Dismissed</option>
        </select>
      </label>
      <FormError>{list.error ?? act.error}</FormError>
      {reports?.length === 0 && <Empty>Nothing here.</Empty>}
      <ul className="report-list">
        {reports?.map((report) => (
          <li key={report.id}>
            <header>
              <strong>{report.target.name}</strong>
              <span className="tag">{report.reason}</span>
              <span>
                from {report.reporter?.name ?? 'a deleted account'}, {when(report.createdAt)}
              </span>
            </header>
            {report.details && <p>{report.details}</p>}
            {report.evidence.length > 0 && (
              <details>
                <summary>Recent public chat</summary>
                <ul>
                  {report.evidence.map((line) => (
                    <li key={`${line.at}${line.text}`}>{line.text}</li>
                  ))}
                </ul>
              </details>
            )}
            {report.status === 'open' && (
              <div className="row">
                <Button onClick={() => setRestricting(report.target)}>Restrict</Button>
                <Button kind="primary" onClick={() => resolve(report.id, 'actioned')}>
                  Mark as handled
                </Button>
                <Button kind="quiet" onClick={() => resolve(report.id, 'dismissed')}>
                  Dismiss
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {restricting && <RestrictForm user={restricting} onDone={() => setRestricting(null)} />}
    </>
  );
}

function Players() {
  const admin = useGameStore((state) => state.me?.role === 'admin');
  const self = useGameStore((state) => state.me?.id);
  const [query, setQuery] = useState('');
  const [restricting, setRestricting] = useState<{ id: string; name: string } | null>(null);
  const list = useSubmit();
  const act = useSubmit('queue');
  const [users, reload] = useList<AdminUser[]>(
    `/api/admin/users?q=${encodeURIComponent(query)}`,
    list,
  );
  const search = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('q');
    setQuery(typeof text === 'string' ? text : '');
  };
  const run = (work: () => Promise<unknown>): void =>
    void act.run(work).then((ok) => ok && reload());
  return (
    <>
      <form className="row" role="search" onSubmit={search}>
        <Field label="Username or email" name="q" type="search" />
        <Button type="submit">Search</Button>
      </form>
      <FormError>{list.error ?? act.error}</FormError>
      <table>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Status</th>
            <th scope="col">Last seen</th>
            <th scope="col">Role</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users?.map((user) => (
            <tr key={user.id}>
              <th scope="row">
                {user.username}
                <span>{user.guest ? 'Visitor' : user.email}</span>
              </th>
              <td>
                {user.status === 'banned'
                  ? 'Banned'
                  : user.status === 'suspended'
                    ? `Suspended until ${user.suspendedUntil ? when(user.suspendedUntil) : 'further notice'}`
                    : user.mutedUntil
                      ? 'Muted'
                      : user.online
                        ? 'Online'
                        : 'Active'}
                {user.openReports > 0 && <span className="count">{user.openReports}</span>}
              </td>
              <td>{when(user.lastSeenAt)}</td>
              <td>
                {admin && user.id !== self && !user.guest ? (
                  <select
                    aria-label={`Role of ${user.username}`}
                    value={user.role}
                    onChange={(event) =>
                      run(() =>
                        post(`/api/admin/users/${user.id}/role`, {
                          role: event.target.value as Role,
                        }),
                      )
                    }
                  >
                    <option value="player">Player</option>
                    <option value="moderator">Moderator</option>
                    <option value="admin">Admin</option>
                  </select>
                ) : (
                  user.role
                )}
              </td>
              <td>
                {user.id !== self && (
                  <span className="row">
                    <Button
                      kind="quiet"
                      onClick={() => setRestricting({ id: user.id, name: user.username })}
                    >
                      Restrict
                    </Button>
                    {user.online && (
                      <ConfirmButton
                        label="Kick"
                        confirm="End this visit?"
                        onConfirm={() => run(() => post(`/api/admin/users/${user.id}/kick`))}
                      />
                    )}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {users?.length === 0 && <Empty>No one matches.</Empty>}
      {restricting && (
        <RestrictForm
          user={restricting}
          onDone={() => {
            setRestricting(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function Audit() {
  const submit = useSubmit();
  const [entries] = useList<AuditEntry[]>('/api/admin/audit', submit);
  if (!entries)
    return submit.error ? <FormError>{submit.error}</FormError> : <Empty>Loading…</Empty>;
  if (entries.length === 0) return <Empty>No moderation has happened yet.</Empty>;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">Who</th>
          <th scope="col">Did</th>
          <th scope="col">To</th>
          <th scope="col">Details</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id}>
            <td>{when(entry.at)}</td>
            <td>{entry.actor}</td>
            <td>{entry.action}</td>
            <td>{entry.target}</td>
            <td>{entry.details}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Staff tools. The server checks the role on every request; hiding this page is only tidiness. */
export function Admin({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <section className="menu-card menu-admin">
      <button type="button" className="back" onClick={onClose}>
        <Icon name="back" size={18} /> Back
      </button>
      <h2>Campus office</h2>
      <Tabs
        label="Office sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Health' },
          { id: 'reports', label: 'Reports' },
          { id: 'players', label: 'Players' },
          { id: 'audit', label: 'Audit log' },
        ]}
      >
        {tab === 'overview' && <Overview />}
        {tab === 'reports' && <Reports />}
        {tab === 'players' && <Players />}
        {tab === 'audit' && <Audit />}
      </Tabs>
    </section>
  );
}
