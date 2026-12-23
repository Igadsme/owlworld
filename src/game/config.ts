import type { Settings } from '../types/game';

export const WORLD = {
  width: 90,
  depth: 70,
  spawn: [0, 1.1, 18] as [number, number, number],
  gravity: -22,
  walkSpeed: 5,
  sprintSpeed: 9,
  jumpVelocity: 8.5,
  playerRadius: 0.42,
  playerHeight: 1.8,
  cameraDistance: 7,
  cameraHeight: 3.2,
};

export const DEFAULT_SETTINGS: Settings = {
  graphicsQuality: 'high',
  mouseSensitivity: 0.85,
  cameraDistance: WORLD.cameraDistance,
  shadows: true,
};

export const BUILDINGS = [
  {
    name: 'Founders Hall',
    position: [-22, 3, -15] as [number, number, number],
    size: [16, 6, 12] as [number, number, number],
    color: '#c9b98d',
  },
  {
    name: 'Learning Commons',
    position: [19, 3.5, -18] as [number, number, number],
    size: [20, 7, 11] as [number, number, number],
    color: '#b9c5bf',
  },
  {
    name: 'The Lantern',
    position: [0, 4, -29] as [number, number, number],
    size: [13, 8, 13] as [number, number, number],
    color: '#d6a04a',
  },
  {
    name: 'Arts Pavilion',
    position: [-30, 2.5, 12] as [number, number, number],
    size: [12, 5, 10] as [number, number, number],
    color: '#9ba9b2',
  },
  {
    name: 'Student Union',
    position: [27, 3, 10] as [number, number, number],
    size: [17, 6, 13] as [number, number, number],
    color: '#c7a77b',
  },
  {
    name: 'Innovation Lab',
    position: [18, 2.5, 29] as [number, number, number],
    size: [16, 5, 10] as [number, number, number],
    color: '#8eabb2',
  },
];

export const BUILDING_COLLIDERS = BUILDINGS.map(({ position, size }) => ({
  x: position[0],
  z: position[2],
  halfX: size[0] / 2,
  halfZ: size[2] / 2,
}));
