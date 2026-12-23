export type AppPhase = 'BOOTING' | 'LOADING' | 'MAIN_MENU' | 'PLAYING' | 'PAUSED' | 'ERROR';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type MovementState = 'idle' | 'walking' | 'running' | 'jumping' | 'falling' | 'landing';

export interface Settings {
  graphicsQuality: GraphicsQuality;
  mouseSensitivity: number;
  cameraDistance: number;
  shadows: boolean;
}

export interface PlayerSnapshot {
  position: [number, number, number];
  movementState: MovementState;
  grounded: boolean;
}
