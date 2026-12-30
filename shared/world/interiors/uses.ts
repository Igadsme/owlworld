import type { FurnitureKind } from '../furniture';
import type { Furniture } from './types';

type Use = NonNullable<Furniture['interact']>;

const inspect = (label: string, prompt: string, tag: string, texts: readonly string[]) =>
  ({ label, prompt, tag, texts }) as const;

/** Things people can look at or try. The words are ours; the texts vary from piece to piece. */
const LOOKS: Partial<Record<FurnitureKind, ReturnType<typeof inspect>>> = {
  whiteboard: inspect('Whiteboard', 'Read', 'whiteboard', [
    'Do not erase! Underlined three times, next to an empty box.',
    'A half-finished proof. The last line says: "clearly".',
    'Office hours moved to Thursday. Somebody has drawn an owl under it.',
    'A list of group names. Group four is called "Group Five".',
    'Remember: units! And below it, in another hand: 7 what?',
  ]),
  'projector-screen': inspect('Slides', 'Read', 'slides', [
    'Slide 14 of 92. "In summary," it begins, with hope.',
    'Today: how to read a graph. The graph has no labels.',
    'Questions so far? The slide has been up since the last class.',
    'Reading for next week: chapters 3 to 5. The good one is chapter 4.',
  ]),
  bookshelf: inspect('Bookshelf', 'Browse', 'bookshelf', [
    '"Bridges That Stayed Up". Well thumbed, and a little smug.',
    '"A Short History of Long Books", in three volumes.',
    '"Statistics for People Who Are Probably Fine". Four copies, all checked out twice.',
    '"Field Guide to Campus Squirrels". Someone has added names in pencil.',
    '"Introduction to Introductions". The preface is excellent.',
    '"Weather You Can Explain". A maple leaf marks chapter six.',
  ]),
  locker: inspect('Lockers', 'Try a door', 'locker', [
    'Locked, like the other five. A sock hangs out of the last one.',
    'This one is open. It holds a towel, a single shoe, and an apology.',
    'The dial turns with a nice click. It is not your combination.',
  ]),
  skeleton: inspect('Skeleton model', 'Say hello', 'skeleton', [
    'His name tag says Mr. Bones. All 206 are plastic and accounted for.',
  ]),
  'exam-bed': inspect('Practice bed', 'Check the monitor', 'exam-bed', [
    'Heart rate 72, steady. The patient is a training doll and has never felt better.',
    'The monitor runs a practice case: mild fever, very dramatic.',
  ]),
  'robot-cell': inspect('Robot arm', 'Watch it work', 'robot', [
    'It stacks three blocks, considers them, and starts again.',
    'The lamp is green. The arm waves, or it is recalibrating.',
  ]),
  'microscope-bench': inspect('Microscope', 'Look through it', 'microscope', [
    'Onion cells, neat as brickwork.',
    'A drop of pond water. Something with many legs is late for class.',
    'Mostly your own eyelashes. Then, suddenly, pollen.',
  ]),
  'fume-hood': inspect('Fume hood', 'Look inside', 'fume-hood', [
    'The fan hums. A flask of something blue is labelled "blue, do not drink".',
  ]),
  'model-table': inspect('Site model', 'Look closer', 'model', [
    'White card at 1 to 500. The trees are the best part, and the student knows it.',
  ]),
  'drafting-table': inspect('Drawing board', 'Look closer', 'drawing', [
    'A section through a stair. Every step is the same height, which took all night.',
    'A tiny house with a very large window.',
  ]),
  'ball-rack': inspect('Ball rack', 'Spin one', 'ball-rack', [
    'You spin a ball on your finger for almost a whole second.',
  ]),
  printer: inspect('Printer', 'Check it', 'printer', [
    'Tray 2 is empty. Tray 2 has always been empty.',
    'It prints a test page, proudly.',
  ]),
  washer: inspect('Washing machine', 'Look in', 'washer', [
    'Eleven minutes left. It has said that for a while.',
  ]),
  tv: inspect('Screen', 'Watch', 'screen', [
    'Campus news, without sound. The weather is right, more or less.',
  ]),
};

/** Machines that start the workout minigame. */
const WORKOUTS: Partial<Record<FurnitureKind, readonly [label: string, prompt: string]>> = {
  rower: ['Rowing machine', 'Row'],
  bike: ['Exercise bike', 'Ride'],
  'squat-rack': ['Squat rack', 'Lift'],
  'cable-machine': ['Cable machine', 'Train'],
};

/** What can be done with a piece that its room gave no special use. */
export function usesOf(kind: FurnitureKind, seed: number): Use | null {
  if (kind === 'water-fountain')
    return {
      kind: 'food',
      label: 'Water fountain',
      prompt: 'Fill a bottle',
      item: 'water',
      tag: 'fountain',
    };
  const workout = WORKOUTS[kind];
  if (workout)
    return {
      kind: 'station',
      label: workout[0],
      prompt: workout[1],
      minigame: 'workout',
      tag: 'workout',
    };
  const look = LOOKS[kind];
  if (!look) return null;
  const { texts, ...rest } = look;
  return { kind: 'inspect', ...rest, text: texts[seed % texts.length] };
}
