import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CLASSES_NEEDED, COURSES, courseKey, enrolledIn } from '../../shared/activities/classes';
import { distance2d } from '../../shared/core/math';
import { floorAt } from '../../shared/nav/route';
import {
  DAY_MS,
  formatHour,
  HOUR_MS,
  seasonAt,
  weatherAt,
  weatherKindAt,
  WEATHER_SLOT_MS,
  WEEKDAYS,
  weekday,
  worldTime,
} from '../../shared/env/clock';
import { isHeld, lessonsOn, TERM_NAMES, termOf } from '../../shared/env/calendar';
import {
  CLUBS,
  clubKey,
  daysLabel,
  EVENTS,
  hoursUntil,
  type CampusEvent,
} from '../../shared/env/events';
import { GATHERINGS, type GatheringKind } from '../../shared/protocol/messages';
import {
  CAMPUS_IDS,
  campusOf,
  getCampus,
  getPlaces,
  isOutdoors,
  placeAt,
} from '../../shared/world/campus';
import type { ZoneId } from '../../shared/world/types';
import { getZone, isZoneId } from '../../shared/world/zones';
import { getClient } from '../game/client/GameClient';
import { refreshSocial } from '../game/session';
import { weatherOverride } from '../game/scene/Stage';
import { downloadPicture, listPictures, removePicture, type Picture } from '../state/gallery';
import { dueReminders, momentOf, NOTE_LIMIT, writeNotes } from '../state/planner';
import { useGameStore, type PhoneApp, type SettingsTab, type Waypoint } from '../state/store';
import { belongs, conversations, keyOf, useHistory, type Channel } from './Chat';
import { SKY, useTicker } from './moment';
import { Icon, type IconName } from './icons';
import { Button, ConfirmButton, Empty, Tabs, useFocusTrap } from './kit';
import { ShuttleTimes } from './Shuttles';

const APPS: { id: PhoneApp; name: string; icon: IconName }[] = [
  { id: 'maps', name: 'Maps', icon: 'pin' },
  { id: 'messages', name: 'Messages', icon: 'chat' },
  { id: 'camera', name: 'Camera', icon: 'camera' },
  { id: 'friends', name: 'Friends', icon: 'people' },
  { id: 'calendar', name: 'Calendar', icon: 'calendar' },
  { id: 'shuttle', name: 'Shuttle', icon: 'bus' },
  { id: 'weather', name: 'Weather', icon: 'cloud' },
  { id: 'settings', name: 'Settings', icon: 'sliders' },
];

const clock = (): number => getClient()?.now() ?? Date.now();

function walkTo(pin: Omit<Waypoint, 'source'>, source: Waypoint['source'] = 'pin'): void {
  useGameStore.getState().set({ waypoint: { ...pin, source }, panel: null });
}

/** Leads to the front door, which is as far as directions can know a building is wanted. */
function walkInto(zone: ZoneId, label: string): void {
  const [x, , z] = getZone(zone).spawn;
  walkTo({ zone, x, z, floor: 0, label });
}

const goTo = (event: CampusEvent): void =>
  event.indoors
    ? walkInto(event.indoors, event.name)
    : walkTo({
        zone: event.campus,
        x: event.marker[0],
        z: event.marker[1],
        floor: 0,
        label: event.name,
      });

function Maps() {
  const [query, setQuery] = useState('');
  const { waypoint, set, openPanel, zone } = useGameStore();
  const campus = campusOf(zone);
  const [px, , pz] = getClient()?.position ?? [0, 0, 0];
  const wanted = query.trim().toLowerCase();
  const found = useMemo(
    () =>
      CAMPUS_IDS.flatMap((id) => getPlaces(id))
        .filter((place) =>
          wanted ? place.name.toLowerCase().includes(wanted) : place.campus === campus,
        )
        .map((place) => ({
          place,
          away:
            place.campus === campus && isOutdoors(zone)
              ? distance2d(place.goal[0], place.goal[1], px, pz)
              : null,
        }))
        .sort((a, b) => (a.away ?? 1e9) - (b.away ?? 1e9) || (a.place.name < b.place.name ? -1 : 1))
        .slice(0, 24),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- distances only need to be roughly right
    [wanted, campus, zone, Math.round(px / 10), Math.round(pz / 10)],
  );
  return (
    <>
      <label className="search">
        <Icon name="search" size={18} />
        <span className="sr-only">Where to</span>
        <input
          type="search"
          value={query}
          placeholder="Where to"
          data-autofocus
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {waypoint && (
        <p className="phone-note">
          <span>
            Heading to <strong>{waypoint.label}</strong>
          </span>
          <Button kind="quiet" onClick={() => set({ waypoint: null })}>
            Stop
          </Button>
        </p>
      )}
      <ul className="phone-list">
        {found.map(({ place, away }) => (
          <li key={place.id}>
            <button
              type="button"
              onClick={() =>
                walkTo({
                  zone: place.campus,
                  x: place.goal[0],
                  z: place.goal[1],
                  floor: 0,
                  label: place.name,
                })
              }
            >
              <strong>{place.name}</strong>
              <span>
                {away === null ? getCampus(place.campus).name : `${Math.round(away / 5) * 5} m`}
              </span>
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="empty">Nothing by that name.</li>}
      </ul>
      <Button icon="map" onClick={() => openPanel('map')}>
        Open the full map
      </Button>
    </>
  );
}

function Thread({ channel }: { channel: Channel }) {
  const { chat, self, mutedPlayers } = useGameStore();
  const [text, setText] = useState('');
  const log = useRef<HTMLOListElement>(null);
  useHistory(channel, true);
  const me = self?.id ?? '';
  const lines = chat.filter(
    (message) => belongs(message, channel, me) && !mutedPlayers[message.from.id],
  );
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    const { unread, set } = useGameStore.getState();
    if (unread[keyOf(channel)]) set({ unread: { ...unread, [keyOf(channel)]: 0 } });
  }, [lines.length, channel]);
  const send = (event: FormEvent): void => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    getClient()?.send({
      t: 'chat',
      channel: channel.kind,
      text: clean,
      ...(channel.kind === 'dm' ? { to: channel.id } : {}),
    });
    setText('');
  };
  return (
    <>
      <ol className="bubbles" ref={log} aria-live="polite" aria-label="Messages" tabIndex={0}>
        {lines.map((message) => (
          <li key={message.id} className={message.from.id === me ? 'is-mine' : ''}>
            {channel.kind === 'group' && message.from.id !== me && <b>{message.from.name}</b>}
            <span>{message.text}</span>
          </li>
        ))}
        {lines.length === 0 && <li className="empty">No messages yet.</li>}
      </ol>
      <form className="phone-write" onSubmit={send}>
        <input
          value={text}
          maxLength={200}
          aria-label="Message"
          placeholder="Write a message"
          data-autofocus
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="icon-button" aria-label="Send">
          <Icon name="next" />
        </button>
      </form>
    </>
  );
}

const SOLO = 'You are playing solo. Sign in from the main menu to meet other people.';

function Messages({ open }: { open: (channel: Channel, label: string) => void }) {
  const state = useGameStore();
  const { online, unread, friends, notifications, chat, self, openPanel } = state;
  if (!online) return <Empty>{SOLO}</Empty>;
  const list = conversations(state);
  const known = new Set(list.map(({ channel }) => keyOf(channel)));
  const others = (friends?.friends ?? []).filter(({ id }) => !known.has(id));
  const news = notifications.filter((item) => !item.read).length + (friends?.incoming.length ?? 0);
  return (
    <>
      {news > 0 && (
        <p className="phone-note">
          <span>{news === 1 ? 'One thing' : `${news} things`} waiting for you</span>
          <Button kind="quiet" onClick={() => openPanel('social')}>
            Look
          </Button>
        </p>
      )}
      <ul className="phone-list">
        {list.map(({ channel, label }) => {
          const last = chat.filter((message) => belongs(message, channel, self?.id ?? '')).at(-1);
          const count = unread[keyOf(channel)] ?? 0;
          return (
            <li key={keyOf(channel)}>
              <button type="button" onClick={() => open(channel, label)}>
                <strong>
                  {label}
                  {count > 0 && <span className="count">{count}</span>}
                </strong>
                <span className="is-line">{last?.text ?? 'No messages yet'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {others.length > 0 && <h3>Write to a friend</h3>}
      <ul className="phone-list">
        {others.map(({ id, name, online: here }) => (
          <li key={id}>
            <button type="button" onClick={() => open({ kind: 'dm', id, name }, name)}>
              <strong>{name}</strong>
              <span>{here ? 'Online' : 'Away'}</span>
            </button>
          </li>
        ))}
      </ul>
      {list.length === 0 && others.length === 0 && (
        <Empty>Meet somebody, add them as a friend, and write to them here.</Empty>
      )}
    </>
  );
}

function Shot({ picture, onOpen }: { picture: Picture; onOpen: () => void }) {
  const url = usePictureUrl(picture);
  return (
    <button type="button" onClick={onOpen} aria-label={`Picture from ${picture.place}`}>
      <img src={url} alt="" />
    </button>
  );
}

function usePictureUrl({ image }: Picture): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const made = URL.createObjectURL(image);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [image]);
  return url;
}

function Camera() {
  const { set, settings } = useGameStore();
  const [pictures, setPictures] = useState<Picture[] | null>(null);
  const [shown, setShown] = useState<Picture | null>(null);
  const load = (): void => {
    listPictures()
      .then(setPictures)
      .catch(() => setPictures([]));
  };
  useEffect(load, []);
  const start = (selfie: boolean): void =>
    set({
      panel: null,
      photo: { drift: false, fov: selfie ? 55 : settings.fieldOfView, selfie },
    });
  if (shown)
    return (
      <Viewer
        picture={shown}
        onBack={() => setShown(null)}
        onRemove={() => {
          void removePicture(shown.id).then(load);
          setShown(null);
        }}
      />
    );
  return (
    <>
      <div className="phone-pair">
        <Button kind="primary" icon="camera" data-autofocus onClick={() => start(false)}>
          Camera
        </Button>
        <Button icon="smile" onClick={() => start(true)}>
          Selfie
        </Button>
      </div>
      <h3>Your pictures</h3>
      {pictures?.length === 0 && <Empty>Pictures you take show up here.</Empty>}
      <div className="phone-gallery">
        {pictures?.map((picture) => (
          <Shot key={picture.id} picture={picture} onOpen={() => setShown(picture)} />
        ))}
      </div>
      <p className="field-hint">Only this browser has them. Nobody else can see them.</p>
    </>
  );
}

function Viewer({
  picture,
  onBack,
  onRemove,
}: {
  picture: Picture;
  onBack: () => void;
  onRemove: () => void;
}) {
  const url = usePictureUrl(picture);
  return (
    <figure className="phone-picture">
      <img src={url} alt={`Taken at ${picture.place}`} />
      <figcaption>
        <strong>{picture.place}</strong>
        <span>
          {new Date(picture.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
      </figcaption>
      <div className="row">
        <Button data-autofocus onClick={onBack}>
          All pictures
        </Button>
        <Button kind="quiet" onClick={() => downloadPicture(picture)}>
          Download
        </Button>
        <ConfirmButton label="Delete" confirm="Delete this picture?" onConfirm={onRemove} />
      </div>
    </figure>
  );
}

function FriendList({ write }: { write: (channel: Channel, label: string) => void }) {
  const { online, friends, openPanel } = useGameStore();
  useEffect(() => void refreshSocial('friends'), []);
  if (!online) return <Empty>{SOLO}</Empty>;
  if (!friends) return <Empty>Loading your friends…</Empty>;
  return (
    <>
      <ul className="phone-people">
        {friends.friends.map((friend) => {
          const { id, name, location } = friend;
          const there = location && isZoneId(location.zone) ? location.zone : null;
          return (
            <li key={id}>
              <div>
                <strong>{name}</strong>
                <span>
                  {!friend.online
                    ? 'Away'
                    : there
                      ? isOutdoors(there)
                        ? `On the ${getCampus(campusOf(there)).name}`
                        : `At ${getZone(there).name}`
                      : 'Online'}
                </span>
              </div>
              <span className="row">
                {location && there && (
                  <Button
                    kind="primary"
                    aria-label={`Join ${name}`}
                    onClick={() =>
                      walkTo(
                        {
                          zone: there,
                          x: location.x,
                          z: location.z,
                          floor: 0,
                          label: name,
                        },
                        'friend',
                      )
                    }
                  >
                    Join
                  </Button>
                )}
                <Button
                  kind="quiet"
                  aria-label={`Write to ${name}`}
                  onClick={() => write({ kind: 'dm', id, name }, name)}
                >
                  Write
                </Button>
                <Button
                  kind="quiet"
                  aria-label={`Profile of ${name}`}
                  onClick={() => openPanel('profile', friend)}
                >
                  View
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      {friends.friends.length === 0 && (
        <Empty>Meet someone on campus, open their profile, and add them.</Empty>
      )}
      <Button onClick={() => openPanel('social')}>Requests, group, and invitations</Button>
      <p className="field-hint">
        You can join friends who share where they are. Choose whether you do under Account and
        privacy.
      </p>
    </>
  );
}

const GATHERING_NAMES: Record<GatheringKind, string> = {
  study: 'Study group',
  picnic: 'Picnic',
  music: 'Music and dancing',
  sport: 'A game',
  photo: 'Group picture',
  tour: 'Campus walk',
};

type CalendarTab = 'today' | 'classes' | 'clubs' | 'meet';

function Agenda() {
  const { notes, progress, set } = useGameStore();
  const [ahead, setAhead] = useState(0);
  const now = clock();
  const { hour, day } = worldTime(now);
  const mine = enrolledIn(progress.stats);
  const items = [
    ...EVENTS.filter((event) => isHeld(event, day + ahead)).map((event) => ({
      key: event.id,
      start: event.start,
      end: event.end,
      title: event.name,
      place: event.place,
      go: () => goTo(event),
    })),
    ...mine
      .filter(({ days }) => lessonsOn(days, day + ahead))
      .map((course) => ({
        key: course.id,
        start: course.start,
        end: course.end,
        title: course.name,
        place: `Your class, ${course.place}`,
        go: () => walkInto(course.zone, course.name),
      })),
    ...notes
      .filter(({ at }) => worldTime(at).day === day + ahead)
      .map((note) => ({
        key: note.id,
        start: worldTime(note.at).hour,
        end: worldTime(note.at).hour + 0.5,
        title: note.title,
        place: 'Your own note',
        go: null,
      })),
  ].sort((a, b) => a.start - b.start);
  const store = (next: typeof notes): void => {
    set({ notes: next });
    writeNotes(next);
  };
  const add = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get('title')).trim();
    if (!title) return;
    const at = momentOf(now, ahead, Number(form.get('hour')));
    store([...notes.slice(1 - NOTE_LIMIT), { id: crypto.randomUUID(), title, at }]);
    event.currentTarget.reset();
  };
  return (
    <>
      <div className="phone-days" role="group" aria-label="Day">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <button key={n} type="button" aria-pressed={ahead === n} onClick={() => setAhead(n)}>
            <span aria-hidden="true">{WEEKDAYS[weekday(day + n)].slice(0, 3)}</span>
            <span className="sr-only">
              {n === 0 ? 'Today, ' : ''}
              {WEEKDAYS[weekday(day + n)]}
            </span>
          </button>
        ))}
      </div>
      <p className="field-hint">{TERM_NAMES[termOf(day + ahead)]}</p>
      <ul className="phone-agenda">
        {items.map((item) => {
          const over = ahead === 0 && hour >= item.end;
          const live = ahead === 0 && hour >= item.start && !over;
          return (
            <li key={item.key} className={over ? 'is-over' : live ? 'is-live' : ''}>
              <time>{formatHour(item.start)}</time>
              <div>
                <strong>{item.title}</strong>
                <span>{live ? `On now. ${item.place}` : item.place}</span>
              </div>
              {item.go ? (
                <Button kind="quiet" aria-label={`Go to ${item.title}`} onClick={item.go}>
                  Go
                </Button>
              ) : (
                <Button
                  kind="quiet"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => store(notes.filter(({ id }) => id !== item.key))}
                >
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <form className="phone-add" onSubmit={add}>
        <input
          name="title"
          maxLength={60}
          aria-label="Something to remember"
          placeholder="Something to remember"
        />
        <select name="hour" aria-label="Hour" defaultValue={Math.min(23, Math.ceil(hour + 0.6))}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {formatHour(h)}
            </option>
          ))}
        </select>
        <Button type="submit">Add</Button>
      </form>
      <p className="field-hint">
        Your phone tells you a minute before. A campus day lasts 48 minutes.
      </p>
    </>
  );
}

function Classes() {
  const { stats } = useGameStore((state) => state.progress);
  return (
    <>
      <p className="lead">
        Sign up, then take a seat in the building while it is on. {CLASSES_NEEDED} visits finish a
        course. The classes are invented for the game.
      </p>
      <ul className="phone-cards">
        {COURSES.map((course) => {
          const times = stats[courseKey(course.id)];
          const taking = times !== undefined;
          const done = taking && times >= CLASSES_NEEDED;
          return (
            <li key={course.id}>
              <strong>{course.name}</strong>
              <span>{course.blurb}</span>
              <span>
                {daysLabel(course.days)}, {formatHour(course.start)}. {course.place},{' '}
                {getCampus(course.campus).name}.
              </span>
              <div className="row">
                {done ? (
                  <span className="tag">Finished</span>
                ) : (
                  <Button
                    kind={taking ? 'quiet' : 'primary'}
                    aria-label={`${taking ? 'Drop' : 'Sign up for'} ${course.name}`}
                    onClick={() =>
                      getClient()?.send({ t: 'join', what: 'class', id: course.id, on: !taking })
                    }
                  >
                    {taking ? 'Drop' : 'Sign up'}
                  </Button>
                )}
                {taking && !done && (
                  <>
                    <Button
                      aria-label={`Go to ${course.name}`}
                      onClick={() => walkInto(course.zone, course.name)}
                    >
                      Go there
                    </Button>
                    <span className="tag">
                      {times} of {CLASSES_NEEDED}
                    </span>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Clubs() {
  const { stats } = useGameStore((state) => state.progress);
  const now = clock();
  return (
    <>
      <p className="lead">Members get double feathers at their club&apos;s meetings.</p>
      <ul className="phone-cards">
        {CLUBS.map((club) => {
          const member = stats[clubKey(club.id)] !== undefined;
          const meeting = EVENTS.find((event) => event.club === club.id);
          return (
            <li key={club.id}>
              <strong>{club.name}</strong>
              <span>{club.blurb}</span>
              {meeting && (
                <span>
                  {daysLabel(meeting.days)}, {formatHour(meeting.start)}. {meeting.place}.{' '}
                  {inWords(hoursUntil(meeting.start, (n) => isHeld(meeting, n), now))}.
                </span>
              )}
              <div className="row">
                <Button
                  kind={member ? 'quiet' : 'primary'}
                  aria-label={`${member ? 'Leave' : 'Join'} ${club.name}`}
                  onClick={() =>
                    getClient()?.send({ t: 'join', what: 'club', id: club.id, on: !member })
                  }
                >
                  {member ? 'Leave' : 'Join'}
                </Button>
                {member && <span className="tag">Member</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Real minutes until something, since that is what the player waits. */
export const inWords = (hours: number): string => {
  const total = Math.round((hours * HOUR_MS) / 60_000);
  if (total < 1) return 'Starting now';
  if (total < 60) return `In ${total} minute${total === 1 ? '' : 's'}`;
  const h = Math.round(total / 60);
  return `In about ${h} hour${h === 1 ? '' : 's'}`;
};

function Gatherings() {
  const { gatherings, self, groups, online } = useGameStore();
  const [kind, setKind] = useState<GatheringKind>('study');
  const [audience, setAudience] = useState<'everyone' | 'group'>('everyone');
  const now = clock();
  const mine = gatherings.find(({ host }) => host === self?.id);
  const send = (next: GatheringKind | null): void =>
    getClient()?.send({ t: 'gather', kind: next, audience });
  return (
    <>
      {mine ? (
        <p className="phone-note">
          <span>
            <strong>{GATHERING_NAMES[mine.kind]}</strong> with {mine.here}{' '}
            {mine.here === 1 ? 'person' : 'people'} here
          </span>
          <Button kind="quiet" onClick={() => send(null)}>
            End it
          </Button>
        </p>
      ) : (
        <div className="phone-add">
          <select
            aria-label="What for"
            value={kind}
            onChange={(event) => setKind(event.target.value as GatheringKind)}
          >
            {GATHERINGS.map((id) => (
              <option key={id} value={id}>
                {GATHERING_NAMES[id]}
              </option>
            ))}
          </select>
          <select
            aria-label="Who can come"
            value={audience}
            onChange={(event) => setAudience(event.target.value as typeof audience)}
          >
            <option value="everyone">Everyone</option>
            {groups?.group && <option value="group">{groups.group.name} only</option>}
          </select>
          <Button kind="primary" onClick={() => send(kind)}>
            Start here
          </Button>
        </div>
      )}
      <p className="field-hint">
        It happens where you stand, for ten minutes or until you walk off.
        {online ? '' : ' Nobody else can see it while you play solo.'}
      </p>
      <ul className="phone-people">
        {gatherings
          .filter((item) => item !== mine)
          .map((item) => (
            <li key={item.host}>
              <div>
                <strong>{GATHERING_NAMES[item.kind]}</strong>
                <span>
                  {item.name}, {item.here} there,{' '}
                  {isOutdoors(item.zone)
                    ? (placeAt(item.zone, item.x, item.z)?.name ?? getCampus(item.zone).name)
                    : getZone(item.zone).name}
                  . {Math.max(1, Math.round((item.until - now) / 60_000))} min left
                </span>
              </div>
              <Button
                kind="primary"
                aria-label={`Go to ${item.name}'s ${GATHERING_NAMES[item.kind].toLowerCase()}`}
                onClick={() =>
                  walkTo({
                    zone: item.zone,
                    x: item.x,
                    z: item.z,
                    floor: isOutdoors(item.zone) ? 0 : floorAt(item.zone, item.y),
                    label: `${GATHERING_NAMES[item.kind]} with ${item.name}`,
                  })
                }
              >
                Go
              </Button>
            </li>
          ))}
      </ul>
    </>
  );
}

function Calendar() {
  const [tab, setTab] = useState<CalendarTab>('today');
  const meet = useGameStore((state) => state.gatherings.length);
  return (
    <Tabs
      label="Calendar"
      value={tab}
      onChange={setTab}
      tabs={[
        { id: 'today', label: 'Days' },
        { id: 'classes', label: 'Classes' },
        { id: 'clubs', label: 'Clubs' },
        { id: 'meet', label: 'Meet', count: meet },
      ]}
    >
      {tab === 'today' && <Agenda />}
      {tab === 'classes' && <Classes />}
      {tab === 'clubs' && <Clubs />}
      {tab === 'meet' && <Gatherings />}
    </Tabs>
  );
}

function Shuttle() {
  const campus = useGameStore((state) => campusOf(state.zone));
  const { shuttle } = getCampus(campus).anchors;
  const other = CAMPUS_IDS.find((id) => id !== campus) ?? campus;
  return (
    <>
      <h3>{getCampus(campus).name}</h3>
      <ShuttleTimes
        campus={campus}
        onGo={(stop) =>
          walkTo({
            zone: campus,
            x: stop.x,
            z: stop.z,
            floor: 0,
            label: `${stop.name} shuttle stop`,
          })
        }
      />
      <h3>To the {getCampus(other).name}</h3>
      <p>Leaves whenever you get on, from its own stop.</p>
      <Button
        icon="bus"
        onClick={() =>
          walkTo({
            zone: campus,
            x: shuttle.x,
            z: shuttle.z,
            floor: 0,
            label: `Shuttle to the ${getCampus(other).name}`,
          })
        }
      >
        Show me the stop
      </Button>
      <p className="field-hint">
        Routes and times belong to the game. For the real shuttles, ask the university.
      </p>
    </>
  );
}

function Forecast() {
  const now = clock();
  const { kind } = weatherAt(now, weatherOverride.value);
  const slot = Math.floor(now / WEATHER_SLOT_MS);
  const season = seasonAt(now);
  return (
    <>
      <p className="phone-sky">
        <Icon name={SKY[kind][1] ?? 'sun'} size={54} />
        <strong>{SKY[kind][0]}</strong>
        <span>It is {season} on campus.</span>
      </p>
      <ul className="phone-forecast">
        {[1, 2, 3, 4, 5, 6].map((n) => {
          const start = (slot + n) * WEATHER_SLOT_MS;
          const [name, icon] = SKY[weatherKindAt(slot + n)];
          const { hour, day } = worldTime(start);
          return (
            <li key={n}>
              <span>
                {day === worldTime(now).day ? '' : `${WEEKDAYS[weekday(day)].slice(0, 3)} `}
                {formatHour(hour)}
              </span>
              <Icon name={icon ?? (hour < 6 || hour >= 20 ? 'moon' : 'sun')} />
              <span>{name}</span>
            </li>
          );
        })}
      </ul>
      <p className="field-hint">The weather is the game&apos;s own, not the weather in Georgia.</p>
    </>
  );
}

const SETTINGS: { tab: SettingsTab; label: string; hint: string }[] = [
  { tab: 'graphics', label: 'Graphics', hint: 'Quality, shadows, light effects' },
  { tab: 'sound', label: 'Sound', hint: 'Volumes' },
  { tab: 'voice', label: 'Voice', hint: 'Microphone, speaker, push to talk' },
  { tab: 'controls', label: 'Controls', hint: 'Keys, mouse, controller' },
  { tab: 'comfort', label: 'Accessibility', hint: 'Text size, motion, labels' },
];

function PhoneSettings() {
  const { set, online, me, openPanel } = useGameStore();
  return (
    <ul className="phone-list">
      {SETTINGS.map(({ tab, label, hint }) => (
        <li key={tab}>
          <button type="button" onClick={() => set({ settingsTab: tab, panel: 'settings' })}>
            <strong>{label}</strong>
            <span>{hint}</span>
          </button>
        </li>
      ))}
      {online && me && (
        <li>
          <button type="button" onClick={() => openPanel('account')}>
            <strong>Account and privacy</strong>
            <span>Who can see, find, and message you</span>
          </button>
        </li>
      )}
    </ul>
  );
}

function Home({ open }: { open: (app: PhoneApp) => void }) {
  const { unread, notifications, friends, gatherings, progress } = useGameStore();
  const now = clock();
  const { day } = worldTime(now);
  const counts: Partial<Record<PhoneApp, number>> = {
    messages:
      Object.values(unread).reduce((sum, count) => sum + count, 0) +
      notifications.filter((item) => !item.read).length,
    friends: friends?.incoming.length ?? 0,
    calendar: gatherings.length,
  };
  // The next thing that concerns this player, or the next thing for everyone.
  const mine = [
    ...enrolledIn(progress.stats)
      .filter(({ id }) => progress.stats[courseKey(id)] < CLASSES_NEEDED)
      .map(({ name, start, days, place }) => ({
        name,
        start,
        place,
        held: (n: number) => lessonsOn(days, n),
      })),
    ...EVENTS.filter(({ club }) => !club || progress.stats[clubKey(club)] !== undefined).map(
      (event) => ({ ...event, held: (n: number) => isHeld(event, n) }),
    ),
  ]
    .map((item) => ({ ...item, wait: hoursUntil(item.start, item.held, now) }))
    .sort((a, b) => a.wait - b.wait)[0];
  return (
    <>
      <div className="phone-now">
        <strong>{formatHour(worldTime(now).hour)}</strong>
        <span>{WEEKDAYS[weekday(day)]}</span>
        <span>{TERM_NAMES[termOf(day)]}</span>
      </div>
      {mine && (
        <button type="button" className="phone-next" onClick={() => open('calendar')}>
          <span>{inWords(mine.wait)}</span>
          <strong>{mine.name}</strong>
          <span>{mine.place}</span>
        </button>
      )}
      <ul className="phone-apps">
        {APPS.map(({ id, name, icon }, i) => (
          <li key={id}>
            <button
              type="button"
              data-app={id}
              data-autofocus={i === 0 ? true : undefined}
              onClick={() => open(id)}
            >
              <span className="phone-tile">
                <Icon name={icon} size={26} />
                {(counts[id] ?? 0) > 0 && <span className="badge">{counts[id]}</span>}
              </span>
              {name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The phone in the player's hand. The campus stays in view and keeps going behind it. */
export function Phone({ onClose }: { onClose: () => void }) {
  useTicker(1000);
  const { phoneApp: app, set } = useGameStore();
  const [talk, setTalk] = useState<{ channel: Channel; label: string } | null>(null);
  /** It only rises into view once, not with every app. */
  const [out, setOut] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setOut(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  const open = (phoneApp: PhoneApp | null): void => {
    setOut(true);
    setTalk(null);
    set({ phoneApp });
  };
  const write = (channel: Channel, label: string): void => {
    set({ phoneApp: 'messages' });
    setTalk({ channel, label });
  };
  const now = clock();
  const { hour } = worldTime(now);
  const { kind } = weatherAt(now, weatherOverride.value);
  const screens: Record<PhoneApp, () => ReactNode> = {
    maps: () => <Maps />,
    messages: () => (talk ? <Thread channel={talk.channel} /> : <Messages open={write} />),
    camera: () => <Camera />,
    friends: () => <FriendList write={write} />,
    calendar: () => <Calendar />,
    shuttle: () => <Shuttle />,
    weather: () => <Forecast />,
    settings: () => <PhoneSettings />,
  };
  const title = talk?.label ?? APPS.find(({ id }) => id === app)?.name;
  return (
    <div
      className={`phone-scrim ${out ? 'is-out' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <PhoneCase key={`${app}:${talk?.label}`} label={title ?? 'Phone'}>
        <p className="phone-bar">
          <span>{formatHour(hour)}</span>
          <span>
            <Icon name={SKY[kind][1] ?? 'sun'} size={14} /> {SKY[kind][0]}
          </span>
        </p>
        {app && (
          <header className="phone-head">
            <button
              type="button"
              className="icon-button"
              aria-label="Back"
              onClick={() => (talk ? setTalk(null) : open(null))}
            >
              <Icon name="back" />
            </button>
            <h2>{title}</h2>
          </header>
        )}
        <div className="phone-screen" data-testid="phone-screen">
          {app ? screens[app]() : <Home open={open} />}
        </div>
        <button
          type="button"
          className="phone-home"
          aria-label={app ? 'Home screen' : 'Put the phone away'}
          onClick={() => (app ? open(null) : onClose())}
        />
      </PhoneCase>
    </div>
  );
}

function PhoneCase({ label, children }: { label: string; children: ReactNode }) {
  const ref = useFocusTrap<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className="phone"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      data-testid="phone"
    >
      {children}
    </div>
  );
}

/** Announces classes, club meetings, and the player's own notes shortly before they begin. */
export function useReminders(): void {
  const told = useRef(new Set<string>());
  const playing = useGameStore((state) => state.phase === 'PLAYING');
  useEffect(() => {
    if (!playing) return;
    const look = (): void => {
      const { notes, progress, toast, set } = useGameStore.getState();
      const now = clock();
      for (const reminder of dueReminders(now, notes, progress.stats)) {
        if (told.current.has(reminder.key)) continue;
        told.current.add(reminder.key);
        toast('event', reminder.title, reminder.body);
      }
      // Yesterday's notes make room for new ones.
      const kept = notes.filter(({ at }) => now - at < DAY_MS);
      if (kept.length < notes.length) {
        set({ notes: kept });
        writeNotes(kept);
      }
    };
    look();
    const timer = window.setInterval(look, 2000);
    return () => window.clearInterval(timer);
  }, [playing]);
}
