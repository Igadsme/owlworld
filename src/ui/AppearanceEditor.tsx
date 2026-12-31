import { useEffect, useRef, useState } from 'react';
import {
  BACKWEAR,
  BODY_TYPES,
  CLOTH_COLORS,
  EYE_COLORS,
  EYEWEAR,
  HAIR_COLORS,
  WRISTWEAR,
  HEADWEAR,
  LOCKED_WEARABLES,
  randomAppearance,
  SKIN_TONES,
  type Appearance,
  type Keep,
} from '../../shared/core/appearance';
import { likeness, PEOPLE, personCard, type PersonId } from '../../shared/core/people';
import type { Inventory } from '../../shared/activities/items';
import type { ClipName } from '../game/character/poses';
import { Preview, type PreviewLight } from '../game/scene/Preview';
import {
  keepOutfit,
  OUTFIT_LIMIT,
  OUTFIT_NAME,
  readOutfits,
  wearOutfit,
  writeOutfits,
  type Outfit,
} from '../state/outfits';
import { useGameStore } from '../state/store';
import { Icon } from './icons';
import { Button, Slider, Tabs } from './kit';

const title = (value: string): string =>
  (value.charAt(0).toUpperCase() + value.slice(1)).replace(/-/g, ' ');

const COLOR_NAMES: Record<string, readonly string[]> = {
  skin: [
    'Porcelain',
    'Fair',
    'Light',
    'Beige',
    'Tan',
    'Caramel',
    'Chestnut',
    'Umber',
    'Espresso',
    'Deep',
  ],
  hair: [
    'Black',
    'Dark brown',
    'Brown',
    'Light brown',
    'Dark blond',
    'Blond',
    'Copper',
    'Grey',
    'Silver',
    'Teal',
    'Violet',
    'Pink',
  ],
  cloth: [
    'Cream',
    'Charcoal',
    'Slate',
    'Brick',
    'Rust',
    'Mustard',
    'Olive',
    'Teal',
    'Sky',
    'Navy',
    'Plum',
    'Rose',
    'Brown',
    'Sand',
  ],
  eye: ['Dark brown', 'Brown', 'Green', 'Blue', 'Grey', 'Black'],
};

function Swatches({
  label,
  colors,
  names,
  value,
  onChange,
  asIs,
}: {
  label: string;
  colors: readonly string[];
  names: readonly string[];
  value: number;
  onChange: (value: number) => void;
  /** Lets somebody keep the colour in the photograph. */
  asIs?: { kept: boolean; keep: () => void };
}) {
  return (
    <fieldset className="choice">
      <legend>
        {label} <span>{asIs?.kept ? 'Natural' : names[value]}</span>
      </legend>
      <div className="swatches">
        {asIs && (
          <label className="swatch is-natural" title="Natural">
            <input
              type="radio"
              name={label}
              checked={asIs.kept}
              onChange={asIs.keep}
              aria-label="Natural"
            />
          </label>
        )}
        {colors.map((color, i) => (
          <label
            key={color}
            className="swatch"
            style={{ '--swatch': color } as React.CSSProperties}
            title={names[i]}
          >
            <input
              type="radio"
              name={label}
              checked={!asIs?.kept && value === i}
              onChange={() => onChange(i)}
              aria-label={names[i]}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  inventory,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  inventory?: Inventory;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="chips">
        {options.map((option) => {
          const item = LOCKED_WEARABLES[option];
          const locked = Boolean(item && inventory && !inventory[item]);
          return (
            <label
              key={option}
              className={`chip ${locked ? 'is-locked' : ''}`}
              title={locked ? 'Buy or earn this on campus first' : undefined}
            >
              <input
                type="radio"
                name={label}
                checked={value === option}
                disabled={locked}
                onChange={() => onChange(option)}
              />
              <span>{title(option)}</span>
              {locked && <span className="sr-only">, not unlocked yet</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Photographs of everybody, eleven to a row, in the order of PEOPLE. */
const ACROSS = 11;
function Portraits({
  label,
  kind,
  people,
  value,
  onChange,
}: {
  label: string;
  kind: 'face' | 'outfit';
  people: readonly PersonId[];
  value: PersonId;
  onChange: (value: PersonId) => void;
}) {
  const down = Math.ceil(PEOPLE.length / ACROSS);
  return (
    <fieldset className="choice">
      <legend>
        {label} <span>{personCard(value)[kind]}</span>
      </legend>
      <div className={`portraits is-${kind}`}>
        {people.map((id) => {
          const at = PEOPLE.findIndex((person) => person.id === id);
          return (
            <label key={id} className="portrait" title={personCard(id)[kind]}>
              <input
                type="radio"
                name={label}
                checked={value === id}
                onChange={() => onChange(id)}
                aria-label={personCard(id)[kind]}
              />
              <span
                style={{
                  backgroundPosition: `${((at % ACROSS) / (ACROSS - 1)) * 100}% ${
                    (Math.floor(at / ACROSS) / (down - 1)) * 100
                  }%`,
                }}
              />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

type Section = 'face' | 'body' | 'clothes' | 'extras';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'face', label: 'Face and hair' },
  { id: 'body', label: 'Body' },
  { id: 'clothes', label: 'Clothes' },
  { id: 'extras', label: 'Extras' },
];
const FITS: Record<'f' | 'm', readonly PersonId[]> = {
  f: PEOPLE.filter(({ cut }) => cut === 'f').map(({ id }) => id),
  m: PEOPLE.filter(({ cut }) => cut === 'm').map(({ id }) => id),
};
const EVERYBODY = PEOPLE.map(({ id }) => id);
const LIGHTS: { id: PreviewLight; label: string }[] = [
  { id: 'studio', label: 'Studio' },
  { id: 'noon', label: 'Noon' },
  { id: 'evening', label: 'Evening' },
  { id: 'night', label: 'Night' },
];
const POSES: { clip: ClipName; label: string }[] = [
  { clip: 'wave', label: 'Wave' },
  { clip: 'walking', label: 'Walk' },
  { clip: 'running', label: 'Run' },
  { clip: 'dance', label: 'Dance' },
];

/** Clothes kept under a name, to change into with one click. */
function Outfits({
  look,
  onChange,
  inventory,
}: {
  look: Appearance;
  onChange: (look: Appearance) => void;
  inventory: Inventory;
}) {
  const [outfits, setOutfits] = useState<readonly Outfit[]>(readOutfits);
  const [name, setName] = useState('');
  const change = (next: readonly Outfit[]): void => {
    setOutfits(next);
    writeOutfits(next);
  };
  const known = outfits.some((each) => each.name === name.trim());
  const full = outfits.length >= OUTFIT_LIMIT && !known;
  return (
    <fieldset className="choice">
      <legend>Your outfits</legend>
      {outfits.length === 0 && (
        <p className="field-hint">Name what you are wearing to change back into it later.</p>
      )}
      <ul className="outfits">
        {outfits.map((outfit) => (
          <li key={outfit.name}>
            <button
              type="button"
              className="chip-button"
              onClick={() => onChange(wearOutfit(look, outfit, inventory))}
            >
              {outfit.name}
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove outfit ${outfit.name}`}
              onClick={() => change(outfits.filter((each) => each !== outfit))}
            >
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
      <div className="outfit-new">
        <input
          type="text"
          aria-label="Outfit name"
          placeholder="Rainy day"
          maxLength={OUTFIT_NAME}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="button"
          className="chip-button"
          disabled={name.trim() === '' || full}
          onClick={() => {
            change(keepOutfit(outfits, name, look));
            setName('');
          }}
        >
          {known ? 'Replace outfit' : 'Keep outfit'}
        </button>
      </div>
      {full && <p className="field-hint">Remove an outfit to make room for another.</p>}
    </fieldset>
  );
}

/** Every look option beside a figure that changes as you click. */
export function AppearanceEditor({
  look,
  onChange,
  inventory,
  children,
}: {
  look: Appearance;
  onChange: (look: Appearance) => void;
  inventory: Inventory;
  children?: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<Preview | null>(null);
  const [section, setSection] = useState<Section>('face');
  const [broken, setBroken] = useState(false);
  const initial = useRef(look);
  useEffect(() => {
    if (!canvas.current) return;
    try {
      preview.current = new Preview(
        canvas.current,
        initial.current,
        !useGameStore.getState().softwareRenderer,
      );
    } catch {
      setBroken(true);
    }
    return () => {
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);
  useEffect(() => preview.current?.setLook(look), [look]);
  const [close, setClose] = useState(true);
  const [light, setLight] = useState<PreviewLight>('studio');
  useEffect(() => setClose(section === 'face'), [section]);
  useEffect(() => preview.current?.setFocus(close ? 'face' : 'body'), [close]);
  useEffect(() => preview.current?.setLight(light), [light]);
  // Looks from before 5.0 name nobody. The first change settles who they are.
  const { person, outfit } = likeness(look);
  const set = (patch: Partial<Appearance>): void => onChange({ ...look, person, outfit, ...patch });
  const keep = (part: Keep): void => set({ keep: [...new Set([...look.keep, part])] });
  /** Picks a colour for one part, which then no longer keeps its own. */
  const dye = (part: Keep, patch: Partial<Appearance>): void =>
    set({ ...patch, keep: look.keep.filter((each) => each !== part) });
  const asIs = (part: Keep) => ({ kept: look.keep.includes(part), keep: () => keep(part) });
  const { cut } = personCard(person);

  return (
    <div className="editor">
      <div className="editor-stage">
        <div className="editor-canvas">
          <canvas
            ref={canvas}
            role="img"
            aria-label="Preview of your character"
            data-testid="preview"
          />
          {broken && <p className="empty">The preview needs WebGL, but your choices still save.</p>}
        </div>
        <div className="editor-tools" role="group" aria-label="Preview controls">
          <button
            type="button"
            className="icon-button"
            aria-label="Turn left"
            onClick={() => preview.current?.turn(-0.7)}
          >
            <Icon name="turnLeft" />
          </button>
          {POSES.map((pose) => (
            <button
              key={pose.clip}
              type="button"
              className="chip-button"
              onClick={() => preview.current?.play(pose.clip)}
            >
              {pose.label}
            </button>
          ))}
          <button
            type="button"
            className="icon-button"
            aria-label="Turn right"
            onClick={() => preview.current?.turn(0.7)}
          >
            <Icon name="turnRight" />
          </button>
        </div>
        <div className="editor-tools" role="group" aria-label="View and light">
          <button
            type="button"
            className="chip-button"
            aria-pressed={close}
            onClick={() => setClose(!close)}
          >
            Close up
          </button>
          <label className="editor-light">
            Light
            <select
              value={light}
              onChange={(event) => setLight(event.target.value as PreviewLight)}
            >
              {LIGHTS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="editor-options">
        {children}
        <Tabs label="Character options" tabs={SECTIONS} value={section} onChange={setSection}>
          {section === 'face' && (
            <>
              <Portraits
                label="Face"
                kind="face"
                people={EVERYBODY}
                value={person}
                onChange={(next) =>
                  set({
                    person: next,
                    // Clothes are cut for one build, so a new build brings its own.
                    outfit: personCard(next).cut === cut ? outfit : next,
                    keep: [...new Set<Keep>([...look.keep, 'skin', 'hair', 'eyes'])],
                  })
                }
              />
              <Swatches
                label="Skin tone"
                colors={SKIN_TONES}
                names={COLOR_NAMES.skin}
                value={look.skin}
                onChange={(skin) => dye('skin', { skin })}
                asIs={asIs('skin')}
              />
              <Swatches
                label="Hair color"
                colors={HAIR_COLORS}
                names={COLOR_NAMES.hair}
                value={look.hairColor}
                onChange={(hairColor) => dye('hair', { hairColor })}
                asIs={asIs('hair')}
              />
              <Swatches
                label="Eye color"
                colors={EYE_COLORS}
                names={COLOR_NAMES.eye}
                value={look.eyeColor}
                onChange={(eyeColor) => dye('eyes', { eyeColor })}
                asIs={asIs('eyes')}
              />
            </>
          )}
          {section === 'body' && (
            <>
              <Choices
                label="Build"
                options={BODY_TYPES}
                value={look.body}
                onChange={(body) => set({ body })}
              />
              <Slider
                label="Height"
                value={look.height}
                min={0.92}
                max={1.08}
                step={0.01}
                format={(value) => `${Math.round(value * (cut === 'f' ? 172 : 180))} cm`}
                onChange={(height) => set({ height })}
              />
            </>
          )}
          {section === 'clothes' && (
            <>
              <Outfits
                look={{ ...look, person, outfit }}
                onChange={onChange}
                inventory={inventory}
              />
              <Portraits
                label="Outfit"
                kind="outfit"
                people={FITS[cut]}
                value={outfit}
                onChange={(next) =>
                  set({
                    outfit: next,
                    keep: [...new Set<Keep>([...look.keep, 'top', 'bottom', 'shoes'])],
                  })
                }
              />
              <Swatches
                label="Top color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.topColor}
                onChange={(topColor) => dye('top', { topColor })}
                asIs={asIs('top')}
              />
              <Swatches
                label="Bottom color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.bottomColor}
                onChange={(bottomColor) => dye('bottom', { bottomColor })}
                asIs={asIs('bottom')}
              />
              <Swatches
                label="Shoe color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.shoeColor}
                onChange={(shoeColor) => dye('shoes', { shoeColor })}
                asIs={asIs('shoes')}
              />
            </>
          )}
          {section === 'extras' && (
            <>
              <Choices
                label="Headwear"
                options={HEADWEAR}
                value={look.head}
                onChange={(head) => set({ head })}
                inventory={inventory}
              />
              <Choices
                label="Eyewear"
                options={EYEWEAR}
                value={look.eyewear}
                onChange={(eyewear) => set({ eyewear })}
                inventory={inventory}
              />
              <Choices
                label="On your back"
                options={BACKWEAR}
                value={look.back}
                onChange={(back) => set({ back })}
                inventory={inventory}
              />
              <Choices
                label="On your wrist"
                options={WRISTWEAR}
                value={look.wrist}
                onChange={(wrist) => set({ wrist })}
              />
              <Swatches
                label="Color of hats and bags"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.accentColor}
                onChange={(accentColor) => set({ accentColor })}
              />
              <p className="field-hint">
                Dimmed pieces are sold at the campus bookstore or earned from journal entries.
              </p>
            </>
          )}
        </Tabs>
        <Button
          kind="quiet"
          icon="shuffle"
          onClick={() => onChange(randomAppearance(Math.floor(Math.random() * 1e9)))}
        >
          Surprise me
        </Button>
      </div>
    </div>
  );
}
