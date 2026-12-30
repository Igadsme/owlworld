import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { levelFor } from '../../../shared/activities/quests';
import type {
  Friend,
  FriendsView,
  GroupsView,
  NotificationView,
  PlayerProfile,
} from '../../../shared/protocol/api';
import type { ChatMessage } from '../../../shared/protocol/messages';
import { cleanText, maskProfanity, nameProblem } from '../../../shared/social/text';
import type { Database } from '../db/client';
import {
  blocks,
  friendships,
  groupInvites,
  groupMembers,
  groups,
  messages,
  notifications,
  playerProgress,
  reports,
  users,
  type User,
} from '../db/schema';
import { badRequest, forbidden, notFound, tooMany } from '../errors';
import type { Bus } from './bus';
import { WindowLimiter } from './limits';
import { privacyOf } from './players';

const MAX_FRIENDS = 200;
const MAX_GROUP = 12;

/** Lets the social service ask about live connections without depending on the gateway. */
export interface Presence {
  locate: (
    userId: string,
  ) => { world: string; zone: string; x: number; y: number; z: number } | null;
}

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export class SocialService {
  presence: Presence = { locate: () => null };
  private readonly requests: WindowLimiter;
  private readonly reportLimit: WindowLimiter;

  constructor(
    private readonly db: Database,
    private readonly bus: Bus,
    scale = 1,
  ) {
    this.requests = new WindowLimiter(20 * scale, 10 * 60_000);
    this.reportLimit = new WindowLimiter(10 * scale, 60 * 60_000);
  }

  private async target(id: string): Promise<User> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    if (!user) throw notFound('That player no longer exists.');
    return user;
  }

  async isBlocked(a: string, b: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
          and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
        ),
      );
    return rows.length > 0;
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    const [userA, userB] = pair(a, b);
    const rows = await this.db
      .select({ id: friendships.userA })
      .from(friendships)
      .where(
        and(
          eq(friendships.userA, userA),
          eq(friendships.userB, userB),
          isNotNull(friendships.acceptedAt),
        ),
      );
    return rows.length > 0;
  }

  /** Everything a live connection needs to answer permission checks from memory. */
  async graph(
    userId: string,
  ): Promise<{ friends: string[]; blocked: string[]; groupId: string | null }> {
    const [friendRows, blockRows, membership] = await Promise.all([
      this.db
        .select()
        .from(friendships)
        .where(
          and(
            or(eq(friendships.userA, userId), eq(friendships.userB, userId)),
            isNotNull(friendships.acceptedAt),
          ),
        ),
      this.db
        .select()
        .from(blocks)
        .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId))),
      this.db.select().from(groupMembers).where(eq(groupMembers.userId, userId)),
    ]);
    return {
      friends: friendRows.map((row) => (row.userA === userId ? row.userB : row.userA)),
      blocked: blockRows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId)),
      groupId: membership[0]?.groupId ?? null,
    };
  }

  async friends(user: User): Promise<FriendsView> {
    const other = sql<string>`CASE WHEN ${friendships.userA} = ${user.id} THEN ${friendships.userB} ELSE ${friendships.userA} END`;
    const [rows, blockedRows] = await Promise.all([
      this.db
        .select({
          id: users.id,
          name: users.username,
          privacy: users.privacy,
          acceptedAt: friendships.acceptedAt,
          requestedBy: friendships.requestedBy,
        })
        .from(friendships)
        .innerJoin(users, eq(users.id, other))
        .where(or(eq(friendships.userA, user.id), eq(friendships.userB, user.id)))
        .orderBy(users.username),
      this.db
        .select({ id: users.id, name: users.username })
        .from(blocks)
        .innerJoin(users, eq(users.id, blocks.blockedId))
        .where(eq(blocks.blockerId, user.id))
        .orderBy(users.username),
    ]);
    const mine = this.presence.locate(user.id);
    return {
      friends: rows
        .filter((row) => row.acceptedAt)
        .map((row): Friend => {
          const privacy = privacyOf(row);
          const at = privacy.showOnline ? this.presence.locate(row.id) : null;
          return {
            id: row.id,
            name: row.name,
            online: at !== null,
            ...(at ? { world: at.world } : {}),
            ...(at && privacy.shareLocation && mine?.world === at.world
              ? { location: { zone: at.zone, x: at.x, y: at.y, z: at.z } }
              : {}),
          };
        }),
      incoming: rows
        .filter((row) => !row.acceptedAt && row.requestedBy !== user.id)
        .map(({ id, name }) => ({ id, name })),
      outgoing: rows
        .filter((row) => !row.acceptedAt && row.requestedBy === user.id)
        .map(({ id, name }) => ({ id, name })),
      blocked: blockedRows,
    };
  }

  async requestFriend(user: User, targetId: string): Promise<'requested' | 'accepted'> {
    if (user.isGuest) throw forbidden('Create an account to add friends.');
    if (targetId === user.id) throw badRequest('You are already your own best friend.');
    if (!this.requests.allow(user.id)) throw tooMany('That is a lot of requests. Try again later.');
    const target = await this.target(targetId);
    const [userA, userB] = pair(user.id, targetId);
    const [existing] = await this.db
      .select()
      .from(friendships)
      .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)));
    if (existing?.acceptedAt) return 'accepted';
    if (existing && existing.requestedBy !== user.id) {
      await this.acceptFriend(user, targetId);
      return 'accepted';
    }
    if (existing) return 'requested';
    // One message for every refusal, so blocks and privacy settings are not revealed.
    if (
      target.isGuest ||
      !privacyOf(target).friendRequests ||
      (await this.isBlocked(user.id, targetId))
    )
      throw forbidden('This player is not accepting friend requests.');
    if ((await this.graph(user.id)).friends.length >= MAX_FRIENDS)
      throw badRequest('Your friend list is full.');
    await this.db
      .insert(friendships)
      .values({ userA, userB, requestedBy: user.id })
      .onConflictDoNothing();
    await this.notify(targetId, 'friend-request', `${user.username} sent you a friend request.`);
    this.changed([user.id, targetId], 'friends');
    return 'requested';
  }

  async acceptFriend(user: User, fromId: string): Promise<void> {
    const [userA, userB] = pair(user.id, fromId);
    const [row] = await this.db
      .update(friendships)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(friendships.userA, userA),
          eq(friendships.userB, userB),
          eq(friendships.requestedBy, fromId),
          isNull(friendships.acceptedAt),
        ),
      )
      .returning();
    if (!row) throw notFound('There is no request to accept.');
    this.bus.emit('friendship', { a: user.id, b: fromId, active: true });
    await this.notify(fromId, 'friend-accepted', `${user.username} accepted your friend request.`);
    this.changed([user.id, fromId], 'friends');
  }

  /** Declines, cancels, or ends a friendship. */
  async removeFriend(user: User, otherId: string): Promise<void> {
    const [userA, userB] = pair(user.id, otherId);
    const removed = await this.db
      .delete(friendships)
      .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)))
      .returning();
    if (removed.length === 0) return;
    this.bus.emit('friendship', { a: user.id, b: otherId, active: false });
    this.changed([user.id, otherId], 'friends');
  }

  async block(user: User, targetId: string): Promise<void> {
    if (targetId === user.id) throw badRequest('You cannot block yourself.');
    await this.target(targetId);
    await this.db
      .insert(blocks)
      .values({ blockerId: user.id, blockedId: targetId })
      .onConflictDoNothing();
    await this.removeFriend(user, targetId);
    await this.db
      .delete(groupInvites)
      .where(
        or(
          and(eq(groupInvites.userId, user.id), eq(groupInvites.invitedBy, targetId)),
          and(eq(groupInvites.userId, targetId), eq(groupInvites.invitedBy, user.id)),
        ),
      );
    this.bus.emit('block', { blocker: user.id, blocked: targetId, active: true });
    this.changed([user.id], 'friends');
  }

  async unblock(user: User, targetId: string): Promise<void> {
    await this.db
      .delete(blocks)
      .where(and(eq(blocks.blockerId, user.id), eq(blocks.blockedId, targetId)));
    // The other player may still be blocking us, in which case nothing opens up.
    if (!(await this.isBlocked(user.id, targetId)))
      this.bus.emit('block', { blocker: user.id, blocked: targetId, active: false });
    this.changed([user.id], 'friends');
  }

  async profile(viewer: User, id: string): Promise<PlayerProfile> {
    const target = await this.target(id);
    const [blockedByMe] = await this.db
      .select()
      .from(blocks)
      .where(and(eq(blocks.blockerId, viewer.id), eq(blocks.blockedId, id)));
    if (!blockedByMe && viewer.id !== id && (await this.isBlocked(viewer.id, id)))
      throw notFound('That player no longer exists.');
    const [progress] = await this.db
      .select()
      .from(playerProgress)
      .where(eq(playerProgress.userId, id));
    const [userA, userB] = pair(viewer.id, id);
    const [friendship] = await this.db
      .select()
      .from(friendships)
      .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)));
    return {
      id,
      name: target.username,
      bio: target.bio,
      guest: target.isGuest,
      staff: target.role !== 'player',
      level: levelFor(progress?.data.xp ?? 0),
      achievements: progress?.data.achievements ?? [],
      joined: target.createdAt.toISOString(),
      online: privacyOf(target).showOnline && this.presence.locate(id) !== null,
      relationship:
        viewer.id === id
          ? 'self'
          : blockedByMe
            ? 'blocked'
            : !friendship
              ? 'none'
              : friendship.acceptedAt
                ? 'friends'
                : friendship.requestedBy === viewer.id
                  ? 'outgoing'
                  : 'incoming',
    };
  }

  async report(
    user: User,
    targetId: string,
    reason: string,
    details: string,
    evidence: { text: string; at: number }[],
  ): Promise<void> {
    if (targetId === user.id) throw badRequest('You cannot report yourself.');
    if (!this.reportLimit.allow(user.id))
      throw tooMany('You have sent several reports already. Thank you.');
    await this.target(targetId);
    await this.db.insert(reports).values({
      reporterId: user.id,
      targetId,
      reason,
      details: cleanText(details, 1000),
      evidence,
    });
  }

  // Groups

  async groups(user: User): Promise<GroupsView> {
    const [membership] = await this.db
      .select()
      .from(groupMembers)
      .where(eq(groupMembers.userId, user.id));
    const invites = await this.db
      .select({ id: groups.id, name: groups.name, from: users.username })
      .from(groupInvites)
      .innerJoin(groups, eq(groups.id, groupInvites.groupId))
      .innerJoin(users, eq(users.id, groupInvites.invitedBy))
      .where(eq(groupInvites.userId, user.id));
    if (!membership) return { group: null, invites };
    const [group] = await this.db.select().from(groups).where(eq(groups.id, membership.groupId));
    const members = await this.db
      .select({ id: users.id, name: users.username, privacy: users.privacy })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(eq(groupMembers.groupId, membership.groupId))
      .orderBy(groupMembers.joinedAt);
    return {
      group: {
        id: group.id,
        name: group.name,
        owner: group.ownerId,
        members: members.map((member) => ({
          id: member.id,
          name: member.name,
          online: privacyOf(member).showOnline && this.presence.locate(member.id) !== null,
        })),
      },
      invites,
    };
  }

  async createGroup(user: User, rawName: string): Promise<void> {
    if (user.isGuest) throw forbidden('Create an account to start a group.');
    const problem = nameProblem(rawName);
    if (problem) throw badRequest(problem, { name: problem });
    const id = await this.db.transaction(async (tx) => {
      // Lock the account row, so that two requests at once cannot both pass the check below.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
      const [existing] = await tx
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.userId, user.id));
      if (existing) throw badRequest('Leave your current group first.');
      const [group] = await tx
        .insert(groups)
        .values({ name: cleanText(rawName, 64), ownerId: user.id })
        .returning();
      await tx.insert(groupMembers).values({ groupId: group.id, userId: user.id });
      return group.id;
    });
    this.bus.emit('group', { userId: user.id, groupId: id });
    this.changed([user.id], 'groups');
  }

  async inviteToGroup(user: User, targetId: string): Promise<void> {
    if (!this.requests.allow(`invite:${user.id}`))
      throw tooMany('That is a lot of invites. Try again later.');
    const [membership] = await this.db
      .select()
      .from(groupMembers)
      .where(eq(groupMembers.userId, user.id));
    if (!membership) throw badRequest('Start a group first.');
    const target = await this.target(targetId);
    const policy = privacyOf(target).groupInvites;
    const allowed =
      !target.isGuest &&
      policy !== 'nobody' &&
      !(await this.isBlocked(user.id, targetId)) &&
      (policy === 'everyone' || (await this.areFriends(user.id, targetId)));
    if (!allowed) throw forbidden('This player is not accepting group invites.');
    if ((await this.memberIds(membership.groupId)).length >= MAX_GROUP)
      throw badRequest('Your group is full.');
    const [group] = await this.db.select().from(groups).where(eq(groups.id, membership.groupId));
    const inserted = await this.db
      .insert(groupInvites)
      .values({ groupId: group.id, userId: targetId, invitedBy: user.id })
      .onConflictDoNothing()
      .returning();
    if (inserted.length > 0)
      await this.notify(targetId, 'group-invite', `${user.username} invited you to ${group.name}.`);
    this.changed([targetId], 'groups');
  }

  async answerInvite(user: User, groupId: string, accept: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [invite] = await tx
        .delete(groupInvites)
        .where(and(eq(groupInvites.groupId, groupId), eq(groupInvites.userId, user.id)))
        .returning();
      if (!invite) throw notFound('That invite is gone.');
      if (!accept) return;
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
      await tx.select().from(groups).where(eq(groups.id, groupId)).for('update');
      const [existing] = await tx
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.userId, user.id));
      if (existing) throw badRequest('Leave your current group first.');
      if ((await tx.$count(groupMembers, eq(groupMembers.groupId, groupId))) >= MAX_GROUP)
        throw badRequest('That group is full.');
      await tx.insert(groupMembers).values({ groupId, userId: user.id });
    });
    if (accept) this.bus.emit('group', { userId: user.id, groupId });
    this.changed([user.id, ...(await this.memberIds(groupId))], 'groups');
  }

  /** Leaving passes ownership on; the last person out closes the group. */
  async leaveGroup(user: User): Promise<void> {
    const [removed] = await this.db
      .delete(groupMembers)
      .where(eq(groupMembers.userId, user.id))
      .returning();
    if (!removed) return;
    await this.afterDeparture(removed.groupId, user.id);
  }

  async removeMember(user: User, memberId: string): Promise<void> {
    const [membership] = await this.db
      .select()
      .from(groupMembers)
      .where(eq(groupMembers.userId, user.id));
    const [group] = membership
      ? await this.db.select().from(groups).where(eq(groups.id, membership.groupId))
      : [];
    if (!group || group.ownerId !== user.id || memberId === user.id)
      throw forbidden('Only the group owner can remove members.');
    const removed = await this.db
      .delete(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, memberId)))
      .returning();
    if (removed.length > 0) await this.afterDeparture(group.id, memberId);
  }

  private async afterDeparture(groupId: string, userId: string): Promise<void> {
    this.bus.emit('group', { userId, groupId: null });
    const members = await this.memberIds(groupId);
    if (members.length === 0) await this.db.delete(groups).where(eq(groups.id, groupId));
    else
      await this.db
        .update(groups)
        .set({ ownerId: members[0] })
        .where(and(eq(groups.id, groupId), eq(groups.ownerId, userId)));
    this.changed([userId, ...members], 'groups');
  }

  async memberIds(groupId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: groupMembers.userId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId))
      .orderBy(groupMembers.joinedAt);
    return rows.map((row) => row.id);
  }

  // Messages

  /** Null when the message may be delivered, otherwise a reason that is safe to show. */
  async directMessageProblem(sender: User, targetId: string): Promise<string | null> {
    if (sender.isGuest) return 'Create an account to send private messages.';
    if (sender.id === targetId) return 'Talking to yourself is free, but not here.';
    const [target] = await this.db.select().from(users).where(eq(users.id, targetId));
    if (!target) return 'That player no longer exists.';
    const policy = privacyOf(target).directMessages;
    const allowed =
      !target.isGuest &&
      policy !== 'nobody' &&
      !(await this.isBlocked(sender.id, targetId)) &&
      (policy === 'everyone' || (await this.areFriends(sender.id, targetId)));
    return allowed ? null : 'This player is not accepting messages from you.';
  }

  async storeMessage(
    sender: User,
    body: string,
    to: { recipientId: string } | { groupId: string },
  ): Promise<ChatMessage> {
    const [row] = await this.db
      .insert(messages)
      .values({ senderId: sender.id, body, ...to })
      .returning();
    return {
      id: String(row.id),
      channel: 'groupId' in to ? 'group' : 'dm',
      from: { id: sender.id, name: sender.username },
      ...('recipientId' in to ? { to: to.recipientId } : {}),
      text: body,
      at: row.createdAt.getTime(),
    };
  }

  async history(
    user: User,
    channel: 'dm' | 'group',
    id: string,
    before?: number,
  ): Promise<ChatMessage[]> {
    if (channel === 'group' && !(await this.memberIds(id)).includes(user.id))
      throw forbidden('You are not in that group.');
    const scope =
      channel === 'group'
        ? eq(messages.groupId, id)
        : and(
            sql`LEAST(${messages.senderId}, ${messages.recipientId}) = LEAST(${user.id}::uuid, ${id}::uuid)`,
            sql`GREATEST(${messages.senderId}, ${messages.recipientId}) = GREATEST(${user.id}::uuid, ${id}::uuid)`,
            isNotNull(messages.recipientId),
          );
    const rows = await this.db
      .select({ message: messages, name: users.username })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderId))
      .where(before ? and(scope, lt(messages.id, before)) : scope)
      .orderBy(desc(messages.id))
      .limit(50);
    const { blocked } = await this.graph(user.id);
    return rows
      .filter((row) => !blocked.includes(row.message.senderId))
      .reverse()
      .map(({ message, name }) => ({
        id: String(message.id),
        channel,
        from: { id: message.senderId, name },
        ...(message.recipientId ? { to: message.recipientId } : {}),
        text: message.body,
        at: message.createdAt.getTime(),
      }));
  }

  // Notifications

  async notify(userId: string, kind: NotificationView['kind'], body: string): Promise<void> {
    await this.db.insert(notifications).values({ userId, kind, body: maskProfanity(body) });
    this.changed([userId], 'notifications');
  }

  async notifications(userId: string): Promise<NotificationView[]> {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.id))
      .limit(40);
    return rows.map((row) => ({
      id: String(row.id),
      kind: row.kind as NotificationView['kind'],
      text: row.body,
      read: row.readAt !== null,
      at: row.createdAt.toISOString(),
    }));
  }

  async readNotifications(userId: string): Promise<void> {
    await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  }

  async names(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ id: users.id, name: users.username })
      .from(users)
      .where(inArray(users.id, ids));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  private changed(ids: string[], what: 'friends' | 'groups' | 'notifications'): void {
    for (const userId of new Set(ids)) this.bus.emit('social', { userId, what });
  }
}
