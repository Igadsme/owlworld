import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Inventory } from '../../../shared/activities/items';
import { getItem } from '../../../shared/activities/items';
import { readProgress, type Progress } from '../../../shared/activities/quests';
import { completeLook, requiredItems, type Appearance } from '../../../shared/core/appearance';
import type { Settings } from '../../../shared/core/settings';
import {
  DEFAULT_PRIVACY,
  MAX_CHARACTERS,
  type ActivityEntry,
  type CharacterSummary,
  type Me,
  type Privacy,
} from '../../../shared/protocol/api';
import { campusOf } from '../../../shared/world/campus';
import { isZoneId } from '../../../shared/world/zones';
import type { PlayerSave } from '../../../shared/sim/WorldSim';
import { cleanText, nameKey, nameProblem } from '../../../shared/social/text';
import type { Database } from '../db/client';
import {
  activityLog,
  characters,
  inventoryItems,
  playerProgress,
  users,
  type User,
} from '../db/schema';
import { badRequest, conflict, isUniqueViolation, notFound } from '../errors';
import type { Bus } from './bus';

export const privacyOf = (user: Pick<User, 'privacy'>): Privacy => ({
  ...DEFAULT_PRIVACY,
  ...user.privacy,
});

const summary = (row: typeof characters.$inferSelect): CharacterSummary => ({
  id: row.id,
  name: row.name,
  appearance: completeLook(row.appearance),
  campus: row.x !== null && isZoneId(row.zone) ? campusOf(row.zone) : null,
});

export class PlayerService {
  constructor(
    private readonly db: Database,
    private readonly bus: Bus,
  ) {}

  async me(user: User): Promise<Me> {
    const [list, state] = await Promise.all([this.characters(user.id), this.loadState(user.id)]);
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
      guest: user.isGuest,
      role: user.role,
      bio: user.bio,
      privacy: privacyOf(user),
      settings: user.settings,
      characters: list,
      ...state,
    };
  }

  async find(id: string): Promise<User | undefined> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async characters(userId: string): Promise<CharacterSummary[]> {
    const rows = await this.db
      .select()
      .from(characters)
      .where(eq(characters.userId, userId))
      .orderBy(characters.createdAt);
    return rows.map(summary);
  }

  async character(userId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(characters)
      .where(and(eq(characters.id, id), eq(characters.userId, userId)));
    if (!row) throw notFound('That character does not exist.');
    return row;
  }

  private async checkLook(userId: string, appearance: Appearance): Promise<void> {
    const needed = requiredItems(appearance);
    if (needed.length === 0) return;
    const { inventory } = await this.loadState(userId);
    if (needed.some((item) => !inventory[item]))
      throw badRequest('Your character is wearing something you have not unlocked yet.');
  }

  async createCharacter(
    user: User,
    name: string,
    appearance: Appearance,
  ): Promise<CharacterSummary> {
    const problem = nameProblem(name);
    if (problem) throw badRequest(problem, { name: problem });
    await this.checkLook(user.id, appearance);
    const clean = cleanText(name, 64);
    try {
      return await this.db.transaction(async (tx) => {
        // Lock the account row so parallel requests cannot slip past the limit.
        await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
        const owned = await tx.$count(characters, eq(characters.userId, user.id));
        if (owned >= MAX_CHARACTERS) throw badRequest(`You can have ${MAX_CHARACTERS} characters.`);
        const [row] = await tx
          .insert(characters)
          .values({ userId: user.id, name: clean, nameKey: nameKey(clean), appearance })
          .returning();
        return summary(row);
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflict('That name is taken.', { name: 'That name is taken.' });
      throw error;
    }
  }

  async updateCharacter(
    user: User,
    id: string,
    name: string,
    appearance: Appearance,
  ): Promise<CharacterSummary> {
    const problem = nameProblem(name);
    if (problem) throw badRequest(problem, { name: problem });
    await this.checkLook(user.id, appearance);
    const clean = cleanText(name, 64);
    try {
      const [row] = await this.db
        .update(characters)
        .set({ name: clean, nameKey: nameKey(clean), appearance, updatedAt: new Date() })
        .where(and(eq(characters.id, id), eq(characters.userId, user.id)))
        .returning();
      if (!row) throw notFound('That character does not exist.');
      this.bus.emit('character', { userId: user.id, characterId: id, appearance });
      return summary(row);
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflict('That name is taken.', { name: 'That name is taken.' });
      throw error;
    }
  }

  async deleteCharacter(user: User, id: string): Promise<void> {
    const removed = await this.db
      .delete(characters)
      .where(and(eq(characters.id, id), eq(characters.userId, user.id)))
      .returning({ id: characters.id });
    if (removed.length === 0) throw notFound('That character does not exist.');
    this.bus.emit('character', { userId: user.id, characterId: id });
  }

  async loadState(userId: string): Promise<{ progress: Progress; inventory: Inventory }> {
    const [saved, items] = await Promise.all([
      this.db.select().from(playerProgress).where(eq(playerProgress.userId, userId)),
      this.db.select().from(inventoryItems).where(eq(inventoryItems.userId, userId)),
    ]);
    return {
      progress: readProgress(saved[0]?.data),
      inventory: Object.fromEntries(
        items.filter((item) => getItem(item.itemId)).map((item) => [item.itemId, item.quantity]),
      ),
    };
  }

  /** Writes progress, inventory, look, and position together so a crash cannot split them. */
  async saveState(input: {
    userId: string;
    characterId: string;
    progress: Progress;
    inventory: Inventory;
    appearance: Appearance;
    save: PlayerSave;
  }): Promise<void> {
    const { userId, progress, inventory, save } = input;
    await this.db.transaction(async (tx) => {
      const [exists] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for('key share');
      // The account may have been deleted while its last save was queued.
      if (!exists) return;
      await tx
        .insert(playerProgress)
        .values({ userId, data: progress })
        .onConflictDoUpdate({
          target: playerProgress.userId,
          set: { data: progress, updatedAt: new Date() },
        });
      const rows = Object.entries(inventory)
        .filter(([, quantity]) => quantity > 0)
        .map(([itemId, quantity]) => ({ userId, itemId, quantity }));
      const kept = rows.map((row) => row.itemId);
      const stored = await tx
        .select({ itemId: inventoryItems.itemId })
        .from(inventoryItems)
        .where(eq(inventoryItems.userId, userId));
      const gone = stored.map((row) => row.itemId).filter((itemId) => !kept.includes(itemId));
      if (gone.length > 0)
        await tx
          .delete(inventoryItems)
          .where(and(eq(inventoryItems.userId, userId), inArray(inventoryItems.itemId, gone)));
      if (rows.length > 0)
        await tx
          .insert(inventoryItems)
          .values(rows)
          .onConflictDoUpdate({
            target: [inventoryItems.userId, inventoryItems.itemId],
            set: { quantity: sql`excluded.quantity` },
          });
      await tx
        .update(characters)
        .set({
          appearance: input.appearance,
          zone: save.zone,
          x: save.position[0],
          y: save.position[1],
          z: save.position[2],
          facing: save.facing,
          updatedAt: new Date(),
        })
        .where(and(eq(characters.id, input.characterId), eq(characters.userId, userId)));
    });
  }

  async logActivity(userId: string, kind: string, ref: string): Promise<void> {
    await this.db.insert(activityLog).values({ userId, kind, ref: ref.slice(0, 200) });
  }

  async activity(userId: string): Promise<ActivityEntry[]> {
    const rows = await this.db
      .select()
      .from(activityLog)
      .where(eq(activityLog.userId, userId))
      .orderBy(desc(activityLog.id))
      .limit(50);
    return rows.map((row) => ({ kind: row.kind, ref: row.ref, at: row.createdAt.toISOString() }));
  }

  async updateSettings(userId: string, settings: Settings): Promise<void> {
    await this.db.update(users).set({ settings }).where(eq(users.id, userId));
  }

  async updatePrivacy(userId: string, privacy: Privacy): Promise<void> {
    await this.db.update(users).set({ privacy }).where(eq(users.id, userId));
    this.bus.emit('account', { userId });
  }

  async updateBio(userId: string, bio: string): Promise<void> {
    await this.db
      .update(users)
      .set({ bio: cleanText(bio, 200) })
      .where(eq(users.id, userId));
  }
}
