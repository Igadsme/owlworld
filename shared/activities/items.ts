export type ItemKind = 'food' | 'wearable' | 'keepsake' | 'quest' | 'book';

export interface Item {
  id: string;
  name: string;
  kind: ItemKind;
  blurb: string;
  /** Price in feathers; undefined when it cannot be bought. */
  price?: number;
  maxStack: number;
}

const item = (
  id: string,
  name: string,
  kind: ItemKind,
  blurb: string,
  price?: number,
  maxStack = kind === 'food' ? 5 : 1,
): Item => ({ id, name, kind, blurb, maxStack, ...(price === undefined ? {} : { price }) });

export const ITEMS: Item[] = [
  item('coffee', 'Cart Coffee', 'food', 'Strong enough to file taxes.'),
  item('pretzel', 'Warm Pretzel', 'food', 'Salt distribution: ambitious.'),
  item('smoothie', 'Mango Smoothie', 'food', 'Technically a fruit serving.'),
  item('chips', 'Bag of Chips', 'food', 'Mostly air. Still good.'),
  item('pasta', 'Bowl of Pasta', 'food', 'Today: something red.'),
  item('burger', 'Grill Burger', 'food', 'Off the grill four minutes ago.'),
  item('salad', 'Big Salad', 'food', 'You feel responsible.'),
  item('pie', 'Slice of Pie', 'food', 'Peach, obviously.'),
  item('pizza', 'Slice of Pizza', 'food', 'It folds. That is how you know.'),
  item('muffin', 'Blueberry Muffin', 'food', 'Breakfast, or cake with a permit.'),
  item('soda', 'Cup of Soda', 'food', 'You mixed three kinds. Bold.'),
  item('juice', 'Orange Juice', 'food', 'Pulp level: negotiable.'),
  item('water', 'Water Bottle', 'food', 'Hydration achieved.'),
  item('library-book', 'The Secret Life of Owls', 'book', 'Due back in two weeks.'),
  item('notebook', 'Dot-Grid Notebook', 'keepsake', 'Full of excellent intentions.', 20),
  item('postcard', 'Campus Postcard', 'keepsake', 'The clock tower at sunset.', 10),
  item('mug', 'Owl Mug', 'keepsake', 'Holds exactly one all-nighter.', 35),
  item('bucket-hat', 'Bucket Hat', 'wearable', 'Shade, but make it fashion.', 60),
  item('sunglasses', 'Sunglasses', 'wearable', 'For the 8 AM lecture.', 50),
  item('scarf', 'Marigold Scarf', 'wearable', 'It drops to 60 degrees sometimes.', 45),
  item('owl-ears', 'Owl Ears', 'wearable', 'Feathery headband. Zero extra hearing.', 90),
  item('owl-wings', 'Owl Wings', 'wearable', 'Earned by finding every golden feather.'),
  item('grad-cap', 'Honorary Grad Cap', 'wearable', 'Earned by finishing Campus Orientation.'),
  item('student-id', 'Student ID', 'keepsake', 'The photo is not your best work.'),
  item('sticker', 'Owl Sticker', 'keepsake', 'Awarded for quiz excellence.', undefined, 99),
  item('lost-keys', 'Jingly Keys', 'quest', 'Someone cannot get into their car.'),
  item('lost-headphones', 'Lone Headphones', 'quest', 'Still playing lo-fi.'),
  item('lost-sketchbook', 'Sketchbook', 'quest', 'Forty drawings of the same squirrel.'),
  item('sealed-letter', 'Sealed Letter', 'quest', 'For Professor Okafor. Do not bend.'),
  item('trophy', 'Tiny Trophy', 'keepsake', 'For one honest goal at Northside Pitch.'),
];

const byId = new Map(ITEMS.map((entry) => [entry.id, entry]));
export const getItem = (id: string): Item | undefined => byId.get(id);
export const SHOP_ITEMS = ITEMS.filter((entry) => entry.price !== undefined);

export type Inventory = Record<string, number>;

export function addItem(inventory: Inventory, id: string, quantity = 1): Inventory {
  const definition = getItem(id);
  if (!definition || quantity <= 0) return inventory;
  const next = Math.min(definition.maxStack, (inventory[id] ?? 0) + quantity);
  return { ...inventory, [id]: next };
}

export function removeItem(inventory: Inventory, id: string, quantity = 1): Inventory | null {
  const owned = inventory[id] ?? 0;
  if (quantity <= 0 || owned < quantity) return null;
  const next = { ...inventory };
  if (owned === quantity) delete next[id];
  else next[id] = owned - quantity;
  return next;
}
