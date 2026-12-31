import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { MAX_CHARACTERS, PASSWORD_MIN, type WorldSummary } from '../../shared/protocol/api';
import { BETA_NOTICE } from '../../shared/protocol/beta';
import { VERSION } from '../../shared/version';
import {
  DEFAULT_APPEARANCE,
  randomAppearance,
  type Appearance,
} from '../../shared/core/appearance';
import { levelFor } from '../../shared/activities/quests';
import { NAME_MAX, nameProblem } from '../../shared/social/text';
import { del, get, post, put } from '../net/api';
import {
  chooseCharacter,
  enterSolo,
  enterWorld,
  refreshSession,
  saveSoloCharacter,
  signOut,
  soloCharacter,
} from '../game/session';
import { CAMPUS_IDS, campusOf, getCampus } from '../../shared/world/campus';
import type { CampusId } from '../../shared/world/types';
import { isZoneId } from '../../shared/world/zones';
import { readSolo } from '../net/transport';
import { useGameStore, type MenuScreen } from '../state/store';
import { AppearanceEditor } from './AppearanceEditor';
import { Icon, OwlMark } from './icons';
import { Button, ConfirmButton, Field, FormError, useSubmit } from './kit';

const Admin = lazy(() => import('./Admin').then((module) => ({ default: module.Admin })));

const go = (menu: MenuScreen): void => useGameStore.getState().setMenu(menu);

function Card({
  title,
  back = 'home',
  children,
  lead,
}: {
  title: string;
  back?: MenuScreen | null;
  children: ReactNode;
  lead?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Screen changes are announced by moving focus to the new heading.
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="menu-card">
      {back && (
        <button type="button" className="back" onClick={() => go(back)}>
          <Icon name="back" size={18} /> Back
        </button>
      )}
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  );
}

function StudentCard() {
  const me = useGameStore((state) => state.me);
  const characterId = useGameStore((state) => state.characterId);
  if (!me) return null;
  const character = me.characters.find((candidate) => candidate.id === characterId);
  return (
    <div className="student-card">
      <div>
        <strong>{character?.name ?? me.username}</strong>
        <span>
          {me.guest
            ? 'Visitor pass'
            : me.role === 'player'
              ? 'Student'
              : me.role === 'admin'
                ? 'Administrator'
                : 'Moderator'}
        </span>
      </div>
      <dl>
        <div>
          <dt>Level</dt>
          <dd>{levelFor(me.progress.xp)}</dd>
        </div>
        <div>
          <dt>Feathers</dt>
          <dd>{me.progress.feathers}</dd>
        </div>
        <div>
          <dt>Places</dt>
          <dd>{me.progress.places.length}</dd>
        </div>
      </dl>
    </div>
  );
}

const CAMPUS_BLURB = {
  kennesaw: 'The larger campus: the Campus Green, the library, the arena and most halls.',
  marietta: 'Engineering and architecture, in the pines around the Globe.',
};

/** Where to arrive. Anyone who has played before can also pick up where they stopped. */
export function CampusChoice({ last }: { last?: CampusId | null }) {
  const campus = useGameStore((state) => state.campus);
  const resume = last ? getCampus(last).name : null;
  return (
    <fieldset className="campus-choice">
      <legend>Where do you want to start?</legend>
      {resume && (
        <label>
          <input
            type="radio"
            name="campus"
            checked={campus === null}
            onChange={() => useGameStore.setState({ campus: null })}
          />
          <strong>Where I left off</strong>
          <span>{resume}</span>
        </label>
      )}
      {CAMPUS_IDS.map((id, i) => (
        <label key={id}>
          <input
            type="radio"
            name="campus"
            checked={campus === id || (campus === null && !resume && i === 0)}
            onChange={() => useGameStore.setState({ campus: id })}
          />
          <strong>{getCampus(id).name}</strong>
          <span>{CAMPUS_BLURB[id]}</span>
        </label>
      ))}
    </fieldset>
  );
}

function Home() {
  const { me, serverAvailable, guestsAllowed, inviteOnly, openPanel } = useGameStore();
  const solo = readSolo();
  return (
    <section className="menu-card menu-home">
      {serverAvailable && me && (
        <>
          <StudentCard />
          <nav aria-label="Main menu">
            <Button
              kind="primary"
              className="wide"
              onClick={() => go(me.characters.length ? 'worlds' : 'creator')}
            >
              Enter campus
            </Button>
            <Button onClick={() => go('characters')}>Characters</Button>
            <Button onClick={() => openPanel('account')}>
              {me.guest ? 'Save my progress' : 'Account and privacy'}
            </Button>
            <Button onClick={() => openPanel('settings')}>Settings</Button>
            {me.role !== 'player' && <Button onClick={() => go('admin')}>Campus office</Button>}
            <div className="menu-links">
              <button type="button" onClick={enterSolo}>
                Play solo
              </button>
              <button type="button" onClick={() => openPanel('feedback')}>
                Send feedback
              </button>
              <button type="button" onClick={() => go('credits')}>
                Credits
              </button>
              <button type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          </nav>
        </>
      )}
      {serverAvailable && !me && (
        <nav aria-label="Main menu">
          <Button kind="primary" className="wide" onClick={() => go('register')}>
            Create an account
          </Button>
          <Button onClick={() => go('login')}>Log in</Button>
          {inviteOnly && (
            <p className="field-hint">
              This server is a private test. New accounts need an invitation code.
            </p>
          )}
          {guestsAllowed && <Button onClick={() => go('guest')}>Visit as a guest</Button>}
          <Button onClick={() => openPanel('settings')}>Settings</Button>
          <div className="menu-links">
            <button type="button" onClick={enterSolo}>
              Play solo
            </button>
            <button type="button" onClick={() => go('credits')}>
              Credits
            </button>
          </div>
        </nav>
      )}
      {!serverAvailable && (
        <nav aria-label="Main menu">
          {solo && (
            <CampusChoice last={isZoneId(solo.save?.zone) ? campusOf(solo.save.zone) : null} />
          )}
          <Button kind="primary" className="wide" onClick={enterSolo}>
            Enter campus
          </Button>
          <p className="field-hint">
            No multiplayer server answered, so this visit is solo. Progress saves in this browser.
          </p>
          {solo && (
            <Button
              onClick={() => {
                useGameStore.setState({ editing: 'solo' });
                go('creator');
              }}
            >
              Change my look
            </Button>
          )}
          <Button onClick={() => openPanel('settings')}>Settings</Button>
          <div className="menu-links">
            <button type="button" onClick={() => void refreshSession()}>
              Look for the server again
            </button>
            <button type="button" onClick={() => go('credits')}>
              Credits
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

const value = (event: FormEvent<HTMLFormElement>, name: string): string => {
  const entry = new FormData(event.currentTarget).get(name);
  return typeof entry === 'string' ? entry : '';
};

/** After signing in: straight to campus choice, or to the creator for a first character. */
async function afterSignIn(): Promise<void> {
  const me = await refreshSession();
  useGameStore.setState({ editing: 'new' });
  go(me && me.characters.length > 0 ? 'home' : 'creator');
}

function Register() {
  const submit = useSubmit();
  const { inviteOnly, invite } = useGameStore();
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const body = {
      email: value(event, 'email'),
      username: value(event, 'username'),
      password: value(event, 'password'),
      ...(inviteOnly
        ? { invite: value(event, 'invite'), agreed: value(event, 'agreed') === 'on' }
        : {}),
    };
    void submit.run(async () => {
      const { next } = await post<{ next: 'verify' | 'play' }>('/api/auth/register', body);
      if (next === 'play') await afterSignIn();
      else useGameStore.setState({ pendingEmail: body.email, menu: 'check-email' });
    });
  };
  return (
    <Card
      title="Create an account"
      lead="Your characters, progress, and friends follow you to any computer."
    >
      <form onSubmit={onSubmit} noValidate>
        {inviteOnly && (
          <Field
            label="Invitation code"
            name="invite"
            autoComplete="off"
            defaultValue={invite}
            maxLength={40}
            required
            error={submit.fields.invite}
            hint="Twelve letters and digits, from whoever invited you."
          />
        )}
        <Field
          label="Username"
          name="username"
          autoComplete="username"
          maxLength={NAME_MAX}
          required
          error={submit.fields.username}
          hint="Friends find you by this name."
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={submit.fields.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          required
          error={submit.fields.password}
          hint={`At least ${PASSWORD_MIN} characters. A short sentence works well.`}
        />
        {inviteOnly && (
          <fieldset className="choice">
            <legend>Before you take part</legend>
            <ul className="notice-points">
              {BETA_NOTICE.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <label className="radio">
              <input type="checkbox" name="agreed" required /> I have read this and agree
            </label>
            {submit.fields.agreed && (
              <p className="field-error" role="alert">
                {submit.fields.agreed}
              </p>
            )}
          </fieldset>
        )}
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" className="wide" busy={submit.busy}>
          Create account
        </Button>
      </form>
      <p className="menu-links">
        <button type="button" onClick={() => go('login')}>
          I already have an account
        </button>
      </p>
    </Card>
  );
}

function Login() {
  const submit = useSubmit();
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const body = { email: value(event, 'email'), password: value(event, 'password') };
    void submit.run(async () => {
      await post('/api/auth/login', body);
      await afterSignIn();
    });
  };
  return (
    <Card title="Log in">
      <form onSubmit={onSubmit} noValidate>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={submit.fields.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          error={submit.fields.password}
        />
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" className="wide" busy={submit.busy}>
          Log in
        </Button>
      </form>
      <p className="menu-links">
        <button type="button" onClick={() => go('forgot')}>
          Forgot password
        </button>
        <button type="button" onClick={() => go('register')}>
          Create an account
        </button>
      </p>
    </Card>
  );
}

function Guest() {
  const submit = useSubmit();
  return (
    <Card
      title="Visit as a guest"
      lead="Look around with a visitor pass. Add an email later to keep your progress."
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const name = value(event, 'name');
          void submit.run(async () => {
            await post('/api/auth/guest', { name });
            await afterSignIn();
          });
        }}
      >
        <Field
          label="Name"
          name="name"
          autoComplete="nickname"
          maxLength={NAME_MAX}
          required
          error={submit.fields.name ?? submit.fields.username}
        />
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" className="wide" busy={submit.busy}>
          Get a visitor pass
        </Button>
      </form>
    </Card>
  );
}

function CheckEmail() {
  const email = useGameStore((state) => state.pendingEmail);
  return (
    <Card
      title="Check your inbox"
      lead={`If ${email || 'that address'} can be used, a confirmation link is on its way. Open it on this device, then log in.`}
    >
      <Button kind="primary" className="wide" onClick={() => go('login')}>
        Go to log in
      </Button>
    </Card>
  );
}

function Verify() {
  const token = useGameStore((state) => state.linkToken);
  const submit = useSubmit();
  const { run } = submit;
  const [done, setDone] = useState(false);
  useEffect(() => {
    void run(() => post('/api/auth/verify', { token })).then((ok) => {
      if (!ok) return;
      setDone(true);
      void refreshSession();
    });
  }, [run, token]);
  return (
    <Card
      title={
        done ? 'Email confirmed' : submit.error ? 'That link did not work' : 'Confirming your email'
      }
    >
      <FormError>{submit.error}</FormError>
      <Button
        kind="primary"
        className="wide"
        busy={submit.busy}
        onClick={() => go(done ? 'login' : 'home')}
      >
        {done ? 'Log in' : 'Back to the menu'}
      </Button>
    </Card>
  );
}

function Forgot() {
  const submit = useSubmit();
  const [sent, setSent] = useState(false);
  if (sent)
    return (
      <Card
        title="Check your inbox"
        lead="If that address has an account, a reset link is on its way. It works for 30 minutes."
      >
        <Button className="wide" onClick={() => go('login')}>
          Back to log in
        </Button>
      </Card>
    );
  return (
    <Card title="Reset your password" back="login" lead="Enter your email and we will send a link.">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const email = value(event, 'email');
          void submit
            .run(() => post('/api/auth/forgot', { email }))
            .then((ok) => ok && setSent(true));
        }}
      >
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={submit.fields.email}
        />
        <FormError>{submit.error}</FormError>
        <Button kind="primary" type="submit" className="wide" busy={submit.busy}>
          Send reset link
        </Button>
      </form>
    </Card>
  );
}

function Reset() {
  const token = useGameStore((state) => state.linkToken);
  const submit = useSubmit();
  return (
    <Card title="Choose a new password" lead="This signs you out everywhere else.">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const password = value(event, 'password');
          void submit.run(async () => {
            await post('/api/auth/reset', { token, password });
            useGameStore.getState().toast('info', 'Password changed', 'Log in with the new one.');
            go('login');
          });
        }}
      >
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          error={submit.fields.password}
          hint={`At least ${PASSWORD_MIN} characters.`}
        />
        <FormError>{submit.error ?? submit.fields.token ?? null}</FormError>
        <Button kind="primary" type="submit" className="wide" busy={submit.busy}>
          Save password
        </Button>
      </form>
    </Card>
  );
}

function Characters() {
  const { me, characterId } = useGameStore();
  const submit = useSubmit();
  if (!me) return null;
  const edit = (editing: string): void => {
    useGameStore.setState({ editing });
    go('creator');
  };
  return (
    <Card title="Your characters" lead="Progress and backpack are shared between them.">
      <ul className="character-list">
        {me.characters.map((character) => (
          <li key={character.id} className={character.id === characterId ? 'is-chosen' : ''}>
            <button
              type="button"
              className="character-pick"
              aria-pressed={character.id === characterId}
              onClick={() => chooseCharacter(character.id)}
            >
              <LookChip look={character.appearance} />
              <strong>{character.name}</strong>
              {character.id === characterId && <span className="tag">Selected</span>}
            </button>
            <div className="row">
              <Button kind="quiet" onClick={() => edit(character.id)}>
                Edit
              </Button>
              {me.characters.length > 1 && (
                <ConfirmButton
                  label="Delete"
                  confirm={`Delete ${character.name}?`}
                  onConfirm={() =>
                    void submit.run(async () => {
                      await del(`/api/characters/${character.id}`);
                      await refreshSession();
                    })
                  }
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      <FormError>{submit.error}</FormError>
      <div className="stack">
        {me.characters.length < MAX_CHARACTERS && (
          <Button icon="plus" onClick={() => edit('new')}>
            New character
          </Button>
        )}
        {me.characters.length > 0 && (
          <Button kind="primary" className="wide" onClick={() => go('worlds')}>
            Choose a campus
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Tiny stand-in for a portrait: the character's own colours. */
function LookChip({ look }: { look: Appearance }) {
  return (
    <svg className="look-chip" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="var(--sky)" />
      <path d="M5 32c0-7 5-10 11-10s11 3 11 10Z" fill={`var(--cloth-${look.topColor})`} />
      <circle cx="16" cy="14.5" r="6.5" fill={`var(--skin-${look.skin})`} />
      {look.hair !== 'none' && (
        <path
          d="M9 14c0-5.5 3-8 7-8s7 2.5 7 8c-1-3-3-4.5-7-4.5S10 11 9 14Z"
          fill={`var(--hair-${look.hairColor})`}
        />
      )}
    </svg>
  );
}

function Creator() {
  const { me, editing } = useGameStore();
  const solo = editing === 'solo' || !me;
  const existing = me?.characters.find((character) => character.id === editing);
  const [start] = useState(() => {
    if (solo) {
      const saved = soloCharacter();
      return saved.name ? saved : { name: '', appearance: DEFAULT_APPEARANCE };
    }
    if (existing) return existing;
    const first = me && me.characters.length === 0;
    return {
      name: first ? me.username : '',
      appearance: first ? DEFAULT_APPEARANCE : randomAppearance(Math.floor(Math.random() * 1e9)),
    };
  });
  const [name, setName] = useState(start.name);
  const [look, setLook] = useState<Appearance>(start.appearance);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = useSubmit();
  const inventory = solo ? (readSolo()?.inventory ?? {}) : (me?.inventory ?? {});
  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const issue = nameProblem(name);
    setProblem(issue);
    if (issue) return;
    if (solo) {
      const first = readSolo() === null;
      saveSoloCharacter(name.trim(), look);
      go('home');
      if (first) enterSolo();
      return;
    }
    void submit.run(async () => {
      const body = { name, appearance: look };
      const saved = existing
        ? await put<{ id: string }>(`/api/characters/${existing.id}`, body)
        : await post<{ id: string }>('/api/characters', body);
      chooseCharacter(saved.id);
      await refreshSession();
      go('worlds');
    });
  };
  return (
    <section className="menu-card menu-creator">
      <button
        type="button"
        className="back"
        onClick={() => go(me && me.characters.length > 0 && !solo ? 'characters' : 'home')}
      >
        <Icon name="back" size={18} /> Back
      </button>
      <h2>{existing ? `Edit ${existing.name}` : 'Make your character'}</h2>
      <form onSubmit={save} noValidate>
        <AppearanceEditor look={look} onChange={setLook} inventory={inventory}>
          <Field
            label="Character name"
            name="character"
            value={name}
            maxLength={NAME_MAX}
            autoComplete="off"
            data-autofocus
            onChange={(event) => setName(event.target.value)}
            error={problem ?? submit.fields.name}
          />
        </AppearanceEditor>
        <FormError>{submit.error}</FormError>
        <div className="creator-actions">
          <Button kind="primary" type="submit" busy={submit.busy}>
            {solo && !readSolo() ? 'Enter campus' : 'Save character'}
          </Button>
        </div>
      </form>
    </section>
  );
}

function Worlds() {
  const { me, characterId } = useGameStore();
  const [worlds, setWorlds] = useState<WorldSummary[] | null>(null);
  const submit = useSubmit();
  const { run } = submit;
  const load = useCallback(
    () => run(async () => setWorlds(await get<WorldSummary[]>('/api/worlds'))),
    [run],
  );
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(timer);
  }, [load]);
  const character = me?.characters.find((candidate) => candidate.id === characterId);
  return (
    <Card
      title="Choose a campus"
      lead={character ? `${character.name} is ready to go.` : undefined}
    >
      <CampusChoice last={character?.campus} />
      <h3>Pick a crowd</h3>
      <p className="field-hint">
        Every crowd has both campuses. Friends need to pick the same one.
      </p>
      <ul className="world-list" aria-busy={worlds === null}>
        {worlds?.map((world) => {
          const full = world.players >= world.capacity;
          return (
            <li key={world.id}>
              <button type="button" disabled={full} onClick={() => enterWorld(world.id)}>
                <strong>{world.name}</strong>
                <span>
                  {full
                    ? 'Full'
                    : world.players === 0
                      ? 'Quiet right now'
                      : `${world.players} of ${world.capacity} here`}
                </span>
                <span
                  className="meter"
                  style={
                    {
                      '--fill': `${(world.players / world.capacity) * 100}%`,
                    } as React.CSSProperties
                  }
                />
                <Icon name="next" />
              </button>
            </li>
          );
        })}
      </ul>
      {worlds === null && !submit.error && <p className="empty">Asking around…</p>}
      {worlds === null && <FormError>{submit.error}</FormError>}
      <Button kind="quiet" onClick={() => go('characters')}>
        Change character
      </Button>
    </Card>
  );
}

function Credits() {
  return (
    <Card title="Credits">
      <div className="prose">
        <p>
          OwlWorld is an independent game set on the Kennesaw and Marietta campuses of Kennesaw
          State University. The university did not make, endorse, or review it, and none of its
          logos or marks are used.
        </p>
        <p>
          Building outlines, roads, and paths: © OpenStreetMap contributors and Overture Maps
          Foundation, under the Open Database License. Ground heights: U.S. Geological Survey.
          Fronts of buildings are our interpretation, and every room layout is invented.
        </p>
        <p>
          People: MakeHuman, CC0. Furniture and surface photographs: Poly Haven, CC0. Trees: grown
          with ez-tree by Daniel Greenheck, MIT License. Movement: recorded by the CMU Graphics Lab
          Motion Capture Database, created with funding from NSF EIA-0196217, and our own. Sounds:
          CC0 recordings from OpenGameArt and our own.
        </p>
        <p>
          Typefaces: Bricolage Grotesque by Mathieu Triay and Figtree by Erik Kennedy, both under
          the SIL Open Font License. Rendering uses three.js under the MIT License.
        </p>
      </div>
    </Card>
  );
}

const SCREENS: Record<MenuScreen, () => ReactNode> = {
  home: Home,
  login: Login,
  register: Register,
  guest: Guest,
  forgot: Forgot,
  reset: Reset,
  verify: Verify,
  'check-email': CheckEmail,
  characters: Characters,
  creator: Creator,
  worlds: Worlds,
  credits: Credits,
  admin: () => (
    <Suspense fallback={<p className="empty">Opening the office…</p>}>
      <Admin onClose={() => go('home')} />
    </Suspense>
  ),
};

export function Menu() {
  const menu = useGameStore((state) => state.menu);
  const Screen = SCREENS[menu];
  const wide = menu === 'creator' || menu === 'admin';
  return (
    <main className={`menu ${wide ? 'menu-wide' : ''}`}>
      <div className="menu-panel">
        {!wide && (
          <header className="brand">
            <OwlMark size={54} />
            <h1>OwlWorld</h1>
            <p>Two campuses, a shuttle, and a lot going on.</p>
          </header>
        )}
        <Screen key={menu} />
        {!wide && <p className="field-hint">Version {VERSION}</p>}
      </div>
    </main>
  );
}
