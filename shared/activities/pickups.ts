import type { ZoneId } from '../world/types';

export interface Pickup {
  id: string;
  zone: ZoneId;
  x: number;
  z: number;
  /** Storey indoors, 0 outside. */
  floor: number;
  kind: 'feather' | 'lost';
  label: string;
  item?: string;
  /** Only visible while this quest is active. */
  quest?: string;
}

const feather = (index: number, zone: ZoneId, x: number, z: number, floor = 0): Pickup => ({
  id: `feather:${index}`,
  zone,
  x,
  z,
  floor,
  kind: 'feather',
  label: 'Golden feather',
});

export const PICKUPS: Pickup[] = [
  feather(1, 'kennesaw', -188.5, -127.5),
  feather(2, 'kennesaw', 95.5, 20.5),
  feather(3, 'kennesaw', -140.5, 38.5),
  feather(4, 'kennesaw', -26.5, -569.5),
  feather(5, 'marietta', 47.5, -261.5),
  feather(6, 'marietta', -299.5, 30.5),
  feather(7, 'marietta', 50.5, -97.5),
  feather(8, 'marietta', -59.5, 65.5),
  feather(9, 'kennesaw/sturgis-library', 14.4, -12.2, 1),
  feather(10, 'kennesaw/siegel-recreation-center', 40.5, 2.2),
  feather(11, 'marietta/engineering-technology-center', 14.6, -13.9),
  feather(12, 'marietta/wilson-student-center', 12.4, -12, 1),
  {
    id: 'lost:keys',
    zone: 'kennesaw',
    x: -149.5,
    z: -94.5,
    floor: 0,
    kind: 'lost',
    label: 'Jingly keys',
    item: 'lost-keys',
    quest: 'lost-and-found',
  },
  {
    id: 'lost:headphones',
    zone: 'kennesaw',
    x: -189.5,
    z: -99.5,
    floor: 0,
    kind: 'lost',
    label: 'Lone headphones',
    item: 'lost-headphones',
    quest: 'lost-and-found',
  },
  {
    id: 'lost:sketchbook',
    zone: 'kennesaw',
    x: 60.5,
    z: -13.5,
    floor: 0,
    kind: 'lost',
    label: 'Sketchbook',
    item: 'lost-sketchbook',
    quest: 'lost-and-found',
  },
];

export const FEATHER_COUNT = PICKUPS.filter((pickup) => pickup.kind === 'feather').length;
