import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Progress } from '../../../shared/activities/quests';
import type { Appearance } from '../../../shared/core/appearance';
import type { Settings } from '../../../shared/core/settings';
import type { FeedbackContext, Privacy, Role } from '../../../shared/protocol/api';

/** Typed view of the tables created by server/migrations. A test keeps the two in step. */

const at = (name: string) => timestamp(name, { withTimezone: true });
const created = () => at('created_at').notNull().defaultNow();
const identity = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull(),
  usernameKey: text('username_key').notNull(),
  email: text('email'),
  passwordHash: text('password_hash'),
  emailVerifiedAt: at('email_verified_at'),
  role: text('role').$type<Role>().notNull().default('player'),
  isGuest: boolean('is_guest').notNull().default(false),
  status: text('status').$type<'active' | 'suspended' | 'banned'>().notNull().default('active'),
  suspendedUntil: at('suspended_until'),
  mutedUntil: at('muted_until'),
  bio: text('bio').notNull().default(''),
  privacy: jsonb('privacy').$type<Partial<Privacy>>().notNull().default({}),
  settings: jsonb('settings').$type<Settings>(),
  inviteId: uuid('invite_id'),
  agreedVersion: text('agreed_version'),
  agreedAt: at('agreed_at'),
  createdAt: created(),
  lastSeenAt: at('last_seen_at').notNull().defaultNow(),
});
export type User = typeof users.$inferSelect;

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull(),
  createdAt: created(),
  lastSeenAt: at('last_seen_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
});

export const emailTokens = pgTable('email_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull(),
  kind: text('kind').$type<'verify' | 'reset'>().notNull(),
  expiresAt: at('expires_at').notNull(),
});

export const characters = pgTable('characters', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  appearance: jsonb('appearance').$type<Appearance>().notNull(),
  zone: text('zone').notNull().default('kennesaw'),
  x: real('x'),
  y: real('y'),
  z: real('z'),
  facing: real('facing').notNull().default(0),
  createdAt: created(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const playerProgress = pgTable('player_progress', {
  userId: uuid('user_id').primaryKey(),
  data: jsonb('data').$type<Progress>().notNull(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const inventoryItems = pgTable(
  'inventory_items',
  {
    userId: uuid('user_id').notNull(),
    itemId: text('item_id').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId] })],
);

export const activityLog = pgTable('activity_log', {
  id: identity(),
  userId: uuid('user_id').notNull(),
  kind: text('kind').notNull(),
  ref: text('ref').notNull(),
  createdAt: created(),
});

export const friendships = pgTable(
  'friendships',
  {
    userA: uuid('user_a').notNull(),
    userB: uuid('user_b').notNull(),
    requestedBy: uuid('requested_by').notNull(),
    acceptedAt: at('accepted_at'),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.userA, table.userB] })],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id').notNull(),
    blockedId: uuid('blocked_id').notNull(),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.blockerId, table.blockedId] })],
);

export const groups = pgTable('groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  ownerId: uuid('owner_id').notNull(),
  createdAt: created(),
});

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: uuid('group_id').notNull(),
    userId: uuid('user_id').notNull(),
    joinedAt: at('joined_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.userId] })],
);

export const groupInvites = pgTable(
  'group_invites',
  {
    groupId: uuid('group_id').notNull(),
    userId: uuid('user_id').notNull(),
    invitedBy: uuid('invited_by').notNull(),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.userId] })],
);

export const messages = pgTable('messages', {
  id: identity(),
  senderId: uuid('sender_id').notNull(),
  recipientId: uuid('recipient_id'),
  groupId: uuid('group_id'),
  body: text('body').notNull(),
  createdAt: created(),
});

export const notifications = pgTable('notifications', {
  id: identity(),
  userId: uuid('user_id').notNull(),
  kind: text('kind').notNull(),
  body: text('body').notNull(),
  readAt: at('read_at'),
  createdAt: created(),
});

export const reports = pgTable('reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  reporterId: uuid('reporter_id'),
  targetId: uuid('target_id').notNull(),
  reason: text('reason').notNull(),
  details: text('details').notNull().default(''),
  evidence: jsonb('evidence').$type<{ text: string; at: number }[]>().notNull().default([]),
  status: text('status').$type<'open' | 'actioned' | 'dismissed'>().notNull().default('open'),
  note: text('note').notNull().default(''),
  handledBy: uuid('handled_by'),
  createdAt: created(),
  resolvedAt: at('resolved_at'),
});

export const auditLog = pgTable('audit_log', {
  id: identity(),
  actorId: uuid('actor_id'),
  actorName: text('actor_name').notNull(),
  action: text('action').notNull(),
  targetId: uuid('target_id'),
  targetName: text('target_name').notNull().default(''),
  details: text('details').notNull().default(''),
  createdAt: created(),
});

export const invites = pgTable('invites', {
  id: uuid('id').primaryKey().defaultRandom(),
  codeHash: text('code_hash').notNull(),
  label: text('label').notNull(),
  maxUses: integer('max_uses').notNull(),
  uses: integer('uses').notNull().default(0),
  expiresAt: at('expires_at').notNull(),
  revokedAt: at('revoked_at'),
  createdBy: uuid('created_by'),
  createdAt: created(),
});
export type Invite = typeof invites.$inferSelect;

export const feedback = pgTable('feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  kind: text('kind').$type<'bug' | 'idea' | 'other'>().notNull(),
  body: text('body').notNull(),
  version: text('version').notNull(),
  context: jsonb('context').$type<FeedbackContext>(),
  status: text('status').$type<'open' | 'closed'>().notNull().default('open'),
  createdAt: created(),
});

export const TABLES = {
  users,
  sessions,
  emailTokens,
  characters,
  playerProgress,
  inventoryItems,
  activityLog,
  friendships,
  blocks,
  groups,
  groupMembers,
  groupInvites,
  messages,
  notifications,
  reports,
  auditLog,
  invites,
  feedback,
};
