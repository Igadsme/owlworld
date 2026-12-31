import { useEffect, useRef, useState } from 'react';
import {
  AGES,
  BACKWEAR,
  BODY_TYPES,
  BOTTOM_STYLES,
  BROW_SHAPES,
  CLOTH_COLORS,
  EYE_COLORS,
  EYE_SHAPES,
  EYEWEAR,
  FACE_DETAILS,
  FACES,
  FRAMES,
  HAIR_COLORS,
  HAIR_STYLES,
  WRISTWEAR,
  HEADWEAR,
  LOCKED_WEARABLES,
  MOUTH_SHAPES,
  NOSE_SHAPES,
  randomAppearance,
  SHOE_STYLES,
  SKIN_TONES,
  TOP_STYLES,
  type Appearance,
} from '../../shared/core/appearance';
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
}: {
  label: string;
  colors: readonly string[];
  names: readonly string[];
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>
        {label} <span>{names[value]}</span>
      </legend>
      <div className="swatches">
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
              checked={value === i}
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

type Section = 'body' | 'face' | 'hair' | 'clothes' | 'extras';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'body', label: 'Body' },
  { id: 'face', label: 'Face' },
  { id: 'hair', label: 'Hair' },
  { id: 'clothes', label: 'Clothes' },
  { id: 'extras', label: 'Extras' },
];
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
  const [section, setSection] = useState<Section>('body');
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
  const [close, setClose] = useState(false);
  const [light, setLight] = useState<PreviewLight>('studio');
  useEffect(() => setClose(section === 'face' || section === 'hair'), [section]);
  useEffect(() => preview.current?.setFocus(close ? 'face' : 'body'), [close]);
  useEffect(() => preview.current?.setLight(light), [light]);
  const set = (patch: Partial<Appearance>): void => onChange({ ...look, ...patch });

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
          {section === 'body' && (
            <>
              <Swatches
                label="Skin tone"
                colors={SKIN_TONES}
                names={COLOR_NAMES.skin}
                value={look.skin}
                onChange={(skin) => set({ skin })}
              />
              <Choices
                label="Frame"
                options={FRAMES}
                value={look.frame}
                onChange={(frame) => set({ frame })}
              />
              <Choices
                label="Age"
                options={AGES}
                value={look.age}
                onChange={(age) => set({ age })}
              />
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
                format={(value) => `${Math.round(value * 170)} cm`}
                onChange={(height) => set({ height })}
              />
            </>
          )}
          {section === 'face' && (
            <>
              <Slider
                label="Face shape"
                value={look.face + 1}
                min={1}
                max={FACES}
                step={1}
                format={(value) => `${value} of ${FACES}`}
                onChange={(value) => set({ face: value - 1 })}
              />
              <Choices
                label="Eyes"
                options={EYE_SHAPES}
                value={look.eyes}
                onChange={(eyes) => set({ eyes })}
              />
              <Swatches
                label="Eye color"
                colors={EYE_COLORS}
                names={COLOR_NAMES.eye}
                value={look.eyeColor}
                onChange={(eyeColor) => set({ eyeColor })}
              />
              <Choices
                label="Brows"
                options={BROW_SHAPES}
                value={look.brows}
                onChange={(brows) => set({ brows })}
              />
              <Choices
                label="Nose"
                options={NOSE_SHAPES}
                value={look.nose}
                onChange={(nose) => set({ nose })}
              />
              <Choices
                label="Mouth"
                options={MOUTH_SHAPES}
                value={look.mouth}
                onChange={(mouth) => set({ mouth })}
              />
              <Choices
                label="Details"
                options={FACE_DETAILS}
                value={look.detail}
                onChange={(detail) => set({ detail })}
              />
            </>
          )}
          {section === 'hair' && (
            <>
              <Choices
                label="Hairstyle"
                options={HAIR_STYLES}
                value={look.hair}
                onChange={(hair) => set({ hair })}
              />
              <Swatches
                label="Hair color"
                colors={HAIR_COLORS}
                names={COLOR_NAMES.hair}
                value={look.hairColor}
                onChange={(hairColor) => set({ hairColor })}
              />
            </>
          )}
          {section === 'clothes' && (
            <>
              <Outfits look={look} onChange={onChange} inventory={inventory} />
              <Choices
                label="Top"
                options={TOP_STYLES}
                value={look.top}
                onChange={(top) => set({ top })}
              />
              <Swatches
                label="Top color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.topColor}
                onChange={(topColor) => set({ topColor })}
              />
              <Swatches
                label="Accent color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.accentColor}
                onChange={(accentColor) => set({ accentColor })}
              />
              <Choices
                label="Bottom"
                options={BOTTOM_STYLES}
                value={look.bottom}
                onChange={(bottom) => set({ bottom })}
              />
              <Swatches
                label="Bottom color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.bottomColor}
                onChange={(bottomColor) => set({ bottomColor })}
              />
              <Choices
                label="Shoes"
                options={SHOE_STYLES}
                value={look.shoes}
                onChange={(shoes) => set({ shoes })}
              />
              <Swatches
                label="Shoe color"
                colors={CLOTH_COLORS}
                names={COLOR_NAMES.cloth}
                value={look.shoeColor}
                onChange={(shoeColor) => set({ shoeColor })}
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
