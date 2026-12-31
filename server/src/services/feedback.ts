import { desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { AdminFeedback, FeedbackView, feedbackSchema } from '../../../shared/protocol/api';
import type { Database } from '../db/client';
import { feedback, users, type User } from '../db/schema';
import { notFound, tooMany } from '../errors';
import { WindowLimiter } from './limits';

const view = (row: typeof feedback.$inferSelect): FeedbackView => ({
  id: row.id,
  kind: row.kind,
  text: row.body,
  version: row.version,
  context: row.context,
  at: row.createdAt.toISOString(),
});

/** Bug reports and ideas from players. Seen by moderators, deleted with the account. */
export class FeedbackService {
  private readonly limit: WindowLimiter;

  constructor(
    private readonly db: Database,
    rateLimitScale: number,
  ) {
    this.limit = new WindowLimiter(10 * rateLimitScale, 60 * 60_000);
  }

  async send(user: User, input: z.output<typeof feedbackSchema>): Promise<void> {
    if (!this.limit.allow(user.id)) throw tooMany();
    const { kind, text, version, context } = input;
    await this.db.insert(feedback).values({ userId: user.id, kind, body: text, version, context });
  }

  async mine(userId: string): Promise<FeedbackView[]> {
    const rows = await this.db
      .select()
      .from(feedback)
      .where(eq(feedback.userId, userId))
      .orderBy(desc(feedback.createdAt));
    return rows.map(view);
  }

  async list(status: 'open' | 'closed'): Promise<AdminFeedback[]> {
    const rows = await this.db
      .select({ row: feedback, name: users.username })
      .from(feedback)
      .innerJoin(users, eq(users.id, feedback.userId))
      .where(eq(feedback.status, status))
      .orderBy(desc(feedback.createdAt))
      .limit(100);
    return rows.map(({ row, name }) => ({
      ...view(row),
      from: { id: row.userId, name },
      status: row.status,
    }));
  }

  async setStatus(id: string, status: 'open' | 'closed'): Promise<void> {
    const [row] = await this.db
      .update(feedback)
      .set({ status })
      .where(eq(feedback.id, id))
      .returning({ id: feedback.id });
    if (!row) throw notFound('That feedback is gone.');
  }
}
