import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MINIGAME_NAMES, type MinigameView } from '../../shared/activities/minigames';
import { getClient } from '../game/client/GameClient';
import { getAudio } from '../game/audio/AudioEngine';
import { useGameStore } from '../state/store';
import { Button, Dialog, Key, useFocusTrap } from './kit';

/** Number keys pick options in dialogues and quizzes, from the moment the options are on screen. */
function useNumberKeys(count: number, pick: (index: number) => void): void {
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const index = Number(event.key) - 1;
      if (event.repeat || !Number.isInteger(index) || index < 0 || index >= count) return;
      event.preventDefault();
      pick(index);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, pick]);
}

export function DialogueBox() {
  const dialogue = useGameStore((state) => state.dialogue);
  const ref = useFocusTrap<HTMLDivElement>();
  const choose = useCallback((index: number) => getClient()?.send({ t: 'choose', index }), []);
  useNumberKeys(dialogue?.choices.length ?? 0, choose);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [dialogue?.text, ref]);
  if (!dialogue) return null;
  return (
    <div
      ref={ref}
      className="dialogue"
      role="dialog"
      aria-label={`Talking to ${dialogue.name}`}
      data-testid="dialogue"
    >
      <header>
        <strong>{dialogue.name}</strong>
        <span>{dialogue.title}</span>
      </header>
      <p aria-live="polite">{dialogue.text}</p>
      <ul>
        {dialogue.choices.map((choice, i) => (
          <li key={`${i}:${choice}`}>
            <button type="button" onClick={() => choose(i)}>
              <Key>{String(i + 1)}</Key> {choice}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Notice() {
  const { notice, set } = useGameStore();
  if (!notice) return null;
  return (
    <Dialog title={notice.title} size="small" tone="note" onClose={() => set({ notice: null })}>
      <p className="notice-text">{notice.text}</p>
      <Button kind="primary" data-autofocus onClick={() => set({ notice: null })}>
        Done
      </Button>
    </Dialog>
  );
}

function Cards({ view }: { view: Extract<MinigameView, { question: string }> }) {
  const [picked, setPicked] = useState<number | null>(null);
  useLayoutEffect(() => setPicked(null), [view]);
  const pick = useCallback(
    (option: number) => {
      if (picked !== null) return;
      setPicked(option);
      getClient()?.send({ t: 'minigame', input: { kind: 'answer', option } });
    },
    [picked],
  );
  useNumberKeys(view.options.length, pick);
  const right = view.previous ? view.previous.chosen === view.previous.answer : null;
  return (
    <div className="quiz">
      <p className="quiz-count">
        Question {view.index + 1} of {view.total}
        {right !== null && (
          <span className={right ? 'is-right' : 'is-wrong'}>
            {right ? 'Last one: correct' : 'Last one: not quite'}
          </span>
        )}
      </p>
      <h3 aria-live="polite">{view.question}</h3>
      <ul>
        {view.options.map((option, i) => (
          <li key={option}>
            <button
              type="button"
              data-autofocus={i === 0 || undefined}
              aria-pressed={picked === i}
              onClick={() => pick(i)}
            >
              <Key>{String(i + 1)}</Key> {option}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A sound for the player alone, from where they stand. */
function chime(type: 'ui' | 'step'): void {
  const { zone, position } = getClient() ?? {};
  if (!zone || !position) return;
  const [x, y, z] = position;
  getAudio().play({ type, run: true }, { zone, x, y, z });
}

const PADS = ['North', 'East', 'South', 'West'];

function Signals({ view }: { view: Extract<MinigameView, { game: 'debug' }> }) {
  const [lit, setLit] = useState<number | null>(null);
  const [entered, setEntered] = useState<number[]>([]);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    setEntered([]);
    setListening(false);
    const timers: number[] = [];
    view.sequence.forEach((pad, i) => {
      timers.push(
        window.setTimeout(
          () => {
            setLit(pad);
            chime('ui');
          },
          700 + i * 620,
        ),
        window.setTimeout(() => setLit(null), 700 + i * 620 + 420),
      );
    });
    timers.push(window.setTimeout(() => setListening(true), 700 + view.sequence.length * 620));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [view]);
  const press = useCallback(
    (pad: number) => {
      if (!listening) return;
      const next = [...entered, pad];
      setEntered(next);
      setLit(pad);
      window.setTimeout(() => setLit(null), 180);
      chime('ui');
      if (next.length < view.sequence.length) return;
      setListening(false);
      getClient()?.send({ t: 'minigame', input: { kind: 'sequence', pads: next } });
    },
    [entered, listening, view],
  );
  useNumberKeys(4, press);
  return (
    <div className="signals">
      <p aria-live="polite">
        {listening
          ? `Your turn: repeat the pattern (${entered.length} of ${view.sequence.length})`
          : `Watch the pattern. Length ${view.round} of ${view.goal}.`}
      </p>
      <div className="pads">
        {PADS.map((name, pad) => (
          <button
            key={name}
            type="button"
            className={`pad pad-${pad} ${lit === pad ? 'is-lit' : ''}`}
            aria-disabled={!listening}
            onClick={() => press(pad)}
          >
            <span>{name}</span>
            <Key>{String(pad + 1)}</Key>
          </button>
        ))}
      </div>
      {/* The pattern is also available as words for anyone who cannot see the lights. */}
      <p className="sr-only" aria-live="polite">
        Pattern: {view.sequence.map((pad) => PADS[pad]).join(', ')}
      </p>
    </div>
  );
}

function Tempo({ view }: { view: Extract<MinigameView, { game: 'workout' }> }) {
  const start = useRef(performance.now());
  const [elapsed, setElapsed] = useState(0);
  const [hits, setHits] = useState<Record<number, 'good' | 'miss'>>({});
  const done = useRef(false);
  const last = view.beats[view.beats.length - 1];
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      const now = performance.now() - start.current;
      setElapsed(now);
      if (now > last + 700 && !done.current) {
        done.current = true;
        getClient()?.send({ t: 'minigame', input: { kind: 'finish' } });
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [last]);
  const tap = useCallback(() => {
    const at = performance.now() - start.current;
    getClient()?.send({ t: 'minigame', input: { kind: 'tap', at: Math.max(0, at) } });
    const nearest = view.beats.reduce(
      (best, beat, i) => (Math.abs(beat - at) < Math.abs(view.beats[best] - at) ? i : best),
      0,
    );
    const good = Math.abs(view.beats[nearest] - at) <= view.window;
    chime(good ? 'step' : 'ui');
    setHits((current) =>
      current[nearest] ? current : { ...current, [nearest]: good ? 'good' : 'miss' },
    );
  }, [view]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault();
      tap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tap]);
  return (
    <div className="tempo">
      <p>Press Space each time a dot reaches the line.</p>
      <div className="tempo-track" aria-hidden="true">
        <span className="tempo-line" />
        {view.beats.map((beat, i) => {
          const x = 14 + ((beat - elapsed) / 2600) * 86;
          if (x < -4 || x > 104) return null;
          return (
            <span
              key={beat}
              className={`tempo-dot ${hits[i] ? `is-${hits[i]}` : ''}`}
              style={{ left: `${x}%` }}
            />
          );
        })}
      </div>
      <Button
        kind="primary"
        className="wide"
        data-autofocus
        onClick={(event) => event.detail > 0 && tap()}
      >
        Step
      </Button>
      <p className="tempo-score">
        {Object.values(hits).filter((hit) => hit === 'good').length} on the beat
      </p>
    </div>
  );
}

export function Minigame() {
  const { minigame, minigameResult, set } = useGameStore();
  if (minigameResult)
    return (
      <Dialog
        title={MINIGAME_NAMES[minigameResult.game]}
        size="small"
        onClose={() => set({ minigameResult: null })}
      >
        <p className="score" data-testid="minigame-score">
          {minigameResult.score}
        </p>
        <p className="lead">
          {minigameResult.score >= 90
            ? 'Outstanding.'
            : minigameResult.score >= 60
              ? 'Nicely done.'
              : 'Everyone has an off day. Try again whenever you like.'}
          {minigameResult.feathers > 0 && ` You earned ${minigameResult.feathers} feathers.`}
        </p>
        <Button kind="primary" data-autofocus onClick={() => set({ minigameResult: null })}>
          Done
        </Button>
      </Dialog>
    );
  if (!minigame) return null;
  const quit = (): void => {
    getClient()?.send({ t: 'quit-minigame' });
    set({ minigame: null });
  };
  return (
    <Dialog title={MINIGAME_NAMES[minigame.game]} onClose={quit}>
      {(minigame.game === 'quiz' || minigame.game === 'focus') && <Cards view={minigame} />}
      {minigame.game === 'debug' && <Signals view={minigame} />}
      {minigame.game === 'workout' && <Tempo view={minigame} />}
    </Dialog>
  );
}
