import type { Appearance } from './appearance';

/**
 * The people anybody can look like. Every one is a face with hair, and an outfit; any face can
 * wear any outfit cut for the same build. `scripts/assets/avatars.ts` makes the models, and a test
 * compares this list with what it wrote.
 */
export interface PersonCard {
  id: PersonId;
  /** Which cut of clothes fits. */
  cut: 'f' | 'm';
  /** What the editor calls the face, the hair on it, and the outfit. */
  face: string;
  outfit: string;
  /** Nearest entry in the lists of skin tones and hair colours. */
  skin: number;
  hair: number;
  age: 'young' | 'older';
  /** Clothes for work, or for a robe or a hat that belongs to the head, are never handed out at random. */
  formal?: boolean;
  /** This face comes with something on the head. */
  covered?: boolean;
}

const card = (
  id: PersonId,
  face: string,
  outfit: string,
  skin: number,
  hair: number,
  more: Partial<PersonCard> = {},
): PersonCard => ({
  id,
  cut: id[0] as 'f' | 'm',
  face,
  outfit,
  skin,
  hair,
  age: 'young',
  ...more,
});

export const PERSON_IDS = [
  'f-adult-01',
  'f-adult-02',
  'f-adult-03',
  'f-adult-04',
  'f-adult-05',
  'f-adult-06',
  'f-adult-07',
  'f-adult-08',
  'f-adult-09',
  'f-adult-11',
  'f-adult-12',
  'f-adult-13',
  'f-adult-14',
  'f-adult-15',
  'f-adult-17',
  'f-party-02',
  'f-business-01',
  'f-business-02',
  'f-medical-01',
  'f-chef-01',
  'm-adult-01',
  'm-adult-02',
  'm-adult-03',
  'm-adult-04',
  'm-adult-05',
  'm-adult-06',
  'm-adult-07',
  'm-adult-08',
  'm-adult-09',
  'm-adult-10',
  'm-adult-11',
  'm-adult-12',
  'm-adult-13',
  'm-adult-14',
  'm-adult-16',
  'm-adult-17',
  'm-adult-18',
  'm-adult-20',
  'm-business-01',
  'm-business-04',
  'm-business-06',
  'm-business-07',
  'm-medical-03',
  'm-delivery-01',
] as const;
export type PersonId = (typeof PERSON_IDS)[number];

export const PEOPLE: readonly PersonCard[] = [
  card('f-adult-01', 'Blonde, tied back', 'Pink shirt and jeans', 1, 5),
  card('f-adult-02', 'Dark hair, tied back', 'Pale tee and denim skirt', 1, 1),
  card('f-adult-03', 'Black, swept over', 'Purple halter and trousers', 3, 0),
  card('f-adult-04', 'Blonde crop', 'Leather jacket and cargo trousers', 1, 5),
  card('f-adult-05', 'Black bob', 'Pink blazer and jeans', 2, 0),
  card('f-adult-06', 'Headscarf', 'Long robe', 3, 0, { formal: true, covered: true }),
  card('f-adult-07', 'Auburn, tied back', 'Brown jacket and jeans', 1, 2),
  card('f-adult-08', 'Brown, side ponytail', 'Grey print tee and jeans', 1, 2),
  card('f-adult-09', 'Short brown', 'Long cardigan and trousers', 2, 2),
  card('f-adult-11', 'Dark updo', 'Brown wrap dress and boots', 4, 0),
  card('f-adult-12', 'Dark red, full fringe', 'Zip hoodie and denim shorts', 1, 1),
  card('f-adult-13', 'Short blonde', 'Grey waistcoat and jeans', 2, 5),
  card('f-adult-14', 'Long light brown', 'Blazer and dark jeans', 2, 3),
  card('f-adult-15', 'Brown, tied back', 'Violet shirt and skirt', 2, 2),
  card('f-adult-17', 'Blonde knot', 'Green tee and pale jeans', 1, 4),
  card('f-party-02', 'Dark curls', 'Patterned dress', 5, 0),
  card('f-business-01', 'Black, pinned up', 'Dark suit', 5, 0, { formal: true }),
  card('f-business-02', 'Blonde bob', 'Burgundy suit', 2, 5, { formal: true, age: 'older' }),
  card('f-medical-01', 'Dark, tied back', 'White scrubs', 4, 0, { formal: true }),
  card('f-chef-01', 'Under a cook’s hat', 'Cook’s whites', 3, 0, { formal: true, covered: true }),
  card('m-adult-01', 'Long brown fringe', 'Striped polo and shorts', 2, 2),
  card('m-adult-02', 'Dark curls', 'Beige sweater and trousers', 1, 1),
  card('m-adult-03', 'Grey, receding', 'Tweed jacket and trousers', 2, 7, {
    age: 'older',
    formal: true,
  }),
  card('m-adult-04', 'Black curls and beard', 'Layered hoodie and trousers', 6, 0),
  card('m-adult-05', 'Dark hair, grey beard', 'Field waistcoat', 2, 7, { age: 'older' }),
  card('m-adult-06', 'Wavy brown', 'Red shirt and dark jeans', 1, 2),
  card('m-adult-07', 'Brown curls', 'Grey jacket and jeans', 3, 2),
  card('m-adult-08', 'Short brown', 'Blue shirt and dark jeans', 2, 2),
  card('m-adult-09', 'Straight black', 'Dark tee and jeans', 2, 0),
  card('m-adult-10', 'Black, parted', 'Red track jacket', 4, 0),
  card('m-adult-11', 'Neat brown', 'Dark tee and pale jeans', 2, 2),
  card('m-adult-12', 'Short black', 'Denim jacket and jeans', 7, 0),
  card('m-adult-13', 'Brown, receding', 'Argyle sweater', 2, 2, { age: 'older' }),
  card('m-adult-14', 'Brown, thinning', 'Grey shirt and khakis', 2, 1, { age: 'older' }),
  card('m-adult-16', 'Blond crop', 'Blue tee and jeans', 1, 4),
  card('m-adult-17', 'Cap and goatee', 'Blue and white track jacket', 4, 0, { covered: true }),
  card('m-adult-18', 'Hood up', 'Grey hoodie', 8, 0, { covered: true }),
  card('m-adult-20', 'Short dark brown', 'Brown sweater and jeans', 1, 1),
  card('m-business-01', 'Dark, side parting', 'Black suit and tie', 1, 0, { formal: true }),
  card('m-business-04', 'Shaved', 'Suit waistcoat', 2, 1, { formal: true, age: 'older' }),
  card('m-business-06', 'Neat black', 'White shirt and trousers', 3, 0, { formal: true }),
  card('m-business-07', 'White, thinning', 'White shirt and jeans', 2, 8, {
    age: 'older',
    formal: true,
  }),
  card('m-medical-03', 'Brown, moustache', 'White coat', 2, 2, { formal: true, age: 'older' }),
  card('m-delivery-01', 'Cap and full beard', 'Red flannel shirt', 2, 1, { covered: true }),
];

const byId = new Map(PEOPLE.map((person) => [person.id, person]));
export const personCard = (id: PersonId): PersonCard => byId.get(id)!;

/** Outfits closest to what a look from before 5.0 wore. */
const OUTFITS: Record<'f' | 'm', Record<string, PersonId>> = {
  f: {
    jacket: 'f-adult-04',
    varsity: 'f-adult-07',
    'button-up': 'f-adult-01',
    hoodie: 'f-adult-12',
    sweater: 'f-adult-09',
    tank: 'f-adult-03',
    tee: 'f-adult-17',
    'fitted-tee': 'f-adult-08',
    'long-sleeve': 'f-adult-14',
    raglan: 'f-adult-08',
    skirt: 'f-adult-02',
    'long-skirt': 'f-adult-15',
    dress: 'f-party-02',
    'long-dress': 'f-adult-11',
  },
  m: {
    jacket: 'm-adult-07',
    varsity: 'm-adult-10',
    'button-up': 'm-adult-08',
    hoodie: 'm-adult-04',
    sweater: 'm-adult-20',
    tank: 'm-adult-09',
    tee: 'm-adult-16',
    'fitted-tee': 'm-adult-11',
    'long-sleeve': 'm-adult-06',
    raglan: 'm-adult-17',
    shorts: 'm-adult-01',
  },
};

/**
 * Who somebody looks like. Looks saved before 5.0 name nobody, so they get the face closest to the
 * skin and hair they chose, and clothes of the same kind; the colours they picked stay theirs.
 */
export function likeness(look: Appearance): { person: PersonId; outfit: PersonId } {
  if (look.person) return { person: look.person, outfit: look.outfit ?? look.person };
  const cut =
    look.frame === 'feminine' || (look.frame === 'neutral' && look.face % 2 === 0) ? 'f' : 'm';
  const beard = look.detail === 'beard' || look.detail === 'moustache';
  let person: PersonCard = PEOPLE[0];
  let least = Infinity;
  PEOPLE.forEach((one, i) => {
    if (one.cut !== cut || one.covered) return;
    const cost =
      Math.abs(one.skin - look.skin) +
      (one.hair === look.hairColor ? 0 : 0.8) +
      (one.age === look.age ? 0 : 6) +
      (beard && /beard|moustache/.test(one.face) ? -1.5 : 0) +
      ((i * 7 + look.face * 5) % 16) * 0.12;
    if (cost >= least) return;
    least = cost;
    person = one;
  });
  const kinds = OUTFITS[cut];
  return { person: person.id, outfit: kinds[look.bottom] ?? kinds[look.top] ?? person.id };
}
