import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm';
import { BETA_NOTICE } from '../../../shared/protocol/beta';
import { cleanText, nameKey, nameProblem } from '../../../shared/social/text';
import type { Config } from '../config';
import type { Database } from '../db/client';
import { emailTokens, sessions, users, type User } from '../db/schema';
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  isUniqueViolation,
  tooMany,
  unauthorized,
} from '../errors';
import type { Bus } from './bus';
import type { InviteService } from './invites';
import { WindowLimiter } from './limits';
import type { Mailer } from './mail';
import { hashPassword, passwordProblem, verifyNothing, verifyPassword } from './passwords';

const VERIFY_HOURS = 24;
const RESET_MINUTES = 30;
const DAY = 86_400_000;
const GUEST_DAYS = 7;

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const newToken = (): string => randomBytes(32).toString('base64url');

export type RegisterResult = { next: 'verify' } | { next: 'play'; token: string; user: User };

/** Reason an account cannot be used right now, or null. */
export function restriction(user: User, now = Date.now()): string | null {
  if (user.status === 'banned') return 'This account has been banned.';
  if (user.status === 'suspended' && (!user.suspendedUntil || user.suspendedUntil.getTime() > now))
    return user.suspendedUntil
      ? `This account is suspended until ${user.suspendedUntil.toISOString().slice(0, 16).replace('T', ' ')} UTC.`
      : 'This account is suspended.';
  return null;
}

export class AuthService {
  private readonly failures: WindowLimiter;
  private readonly mailLimit: WindowLimiter;

  constructor(
    private readonly db: Database,
    private readonly config: Config,
    private readonly mailer: Mailer,
    private readonly bus: Bus,
    private readonly invites: InviteService,
  ) {
    this.failures = new WindowLimiter(8 * config.rateLimitScale, 15 * 60_000);
    this.mailLimit = new WindowLimiter(4 * config.rateLimitScale, 60 * 60_000);
  }

  async register(input: {
    email: string;
    username: string;
    password: string;
    invite?: string;
    agreed?: boolean;
  }): Promise<RegisterResult> {
    const { inviteOnly } = this.config;
    if (inviteOnly) {
      // Asked before anything else, so that nobody without a code learns which names are taken.
      await this.invites.check(input.invite ?? '');
      if (!input.agreed)
        throw badRequest('Read the notes about the test and agree to them first.', {
          agreed: 'Tick this to take part.',
        });
    }
    const username = this.checkName(input.username);
    this.checkPassword(input.password, [username, input.email.split('@')[0]]);
    const passwordHash = await hashPassword(input.password);
    const [existing] = await this.db.select().from(users).where(eq(users.email, input.email));
    if (existing) {
      if (!this.config.requireVerification)
        throw conflict('That email cannot be used.', { email: 'Try signing in instead.' });
      // Same answer as success. Only the mailbox owner learns that the account exists.
      await this.mail(existing.email, 'You already have an OwlWorld account', [
        'Someone tried to create an OwlWorld account with this email address.',
        `You already have one, so nothing changed. Sign in at ${this.config.publicUrl}`,
        'If this was not you, you can ignore this message.',
      ]);
      return { next: 'verify' };
    }
    let user: User;
    try {
      // Together: a failed sign-up gives the invitation back.
      user = await this.db.transaction(async (tx) => {
        const entry = inviteOnly
          ? {
              inviteId: await this.invites.redeem(tx, input.invite ?? ''),
              agreedVersion: BETA_NOTICE.version,
              agreedAt: new Date(),
            }
          : {};
        const [created] = await tx
          .insert(users)
          .values({
            username,
            usernameKey: nameKey(username),
            email: input.email,
            passwordHash,
            ...entry,
          })
          .returning();
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflict('That username is taken.', { username: 'Pick another one.' });
      throw error;
    }
    await this.sendVerification(user);
    if (this.config.requireVerification) return { next: 'verify' };
    return { next: 'play', token: await this.createSession(user.id), user };
  }

  async login(email: string, password: string): Promise<{ token: string; user: User }> {
    if (this.failures.blocked(email)) throw tooMany();
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    const valid = user?.passwordHash
      ? await verifyPassword(password, user.passwordHash)
      : await verifyNothing(password);
    if (!user || !valid) {
      this.failures.hit(email);
      throw unauthorized('Email or password is incorrect.');
    }
    this.failures.clear(email);
    // Account state is only revealed to someone who knows the password.
    const blocked = restriction(user);
    if (blocked) throw forbidden(blocked);
    if (this.config.requireVerification && !user.emailVerifiedAt) {
      await this.sendVerification(user);
      throw new AppError(403, 'verify-email', 'Confirm your email first. We sent you a new link.');
    }
    return { token: await this.createSession(user.id), user };
  }

  async guest(name: string): Promise<{ token: string; user: User }> {
    if (!this.config.allowGuests) throw forbidden('Guest play is turned off here.');
    const base = this.checkName(name).slice(0, 14).trim();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const username = attempt === 0 ? base : `${base} ${100 + Math.floor(Math.random() * 9900)}`;
      try {
        const [user] = await this.db
          .insert(users)
          .values({ username, usernameKey: nameKey(username), isGuest: true })
          .returning();
        return { token: await this.createSession(user.id), user };
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw conflict('That name is busy. Try another.', { name: 'Try another name.' });
  }

  /** Turns a guest into a full account and keeps everything they have done. */
  async upgrade(user: User, email: string, password: string): Promise<User> {
    if (!user.isGuest) throw badRequest('This account is already registered.');
    this.checkPassword(password, [user.username, email.split('@')[0]]);
    const passwordHash = await hashPassword(password);
    try {
      const [updated] = await this.db
        .update(users)
        .set({ email, passwordHash, isGuest: false })
        .where(and(eq(users.id, user.id), eq(users.isGuest, true)))
        .returning();
      // Two upgrades at once: the first one won.
      if (!updated) throw badRequest('This account is already registered.');
      await this.sendVerification(updated);
      this.bus.emit('account', { userId: user.id });
      return updated;
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflict('That email cannot be used.', { email: 'Use a different email.' });
      throw error;
    }
  }

  async createSession(userId: string): Promise<string> {
    const token = newToken();
    await this.db.insert(sessions).values({
      tokenHash: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + this.config.sessionDays * DAY),
    });
    return token;
  }

  /** Resolves a cookie to its account. Expired, unknown, and restricted sessions all yield null. */
  async authenticate(token: string | undefined): Promise<User | null> {
    if (!token || token.length > 128) return null;
    const tokenHash = hashToken(token);
    const [row] = await this.db
      .select({ user: users, session: sessions })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())));
    if (!row || restriction(row.user)) return null;
    const now = Date.now();
    if (now - row.session.lastSeenAt.getTime() > 5 * 60_000) {
      // Active sessions slide forward, but never beyond 90 days from sign-in.
      const limit = row.session.createdAt.getTime() + 90 * DAY;
      const expiresAt = new Date(Math.min(limit, now + this.config.sessionDays * DAY));
      await this.db
        .update(sessions)
        .set({ lastSeenAt: new Date(now), expiresAt })
        .where(eq(sessions.tokenHash, tokenHash));
      await this.db
        .update(users)
        .set({ lastSeenAt: new Date(now) })
        .where(eq(users.id, row.user.id));
    }
    return row.user;
  }

  async logout(token: string | undefined, userId: string): Promise<void> {
    if (token) await this.db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    this.bus.emit('disconnect', { userId, reason: 'signed-out' });
  }

  async revokeSessions(userId: string, exceptToken?: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(
        exceptToken
          ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(exceptToken)))
          : eq(sessions.userId, userId),
      );
  }

  async sendVerification(user: User): Promise<void> {
    if (!user.email || user.emailVerifiedAt) return;
    const token = await this.issue(user.id, 'verify', VERIFY_HOURS * 3_600_000);
    await this.mail(user.email, 'Confirm your OwlWorld email', [
      `Hi ${user.username},`,
      `Confirm your email to finish setting up OwlWorld: ${this.config.publicUrl}/?verify=${token}`,
      `The link works for ${VERIFY_HOURS} hours.`,
    ]);
  }

  async verifyEmail(token: string): Promise<void> {
    const userId = await this.redeem(token, 'verify');
    await this.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  }

  /** Always succeeds from the caller's point of view, whether or not the email is known. */
  async requestReset(email: string): Promise<void> {
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    if (!user) return;
    const token = await this.issue(user.id, 'reset', RESET_MINUTES * 60_000);
    await this.mail(email, 'Reset your OwlWorld password', [
      `Hi ${user.username},`,
      `Choose a new password here: ${this.config.publicUrl}/?reset=${token}`,
      `The link works once, for ${RESET_MINUTES} minutes. If you did not ask for it, ignore this message.`,
    ]);
  }

  async resetPassword(token: string, password: string): Promise<void> {
    this.checkPassword(password, []);
    const passwordHash = await hashPassword(password);
    const userId = await this.redeem(token, 'reset');
    // Following the link also proves the mailbox belongs to them.
    const [user] = await this.db
      .update(users)
      .set({ passwordHash, emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` })
      .where(eq(users.id, userId))
      .returning();
    await this.revokeSessions(userId);
    if (user.email) this.failures.clear(user.email);
    this.bus.emit('disconnect', { userId, reason: 'signed-out' });
  }

  async changePassword(
    user: User,
    current: string,
    next: string,
    keepToken: string,
  ): Promise<void> {
    await this.confirmPassword(user, current);
    this.checkPassword(next, [user.username, user.email?.split('@')[0] ?? '']);
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(next) })
      .where(eq(users.id, user.id));
    await this.revokeSessions(user.id, keepToken);
  }

  async deleteAccount(
    user: User,
    password: string | undefined,
    beforeDelete: () => Promise<void>,
  ): Promise<void> {
    if (!user.isGuest) await this.confirmPassword(user, password ?? '');
    await beforeDelete();
    this.bus.emit('disconnect', { userId: user.id, reason: 'signed-out' });
    await this.db.delete(users).where(eq(users.id, user.id));
  }

  /** Removes expired sessions, used-up tokens, and guests nobody has come back to. */
  async cleanup(): Promise<void> {
    const now = new Date();
    await this.db.delete(sessions).where(lt(sessions.expiresAt, now));
    await this.db.delete(emailTokens).where(lt(emailTokens.expiresAt, now));
    await this.db
      .delete(users)
      .where(
        and(
          eq(users.isGuest, true),
          lt(users.lastSeenAt, new Date(now.getTime() - GUEST_DAYS * DAY)),
        ),
      );
  }

  private async confirmPassword(user: User, password: string): Promise<void> {
    const key = `confirm:${user.id}`;
    if (this.failures.blocked(key)) throw tooMany();
    if (user.passwordHash && (await verifyPassword(password, user.passwordHash))) return;
    this.failures.hit(key);
    throw forbidden('That password is not right.');
  }

  private checkName(raw: string): string {
    const problem = nameProblem(raw);
    if (problem) throw badRequest(problem, { username: problem, name: problem });
    return cleanText(raw, 64);
  }

  private checkPassword(password: string, identity: string[]): void {
    const problem = passwordProblem(password, identity);
    if (problem) throw badRequest(problem, { password: problem });
  }

  private async issue(
    userId: string,
    kind: 'verify' | 'reset',
    lifetimeMs: number,
  ): Promise<string> {
    const token = newToken();
    await this.db
      .delete(emailTokens)
      .where(and(eq(emailTokens.userId, userId), eq(emailTokens.kind, kind)));
    await this.db.insert(emailTokens).values({
      tokenHash: hashToken(token),
      userId,
      kind,
      expiresAt: new Date(Date.now() + lifetimeMs),
    });
    return token;
  }

  /** Deleting and returning in one statement means a link can never be used twice. */
  private async redeem(token: string, kind: 'verify' | 'reset'): Promise<string> {
    const [row] = await this.db
      .delete(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, hashToken(token)),
          eq(emailTokens.kind, kind),
          gt(emailTokens.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!row) throw badRequest('That link has expired or was already used.');
    return row.userId;
  }

  private async mail(to: string | null, subject: string, lines: string[]): Promise<void> {
    if (!to || !this.mailLimit.allow(to)) return;
    await this.mailer.send({ to, subject, text: lines.join('\n\n') });
  }
}
