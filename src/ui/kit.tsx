import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { RequestError } from '../net/api';
import { getAudio } from '../game/audio/AudioEngine';
import { Icon, type IconName } from './icons';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Moves focus in on open, keeps Tab inside, and gives focus back on close. */
export function useFocusTrap<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node;
    first?.focus({ preventScroll: true });
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (item) => item.offsetParent !== null,
      );
      if (items.length === 0) return;
      const at = document.activeElement;
      const last = items[items.length - 1];
      if (event.shiftKey && (at === items[0] || at === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && at === last) {
        event.preventDefault();
        items[0].focus();
      } else if (!node.contains(at)) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>('canvas.campus')?.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}

export function Dialog({
  title,
  children,
  onClose,
  size = 'medium',
  tone = 'paper',
  aside,
}: {
  title: string;
  children: ReactNode;
  onClose?: () => void;
  size?: 'small' | 'medium' | 'large';
  tone?: 'paper' | 'planner' | 'map' | 'note';
  aside?: ReactNode;
}) {
  const ref = useFocusTrap<HTMLDivElement>();
  const id = useId();
  return (
    <div className="scrim">
      <div
        ref={ref}
        className={`sheet sheet-${size} sheet-${tone}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
      >
        <header className="sheet-head">
          <h2 id={id}>{title}</h2>
          {aside}
          {onClose && (
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label={`Close ${title.toLowerCase()}`}
            >
              <Icon name="close" />
            </button>
          )}
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Button({
  kind = 'secondary',
  icon,
  busy,
  children,
  onClick,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'secondary' | 'quiet' | 'danger';
  icon?: IconName;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={`button button-${kind} ${className}`}
      aria-busy={busy || undefined}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        getAudio().unlock();
        onClick?.(event);
      }}
    >
      {icon && <Icon name={icon} size={18} />}
      <span>{children}</span>
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        {...input}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
      />
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="setting">
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && <p id={`${id}-hint`}>{hint}</p>}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="setting">
      <label htmlFor={id}>{label}</label>
      <div className="slider">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={format(value)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <output htmlFor={id}>{format(value)}</output>
      </div>
    </div>
  );
}

export function Select<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="setting">
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && <p id={`${id}-hint`}>{hint}</p>}
      </div>
      <select
        id={id}
        value={value}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Tabs with arrow-key movement, as the ARIA pattern expects. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
}: {
  label: string;
  tabs: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  const base = useId();
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = tabs.findIndex((tab) => tab.id === value);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : step
            ? (at + step + tabs.length) % tabs.length
            : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(tabs[next].id);
    document.getElementById(`${base}-tab-${tabs[next].id}`)?.focus();
  };
  return (
    <div className="tabs">
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`${base}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={tab.id === value}
            aria-controls={`${base}-panel`}
            tabIndex={tab.id === value ? 0 : -1}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
            {tab.count ? <span className="count">{tab.count}</span> : null}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-tab-${value}`}
        className="tab-panel"
        tabIndex={0}
      >
        {children}
      </div>
    </div>
  );
}

export interface Submission {
  busy: boolean;
  error: string | null;
  fields: Record<string, string>;
  run: (work: () => Promise<unknown>) => Promise<boolean>;
}

/**
 * Runs one request at a time and turns failures into messages next to the right field. Forms
 * ignore a second submit while one is running; lists of buttons pass `queue` so that answering two
 * requests quickly does both.
 */
export function useSubmit(mode: 'single' | 'queue' = 'single'): Submission {
  const [state, setState] = useState<Omit<Submission, 'run'>>({
    busy: false,
    error: null,
    fields: {},
  });
  const mounted = useRef(true);
  const active = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      if (active.current && mode === 'single') return false;
      const previous = active.current;
      let finish = (): void => undefined;
      const current = new Promise<void>((resolve) => (finish = resolve));
      active.current = current;
      await previous;
      setState({ busy: true, error: null, fields: {} });
      try {
        await work();
        if (mounted.current) setState({ busy: false, error: null, fields: {} });
        return true;
      } catch (error) {
        if (!mounted.current) return false;
        if (error instanceof RequestError) {
          const named = Object.keys(error.fields).length > 0;
          setState({ busy: false, error: named ? null : error.message, fields: error.fields });
        } else {
          console.error(error);
          setState({ busy: false, error: 'Something went wrong. Please try again.', fields: {} });
        }
        return false;
      } finally {
        if (active.current === current) active.current = null;
        finish();
      }
    },
    [mode],
  );
  return { ...state, run };
}

export function FormError({ children }: { children: string | null }) {
  return children ? (
    <p className="form-error" role="alert">
      {children}
    </p>
  ) : null;
}

/** Asks inline before something that cannot be undone. */
export function ConfirmButton({
  label,
  confirm,
  onConfirm,
  kind = 'quiet',
}: {
  label: string;
  confirm: string;
  onConfirm: () => void;
  kind?: 'quiet' | 'danger';
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button kind={kind} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  return (
    <span className="confirm" role="group" aria-label={confirm}>
      <span>{confirm}</span>
      <Button
        kind="danger"
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Yes
      </Button>
      <Button kind="quiet" onClick={() => setAsking(false)}>
        No
      </Button>
    </span>
  );
}

export const Key = ({ children }: { children: string }) => <kbd className="key">{children}</kbd>;

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
