import { createHash, randomInt } from 'node:crypto';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { AdminInvite } from '../../../shared/protocol/api';
import {
  formatInvite,
  INVITE_ALPHABET,
  INVITE_LENGTH,
  normalizeInvite,
} from '../../../shared/protocol/beta';
import type { Database } from '../db/client';
import { invites, type Invite, type User } from '../db/schema';
import { badRequest, notFound } from '../errors';
import type { ModerationService } from './moderation';

const DAY = 86_400_000;
const hash = (code: string): string => createHash('sha256').update(code).digest('hex');
const usable = (code: string) =>
  and(
    eq(invites.codeHash, hash(code)),
    isNull(invites.revokedAt),
    gt(invites.expiresAt, new Date()),
    lt(invites.uses, invites.maxUses),
  );
/** One answer for wrong, used, expired, and withdrawn codes, so guessing teaches nothing. */
const refused = () =>
  badRequest('That invitation code does not work.', {
    invite: 'Check it, or ask whoever invited you for a new one.',
  });

type Writer = Pick<Database, 'update'>;

/** Codes that let people into a private test. Only their hashes are stored. */
export class InviteService {
  constructor(
    private readonly db: Database,
    private readonly moderation: ModerationService,
  ) {}

  async check(text: string): Promise<void> {
    const code = normalizeInvite(text);
    if (!code) throw refused();
    const [found] = await this.db.select({ id: invites.id }).from(invites).where(usable(code));
    if (!found) throw refused();
  }

  /** Uses the code up. One statement, so two people cannot share the last use. */
  async redeem(tx: Writer, text: string): Promise<string> {
    const code = normalizeInvite(text);
    if (!code) throw refused();
    const [used] = await tx
      .update(invites)
      .set({ uses: sql`${invites.uses} + 1` })
      .where(usable(code))
      .returning({ id: invites.id });
    if (!used) throw refused();
    return used.id;
  }

  /** The only time the code itself can be seen. */
  async create(
    actor: User | null,
    input: { label: string; uses: number; days: number },
  ): Promise<{ code: string }> {
    const code = Array.from(
      { length: INVITE_LENGTH },
      () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)],
    ).join('');
    await this.db.insert(invites).values({
      codeHash: hash(code),
      label: input.label,
      maxUses: input.uses,
      expiresAt: new Date(Date.now() + input.days * DAY),
      createdBy: actor?.id ?? null,
    });
    await this.moderation.audit(actor, 'invite', null, `${input.label}, ${input.uses} use(s)`);
    return { code: formatInvite(code) };
  }

  async revoke(actor: User, id: string): Promise<void> {
    const [row] = await this.db
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(and(eq(invites.id, id), isNull(invites.revokedAt)))
      .returning();
    if (!row) throw notFound('That invitation is already withdrawn.');
    await this.moderation.audit(actor, 'invite withdrawn', null, row.label);
  }

  async list(): Promise<AdminInvite[]> {
    const rows = await this.db.select().from(invites).orderBy(desc(invites.createdAt)).limit(200);
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      uses: row.uses,
      maxUses: row.maxUses,
      expiresAt: row.expiresAt.toISOString(),
      state: state(row),
    }));
  }
}

function state(row: Invite): AdminInvite['state'] {
  if (row.revokedAt) return 'revoked';
  if (row.uses >= row.maxUses) return 'used';
  return row.expiresAt.getTime() <= Date.now() ? 'expired' : 'open';
}
