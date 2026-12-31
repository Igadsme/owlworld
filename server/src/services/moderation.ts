import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { AdminReport, AdminUser, AuditEntry, Role } from '../../../shared/protocol/api';
import type { Database } from '../db/client';
import { auditLog, reports, users, type User } from '../db/schema';
import { badRequest, forbidden, notFound } from '../errors';
import type { Bus } from './bus';
import type { SocialService } from './social';

const RANK: Record<Role, number> = { player: 0, moderator: 1, admin: 2 };

export class ModerationService {
  constructor(
    private readonly db: Database,
    private readonly bus: Bus,
    private readonly social: SocialService,
  ) {}

  private async target(id: string): Promise<User> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    if (!user) throw notFound('That account does not exist.');
    return user;
  }

  /** Staff can only act on accounts ranked below them, which also rules out acting on oneself. */
  private outranks(actor: User, target: User): void {
    if (RANK[actor.role] <= RANK[target.role])
      throw forbidden('You cannot act on an account with the same or a higher role.');
  }

  async audit(
    actor: User | null,
    action: string,
    target: User | null,
    details: string,
  ): Promise<void> {
    await this.db.insert(auditLog).values({
      actorId: actor?.id ?? null,
      actorName: actor?.username ?? 'command line',
      action,
      targetId: target?.id ?? null,
      targetName: target?.username ?? '',
      details,
    });
  }

  async users(search: string): Promise<AdminUser[]> {
    // Escape LIKE wildcards so a search for "%" is just that.
    const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await this.db
      .select({
        user: users,
        openReports: sql<number>`(SELECT count(*)::int FROM ${reports} WHERE ${reports.targetId} = ${users.id} AND ${reports.status} = 'open')`,
      })
      .from(users)
      .where(search ? or(ilike(users.username, pattern), ilike(users.email, pattern)) : undefined)
      .orderBy(desc(users.lastSeenAt))
      .limit(50);
    return rows.map(({ user, openReports }) => ({
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      guest: user.isGuest,
      status: user.status,
      suspendedUntil: user.suspendedUntil?.toISOString() ?? null,
      mutedUntil: user.mutedUntil?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      lastSeenAt: user.lastSeenAt.toISOString(),
      online: this.social.presence.locate(user.id) !== null,
      openReports,
    }));
  }

  async restrict(
    actor: User,
    targetId: string,
    input: { action: 'mute' | 'suspend' | 'ban' | 'lift'; minutes: number; reason: string },
  ): Promise<void> {
    const target = await this.target(targetId);
    this.outranks(actor, target);
    if (input.action === 'ban' && actor.role !== 'admin')
      throw forbidden('Only admins can ban accounts.');
    if (target.status === 'banned' && actor.role !== 'admin')
      throw forbidden('Only admins can change a ban.');
    const until = new Date(Date.now() + input.minutes * 60_000);
    const changes = {
      mute: { mutedUntil: until },
      suspend: { status: 'suspended' as const, suspendedUntil: until },
      ban: { status: 'banned' as const, suspendedUntil: null },
      lift: { status: 'active' as const, suspendedUntil: null, mutedUntil: null },
    }[input.action];
    await this.db.update(users).set(changes).where(eq(users.id, targetId));
    const timed = input.action === 'mute' || input.action === 'suspend';
    await this.audit(
      actor,
      input.action,
      target,
      `${timed ? `${input.minutes} min. ` : ''}${input.reason}`,
    );
    if (input.action === 'suspend' || input.action === 'ban')
      this.bus.emit('disconnect', { userId: targetId, reason: 'restricted' });
    else {
      this.bus.emit('account', {
        userId: targetId,
        mutedUntil: input.action === 'mute' ? until : null,
      });
      await this.social.notify(
        targetId,
        'moderation',
        input.action === 'mute'
          ? `You have been muted for ${input.minutes} minutes: ${input.reason}`
          : 'Restrictions on your account have been lifted.',
      );
    }
  }

  async setRole(actor: User | null, targetId: string, role: Role): Promise<void> {
    const target = await this.target(targetId);
    if (actor) {
      if (actor.role !== 'admin') throw forbidden('Only admins can change roles.');
      if (actor.id === targetId) throw badRequest('Ask another admin to change your role.');
    }
    if (target.isGuest) throw badRequest('Guests cannot hold a staff role.');
    await this.db.update(users).set({ role }).where(eq(users.id, targetId));
    await this.audit(actor, 'role', target, `${target.role} to ${role}`);
    this.bus.emit('account', { userId: targetId });
  }

  async kick(actor: User, targetId: string): Promise<void> {
    const target = await this.target(targetId);
    this.outranks(actor, target);
    await this.audit(actor, 'kick', target, '');
    this.bus.emit('disconnect', { userId: targetId, reason: 'restricted' });
  }

  async reports(status: 'open' | 'actioned' | 'dismissed'): Promise<AdminReport[]> {
    const rows = await this.db
      .select()
      .from(reports)
      .where(eq(reports.status, status))
      .orderBy(status === 'open' ? reports.createdAt : desc(reports.resolvedAt))
      .limit(100);
    const ids = rows.flatMap((row) => [row.targetId, ...(row.reporterId ? [row.reporterId] : [])]);
    const names = await this.social.names([...new Set(ids)]);
    return rows.map((row) => ({
      id: row.id,
      reporter: row.reporterId
        ? { id: row.reporterId, name: names.get(row.reporterId) ?? 'unknown' }
        : null,
      target: { id: row.targetId, name: names.get(row.targetId) ?? 'unknown' },
      reason: row.reason,
      details: row.details,
      evidence: row.evidence,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async resolve(
    actor: User,
    id: string,
    status: 'actioned' | 'dismissed',
    note: string,
  ): Promise<void> {
    const [row] = await this.db
      .update(reports)
      .set({ status, note, handledBy: actor.id, resolvedAt: new Date() })
      .where(and(eq(reports.id, id), eq(reports.status, 'open')))
      .returning();
    if (!row) throw notFound('That report is already closed.');
    const [target] = await this.db.select().from(users).where(eq(users.id, row.targetId));
    await this.audit(actor, `report ${status}`, target ?? null, note || row.reason);
  }

  async auditTrail(): Promise<AuditEntry[]> {
    const rows = await this.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(100);
    return rows.map((row) => ({
      id: String(row.id),
      actor: row.actorName,
      action: row.action,
      target: row.targetName,
      details: row.details,
      at: row.createdAt.toISOString(),
    }));
  }

  async counts(): Promise<{ users: number; openReports: number }> {
    const [userCount, openReports] = await Promise.all([
      this.db.$count(users),
      this.db.$count(reports, eq(reports.status, 'open')),
    ]);
    return { users: userCount, openReports };
  }
}
