import { randomAppearance } from '../../shared/core/appearance';
import { nameKey } from '../../shared/social/text';
import type { Database } from './db/client';
import { characters, friendships, users } from './db/schema';
import { hashPassword } from './services/passwords';

const ACCOUNTS = [
  { username: 'Dev Player', email: 'player@owlworld.test', role: 'player' as const },
  { username: 'Dev Friend', email: 'friend@owlworld.test', role: 'player' as const },
  { username: 'Dev Warden', email: 'moderator@owlworld.test', role: 'moderator' as const },
  { username: 'Dev Keeper', email: 'admin@owlworld.test', role: 'admin' as const },
];

/** Local accounts for trying things out. The password is printed, never used outside development. */
export async function seed(db: Database): Promise<void> {
  const password = process.env.SEED_PASSWORD ?? 'nested-owl-lantern';
  const passwordHash = await hashPassword(password);
  const ids: string[] = [];
  for (const [index, account] of ACCOUNTS.entries()) {
    const [user] = await db
      .insert(users)
      .values({
        ...account,
        usernameKey: nameKey(account.username),
        passwordHash,
        emailVerifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (!user) continue;
    ids.push(user.id);
    await db.insert(characters).values({
      userId: user.id,
      name: account.username,
      nameKey: nameKey(account.username),
      appearance: randomAppearance(index + 40),
    });
  }
  if (ids.length >= 2) {
    const [userA, userB] = [ids[0], ids[1]].sort();
    await db
      .insert(friendships)
      .values({ userA, userB, requestedBy: userA, acceptedAt: new Date() })
      .onConflictDoNothing();
  }
  console.log(`Seeded ${ids.length} accounts. Password for all of them: ${password}`);
  for (const account of ACCOUNTS) console.log(`  ${account.email} (${account.role})`);
}
