import type { ZoneId } from '../world/types';

export interface Pickup {
  id: string;
  zone: ZoneId;
  x: number;
  z: number;
  kind: 'feather' | 'lost';
  label: string;
  item?: string;
  /** Only visible while this quest is active. */
  quest?: string;
}

const feather = (index: number, zone: ZoneId, x: number, z: number): Pickup => ({
  id: `feather:${index}`,
  zone,
  x,
  z,
  kind: 'feather',
  label: 'Golden feather',
});

export const PICKUPS: Pickup[] = [
  feather(1, 'campus', -24, -18.5),
  feather(2, 'campus', 125, -36),
  feather(3, 'campus', 97, -109),
  feather(4, 'campus', -136, 74),
  feather(5, 'campus', 16, 62),
  feather(6, 'campus', -128, -70),
  feather(7, 'campus', 134, 30),
  feather(8, 'campus', 28, -56),
  feather(9, 'library', 17, -8),
  feather(10, 'recreation', 17, 12.6),
  feather(11, 'innovation', 14, -4),
  feather(12, 'union', -15.6, 11.6),
  {
    id: 'lost:keys',
    zone: 'campus',
    x: -89,
    z: 66,
    kind: 'lost',
    label: 'Jingly keys',
    item: 'lost-keys',
    quest: 'lost-and-found',
  },
  {
    id: 'lost:headphones',
    zone: 'campus',
    x: 94,
    z: -30,
    kind: 'lost',
    label: 'Lone headphones',
    item: 'lost-headphones',
    quest: 'lost-and-found',
  },
  {
    id: 'lost:sketchbook',
    zone: 'campus',
    x: -24,
    z: 68.5,
    kind: 'lost',
    label: 'Sketchbook',
    item: 'lost-sketchbook',
    quest: 'lost-and-found',
  },
];

export const FEATHER_COUNT = PICKUPS.filter((pickup) => pickup.kind === 'feather').length;
