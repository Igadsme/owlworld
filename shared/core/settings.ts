import { z } from 'zod';
import { bindingsSchema } from './bindings';

export const settingsSchema = z.object({
  graphicsQuality: z.enum(['low', 'medium', 'high', 'ultra']),
  shadows: z.enum(['off', 'low', 'high']),
  textures: z.enum(['low', 'high']),
  /** Corner shading, glow, haze, and film colours. */
  effects: z.enum(['off', 'low', 'high']),
  /** Smears the picture a little while the camera turns fast. */
  motionBlur: z.boolean(),
  dynamicResolution: z.boolean(),
  resolutionScale: z.number().min(0.5).max(1),
  frameLimit: z.union([z.literal(30), z.literal(60), z.literal(0)]),
  crowdDensity: z.enum(['off', 'low', 'medium', 'high']),
  mouseSensitivity: z.number().min(0.25).max(2),
  invertY: z.boolean(),
  cameraDistance: z.number().min(2.5).max(11),
  cameraView: z.enum(['third', 'first']),
  /** Which side of the character the camera looks past. */
  cameraSide: z.enum(['centre', 'right', 'left']),
  fieldOfView: z.number().min(45).max(90),
  controller: z.boolean(),
  controllerSpeed: z.number().min(0.25).max(2),
  keys: bindingsSchema,
  volumeMaster: z.number().min(0).max(1),
  volumeAmbience: z.number().min(0).max(1),
  volumeEffects: z.number().min(0).max(1),
  volumeVoice: z.number().min(0).max(1),
  pushToTalk: z.boolean(),
  microphoneId: z.string().max(300),
  speakerId: z.string().max(300),
  reducedMotion: z.boolean(),
  largeText: z.boolean(),
  showNameplates: z.boolean(),
  showMinimap: z.boolean(),
  showCompass: z.boolean(),
  /** Everything, only what the moment needs, or nothing but prompts and warnings. */
  hud: z.enum(['full', 'minimal', 'none']),
  hudScale: z.number().min(0.8).max(1.4),
  /** Puts buttons away while the player is walking or talking. */
  quietHud: z.boolean(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type GraphicsQuality = Settings['graphicsQuality'];

export const QUALITY_PRESETS: Record<
  GraphicsQuality,
  Pick<
    Settings,
    'shadows' | 'textures' | 'effects' | 'resolutionScale' | 'crowdDensity' | 'dynamicResolution'
  >
> = {
  low: {
    shadows: 'off',
    textures: 'low',
    effects: 'off',
    resolutionScale: 0.75,
    crowdDensity: 'low',
    dynamicResolution: true,
  },
  medium: {
    shadows: 'low',
    textures: 'high',
    effects: 'low',
    resolutionScale: 1,
    crowdDensity: 'medium',
    dynamicResolution: true,
  },
  high: {
    shadows: 'high',
    textures: 'high',
    effects: 'high',
    resolutionScale: 1,
    crowdDensity: 'high',
    dynamicResolution: true,
  },
  ultra: {
    shadows: 'high',
    textures: 'high',
    effects: 'high',
    resolutionScale: 1,
    crowdDensity: 'high',
    dynamicResolution: false,
  },
};

export const DEFAULT_SETTINGS: Settings = {
  graphicsQuality: 'high',
  ...QUALITY_PRESETS.high,
  motionBlur: false,
  frameLimit: 60,
  mouseSensitivity: 0.85,
  invertY: false,
  cameraDistance: 5.5,
  cameraView: 'third',
  cameraSide: 'centre',
  fieldOfView: 55,
  controller: true,
  controllerSpeed: 1,
  keys: {},
  volumeMaster: 0.8,
  volumeAmbience: 0.6,
  volumeEffects: 0.8,
  volumeVoice: 1,
  pushToTalk: true,
  microphoneId: '',
  speakerId: '',
  reducedMotion: false,
  largeText: false,
  showNameplates: true,
  showMinimap: true,
  showCompass: true,
  hud: 'full',
  hudScale: 1,
  quietHud: true,
};

/** Keeps every valid field from stored data and falls back to defaults for the rest. */
export function mergeSettings(stored: unknown): Settings {
  if (typeof stored !== 'object' || stored === null) return { ...DEFAULT_SETTINGS };
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  const source = stored as Record<string, unknown>;
  for (const [key, schema] of Object.entries(settingsSchema.shape)) {
    const parsed = schema.safeParse(source[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return result as Settings;
}
