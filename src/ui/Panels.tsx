import { useState } from 'react';
import { getItem, SHOP_ITEMS, type Item } from '../../shared/activities/items';
import { FEATHER_COUNT } from '../../shared/activities/pickups';
import {
  ACHIEVEMENTS,
  featherCount,
  levelFor,
  PLACE_COUNT,
  QUESTS,
  stepCount,
  xpForLevel,
  type Quest,
} from '../../shared/activities/quests';
import type { Appearance } from '../../shared/core/appearance';
import { isHeld, TERM_NAMES, termOf } from '../../shared/env/calendar';
import { EVENTS } from '../../shared/env/events';
import { formatHour, worldTime } from '../../shared/env/clock';
import { DUETS, type Emote } from '../../shared/protocol/binary';
import { getClient } from '../game/client/GameClient';
import { put } from '../net/api';
import { DUET_NAMES, useGameStore } from '../state/store';
import { AppearanceEditor } from './AppearanceEditor';
import { useTicker } from './moment';
import { Icon } from './icons';
import { Button, Dialog, Empty, Key, Tabs } from './kit';

type PanelProps = { onClose: () => void };

function QuestCard({ quest }: { quest: Quest }) {
  const { progress, set } = useGameStore();
  const state = progress.quests[quest.id];
  const tracked = progress.tracked === quest.id;
  const send = getClient();
  return (
    <article
      className={`quest ${state?.status === 'done' ? 'is-done' : ''} ${tracked ? 'is-tracked' : ''}`}
    >
      <header>
        <h3>{quest.name}</h3>
        <span className="quest-giver">from {quest.giver}</span>
      </header>
      <p>{quest.blurb}</p>
      {state && (
        <ol>
          {quest.steps
            .slice(0, state.status === 'done' ? quest.steps.length : state.step + 1)
            .map((step, i) => {
              const done = i < state.step;
              const goal = step.count ?? 1;
              return (
                <li key={step.text} className={done ? 'is-done' : ''}>
                  <span className="tick">{done && <Icon name="check" size={14} />}</span>
                  <span>
                    {step.text}
                    {!done && goal > 1 && ` (${stepCount(step, state, progress)} of ${goal})`}
                    {done && <span className="sr-only">, done</span>}
                  </span>
                </li>
              );
            })}
        </ol>
      )}
      <footer>
        <span className="reward">
          <Icon name="feather" size={14} /> {quest.reward.feathers}
          {quest.reward.items?.map((id) => (
            <span key={id}>{getItem(id)?.name}</span>
          ))}
        </span>
        {!state && (
          <Button
            kind="primary"
            onClick={() => send?.send({ t: 'quest', action: 'start', id: quest.id })}
          >
            Start
          </Button>
        )}
        {state?.status === 'active' &&
          (tracked ? (
            <span className="tag">Tracking</span>
          ) : (
            <Button
              onClick={() => {
                send?.send({ t: 'quest', action: 'track', id: quest.id });
                set({ followQuest: true, waypoint: null });
              }}
            >
              Track
            </Button>
          ))}
        {state?.status === 'done' && <span className="tag">Done</span>}
      </footer>
    </article>
  );
}

export function Journal({ onClose }: PanelProps) {
  const [tab, setTab] = useState<'active' | 'board' | 'done' | 'badges'>('active');
  const { progress, followQuest, set } = useGameStore();
  const by = (status: 'active' | 'done' | undefined): Quest[] =>
    QUESTS.filter((quest) => progress.quests[quest.id]?.status === status);
  const active = by('active').sort(
    (a, b) => Number(progress.tracked === b.id) - Number(progress.tracked === a.id),
  );
  const level = levelFor(progress.xp);
  return (
    <Dialog title="Journal" size="large" onClose={onClose}>
      <dl className="stats">
        <div>
          <dt>Level</dt>
          <dd>{level}</dd>
        </div>
        <div>
          <dt>To next level</dt>
          <dd>{xpForLevel(level + 1) - progress.xp} xp</dd>
        </div>
        <div>
          <dt>Places</dt>
          <dd>
            {progress.places.length}/{PLACE_COUNT}
          </dd>
        </div>
        <div>
          <dt>Golden feathers</dt>
          <dd>
            {featherCount(progress)}/{FEATHER_COUNT}
          </dd>
        </div>
      </dl>
      <Tabs
        label="Journal sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'active', label: 'In progress', count: active.length },
          { id: 'board', label: 'Available', count: by(undefined).length },
          { id: 'done', label: 'Finished', count: by('done').length },
          { id: 'badges', label: 'Achievements', count: progress.achievements.length },
        ]}
      >
        {tab === 'active' && (
          <>
            {active.length === 0 && (
              <Empty>Nothing yet. Rowan on the plaza is a good first hello.</Empty>
            )}
            {active.length > 0 && (
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={followQuest}
                  onChange={(event) => set({ followQuest: event.target.checked })}
                />{' '}
                Show the way to the tracked entry
              </label>
            )}
            <div className="quest-grid">
              {active.map((quest) => (
                <QuestCard key={quest.id} quest={quest} />
              ))}
            </div>
          </>
        )}
        {tab === 'board' && (
          <div className="quest-grid">
            {by(undefined).map((quest) => (
              <QuestCard key={quest.id} quest={quest} />
            ))}
            {by(undefined).length === 0 && <Empty>You have picked up every entry there is.</Empty>}
          </div>
        )}
        {tab === 'done' && (
          <div className="quest-grid">
            {by('done').map((quest) => (
              <QuestCard key={quest.id} quest={quest} />
            ))}
            {by('done').length === 0 && <Empty>Finished entries collect here.</Empty>}
          </div>
        )}
        {tab === 'badges' && (
          <ul className="badge-grid">
            {ACHIEVEMENTS.map((achievement) => {
              const earned = progress.achievements.includes(achievement.id);
              return (
                <li key={achievement.id} className={earned ? 'is-earned' : ''}>
                  <span className="stamp">
                    <Icon name={earned ? 'star' : 'minus'} size={26} />
                  </span>
                  <strong>{achievement.name}</strong>
                  <span>{achievement.blurb}</span>
                  <span className="sr-only">{earned ? 'Earned' : 'Not earned yet'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Tabs>
    </Dialog>
  );
}

const KIND_NAMES: Record<Item['kind'], string> = {
  food: 'Snacks',
  wearable: 'Wearables',
  keepsake: 'Keepsakes',
  quest: 'Errands',
  book: 'Books',
};

export function Backpack({ onClose }: PanelProps) {
  const inventory = useGameStore((state) => state.inventory);
  const openPanel = useGameStore((state) => state.openPanel);
  const owned = Object.entries(inventory)
    .map(([id, count]) => ({ item: getItem(id), count }))
    .filter((entry): entry is { item: Item; count: number } => entry.item !== undefined);
  return (
    <Dialog
      title="Backpack"
      onClose={onClose}
      aside={
        <Button icon="shirt" onClick={() => openPanel('wardrobe')}>
          Change clothes
        </Button>
      }
    >
      {owned.length === 0 && (
        <Empty>Empty. The coffee cart by the Campus Green is a good place to start.</Empty>
      )}
      {(Object.keys(KIND_NAMES) as Item['kind'][]).map((kind) => {
        const items = owned.filter((entry) => entry.item.kind === kind);
        if (items.length === 0) return null;
        return (
          <section key={kind}>
            <h3>{KIND_NAMES[kind]}</h3>
            <ul className="item-list">
              {items.map(({ item, count }) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.name}
                      {count > 1 && <span className="count">{count}</span>}
                    </strong>
                    <span>{item.blurb}</span>
                  </div>
                  {kind === 'food' && (
                    <Button
                      onClick={() => {
                        getClient()?.send({ t: 'use', item: item.id });
                        onClose();
                      }}
                    >
                      {['coffee', 'smoothie', 'juice', 'water'].includes(item.id) ? 'Drink' : 'Eat'}
                    </Button>
                  )}
                  {kind === 'wearable' && (
                    <Button onClick={() => openPanel('wardrobe')}>Wear</Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Dialog>
  );
}

export function Shop({ onClose }: PanelProps) {
  const { inventory, progress } = useGameStore();
  return (
    <Dialog
      title="Bookstore"
      onClose={onClose}
      aside={
        <span className="purse">
          <Icon name="feather" size={16} /> {progress.feathers}
        </span>
      }
    >
      <ul className="item-list">
        {SHOP_ITEMS.map((item) => {
          const owned = (inventory[item.id] ?? 0) >= item.maxStack;
          const short = (item.price ?? 0) - progress.feathers;
          return (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <span>{item.blurb}</span>
              </div>
              {owned ? (
                <span className="tag">Yours</span>
              ) : (
                <Button
                  kind={short > 0 ? 'quiet' : 'primary'}
                  icon="feather"
                  disabled={short > 0}
                  aria-label={`Buy ${item.name} for ${item.price} feathers`}
                  onClick={() => getClient()?.send({ t: 'buy', item: item.id })}
                >
                  {item.price}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="field-hint">
        Feathers come from journal entries, events, minigames, and the golden ones hidden around
        campus.
      </p>
    </Dialog>
  );
}

export function EventsBoard({ onClose }: PanelProps) {
  useTicker(1000);
  const { set } = useGameStore();
  const now = getClient()?.now() ?? Date.now();
  const { hour, day } = worldTime(now);
  return (
    <Dialog title="What's on today" onClose={onClose}>
      <p className="lead">
        {TERM_NAMES[termOf(day)]}. It is {formatHour(hour)}. One campus hour takes two minutes.
      </p>
      <ul className="event-list">
        {EVENTS.filter((event) => isHeld(event, day)).map((event) => {
          const live = hour >= event.start && hour < event.end;
          return (
            <li key={event.id} className={live ? 'is-live' : ''}>
              <time>
                {formatHour(event.start)} to {formatHour(event.end)}
              </time>
              <div>
                <strong>{event.name}</strong>
                <span>{event.blurb}</span>
                <span className="field-hint">
                  {event.place}. {event.reward} feathers for staying a while.
                </span>
              </div>
              <Button
                kind={live ? 'primary' : 'secondary'}
                onClick={() => {
                  set({
                    waypoint: {
                      zone: event.campus,
                      floor: 0,
                      x: event.marker[0],
                      z: event.marker[1],
                      label: event.name,
                      source: 'pin',
                    },
                  });
                  onClose();
                }}
              >
                {live ? 'Join in' : 'Show me where'}
              </Button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

const EMOTE_LIST: { emote: Emote; label: string }[] = [
  { emote: 'wave', label: 'Wave' },
  { emote: 'dance', label: 'Dance' },
  { emote: 'cheer', label: 'Cheer' },
  { emote: 'clap', label: 'Clap' },
  { emote: 'laugh', label: 'Laugh' },
  { emote: 'point', label: 'Point' },
  { emote: 'shrug', label: 'Shrug' },
];

export function Emotes({ onClose }: PanelProps) {
  const toast = useGameStore((state) => state.toast);
  const [partner] = useState(() => getClient()?.companion() ?? null);
  return (
    <Dialog title="Emotes" size="small" onClose={onClose}>
      <div className="emote-grid">
        {EMOTE_LIST.map(({ emote, label }, i) => (
          <button
            key={emote}
            type="button"
            data-autofocus={i === 0 || undefined}
            onClick={() => {
              getClient()?.emote(emote);
              onClose();
            }}
          >
            <span>{label}</span>
            <Key>{String(i + 1)}</Key>
          </button>
        ))}
      </div>
      <h3>With somebody</h3>
      <p className="field-hint">
        {partner
          ? partner.player
            ? `${partner.name} is asked first.`
            : `${partner.name} is right here.`
          : 'Stand within three metres of somebody who is standing too.'}
      </p>
      <div className="emote-grid">
        {DUETS.map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={!partner}
            onClick={() => {
              if (!partner) return;
              getClient()?.gesture(kind, partner.id);
              if (partner.player)
                toast('social', `${DUET_NAMES[kind]}?`, `Waiting for ${partner.name}.`);
              onClose();
            }}
          >
            <span>{DUET_NAMES[kind]}</span>
          </button>
        ))}
      </div>
      <p className="field-hint">The number keys work any time you are walking around.</p>
    </Dialog>
  );
}

export function Wardrobe({ onClose }: PanelProps) {
  const { self, inventory, online, characterId, toast } = useGameStore();
  const [look, setLook] = useState<Appearance | null>(self?.appearance ?? null);
  if (!look || !self) return null;
  const save = (): void => {
    getClient()?.send({ t: 'appearance', appearance: look });
    // Online, the character record is what the next visit loads.
    if (online && characterId)
      put(`/api/characters/${characterId}`, { name: self.name, appearance: look }).catch(() =>
        toast('warning', 'That look was not saved', 'Try again in a moment.'),
      );
    onClose();
  };
  return (
    <Dialog
      title="Wardrobe"
      size="large"
      onClose={onClose}
      aside={
        <Button kind="primary" onClick={save}>
          Wear this
        </Button>
      }
    >
      <AppearanceEditor look={look} onChange={setLook} inventory={inventory} />
    </Dialog>
  );
}
