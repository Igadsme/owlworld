import { z } from 'zod';
import type { Inventory } from '../activities/items';
import type { Progress } from '../activities/quests';
import { appearanceSchema, type Appearance } from '../core/appearance';
import { settingsSchema, type Settings } from '../core/settings';
import type { CampusId } from '../world/types';
import type { ChatMessage } from './messages';

/** Request shapes for the HTTP API. The server parses with these; the client imports the types. */

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

const email = z
  .email()
  .max(254)
  .transform((value) => value.trim().toLowerCase());
const password = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
const token = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);
const text = (max: number) => z.string().max(max);

export const registerSchema = z.strictObject({
  email,
  username: text(64),
  password,
  /** Both only matter while the server is invitation-only. */
  invite: text(40).default(''),
  agreed: z.boolean().default(false),
});
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(PASSWORD_MAX) });
export const guestSchema = z.strictObject({ name: text(64) });
export const upgradeSchema = z.strictObject({ email, password });
export const emailSchema = z.strictObject({ email });
export const tokenSchema = z.strictObject({ token });
export const resetSchema = z.strictObject({ token, password });
export const changePasswordSchema = z.strictObject({
  current: z.string().max(PASSWORD_MAX),
  next: password,
});
export const deleteAccountSchema = z.strictObject({
  password: z.string().max(PASSWORD_MAX).optional(),
  confirm: z.literal('DELETE'),
});

export const privacySchema = z.strictObject({
  showOnline: z.boolean(),
  directMessages: z.enum(['everyone', 'friends', 'nobody']),
  friendRequests: z.boolean(),
  groupInvites: z.enum(['everyone', 'friends', 'nobody']),
  shareLocation: z.boolean(),
  voice: z.enum(['everyone', 'friends']),
});
export type Privacy = z.infer<typeof privacySchema>;
export const DEFAULT_PRIVACY: Privacy = {
  showOnline: true,
  directMessages: 'everyone',
  friendRequests: true,
  groupInvites: 'friends',
  shareLocation: false,
  voice: 'everyone',
};

export const profileSchema = z.strictObject({ bio: text(200) });
export const characterSchema = z.strictObject({ name: text(64), appearance: appearanceSchema });
export const MAX_CHARACTERS = 3;

export const REPORT_REASONS = [
  'harassment',
  'hate',
  'spam',
  'impersonation',
  'cheating',
  'other',
] as const;
export const reportSchema = z.strictObject({
  target: z.uuid(),
  reason: z.enum(REPORT_REASONS),
  details: text(1000).default(''),
});
export const groupSchema = z.strictObject({ name: text(64) });
export const idBodySchema = z.strictObject({ id: z.uuid() });

export const FEEDBACK_KINDS = ['bug', 'idea', 'other'] as const;
/** What a report may carry along. The player sees the list and can leave it out. */
export const feedbackContextSchema = z.strictObject({
  zone: text(64),
  position: z.tuple([z.number(), z.number(), z.number()]),
  quality: text(16),
  fps: z.number().min(0).max(1000),
  screen: text(24),
  graphics: text(160),
  browser: text(300),
});
export type FeedbackContext = z.infer<typeof feedbackContextSchema>;
export const feedbackSchema = z.strictObject({
  kind: z.enum(FEEDBACK_KINDS),
  text: z.string().trim().min(5, 'Write a few more words.').max(2000),
  version: text(32),
  context: feedbackContextSchema.nullable(),
});
export const feedbackStatusSchema = z.strictObject({ status: z.enum(['open', 'closed']) });

export const inviteSchema = z.strictObject({
  label: z.string().trim().min(2, 'Say who it is for.').max(80),
  uses: z.number().int().min(1).max(100),
  days: z.number().int().min(1).max(90),
});

export const restrictSchema = z.strictObject({
  action: z.enum(['mute', 'suspend', 'ban', 'lift']),
  /** Ignored for ban and lift. */
  minutes: z
    .number()
    .int()
    .min(1)
    .max(60 * 24 * 365)
    .default(60),
  reason: z.string().min(3).max(500),
});
export const roleSchema = z.strictObject({ role: z.enum(['player', 'moderator', 'admin']) });
export const resolveSchema = z.strictObject({
  status: z.enum(['actioned', 'dismissed']),
  note: text(500).default(''),
});

export { settingsSchema, type Settings };

export type Role = 'player' | 'moderator' | 'admin';

export interface CharacterSummary {
  id: string;
  name: string;
  appearance: Appearance;
  /** Where they were last seen; null before their first visit. */
  campus: CampusId | null;
}

export interface Me {
  id: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  guest: boolean;
  role: Role;
  bio: string;
  privacy: Privacy;
  settings: Settings | null;
  characters: CharacterSummary[];
  progress: Progress;
  inventory: Inventory;
}

export interface WorldSummary {
  id: string;
  name: string;
  players: number;
  capacity: number;
}

export interface Friend {
  id: string;
  name: string;
  online: boolean;
  world?: string;
  /** Only present when that friend shares their location and is in the same world. */
  location?: { zone: string; x: number; y: number; z: number };
}

export interface FriendsView {
  friends: Friend[];
  incoming: { id: string; name: string }[];
  outgoing: { id: string; name: string }[];
  blocked: { id: string; name: string }[];
}

export interface PlayerProfile {
  id: string;
  name: string;
  bio: string;
  guest: boolean;
  staff: boolean;
  level: number;
  achievements: string[];
  joined: string;
  relationship: 'self' | 'none' | 'friends' | 'incoming' | 'outgoing' | 'blocked';
  online: boolean;
}

export interface GroupView {
  id: string;
  name: string;
  owner: string;
  members: { id: string; name: string; online: boolean }[];
}

export interface GroupsView {
  group: GroupView | null;
  invites: { id: string; name: string; from: string }[];
}

export interface NotificationView {
  id: string;
  kind: 'friend-request' | 'friend-accepted' | 'group-invite' | 'moderation' | 'message';
  text: string;
  read: boolean;
  at: string;
}

export interface Conversation {
  id: string;
  name: string;
  messages: ChatMessage[];
}

export interface ActivityEntry {
  kind: string;
  ref: string;
  at: string;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  role: Role;
  guest: boolean;
  status: 'active' | 'suspended' | 'banned';
  suspendedUntil: string | null;
  mutedUntil: string | null;
  createdAt: string;
  lastSeenAt: string;
  online: boolean;
  openReports: number;
}

export interface AdminReport {
  id: string;
  reporter: { id: string; name: string } | null;
  target: { id: string; name: string };
  reason: string;
  details: string;
  evidence: { text: string; at: number }[];
  status: 'open' | 'actioned' | 'dismissed';
  note: string;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  at: string;
}

export interface AdminInvite {
  id: string;
  label: string;
  uses: number;
  maxUses: number;
  expiresAt: string;
  state: 'open' | 'used' | 'expired' | 'revoked';
}

export interface FeedbackView {
  id: string;
  kind: (typeof FEEDBACK_KINDS)[number];
  text: string;
  version: string;
  context: FeedbackContext | null;
  at: string;
}

export interface AdminFeedback extends FeedbackView {
  from: { id: string; name: string };
  status: 'open' | 'closed';
}

export interface AdminOverview {
  uptimeSeconds: number;
  version: string;
  memoryMb: number;
  cpuPercent: number;
  database: 'ok' | 'down';
  users: number;
  openReports: number;
  worlds: (WorldSummary & { tickMs: number; tickMaxMs: number })[];
  sessions: {
    id: string;
    name: string;
    world: string;
    zone: string;
    since: string;
    voice: boolean;
  }[];
  traffic: { sentPerSecond: number; receivedPerSecond: number; rejected: number };
  errors: { at: string; message: string; where: string }[];
}

export interface ApiError {
  error: string;
  message: string;
  fields?: Record<string, string>;
}
