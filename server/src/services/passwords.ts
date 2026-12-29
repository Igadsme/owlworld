import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/** OWASP-recommended scrypt settings: 64 MB and two passes per guess. */
const PRODUCTION = { N: 2 ** 16, r: 8, p: 2 };
const TEST = { N: 2 ** 12, r: 8, p: 1 };
const KEY_LENGTH = 32;
const MAX_CONCURRENT = 4;

let running = 0;
const waiting: (() => void)[] = [];

/** Hashing is memory-hungry, so a login flood queues instead of exhausting the server. */
async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

const derive = (password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_LENGTH,
      { ...options, maxmem: 256 * 2 ** 20 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );

export async function hashPassword(password: string): Promise<string> {
  const { N, r, p } = process.env.NODE_ENV === 'test' ? TEST : PRODUCTION;
  const salt = randomBytes(16);
  const key = await limited(() => derive(password, salt, { N, r, p }));
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, N, r, p, salt, key] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await limited(() =>
    derive(password, Buffer.from(salt, 'base64url'), { N: Number(N), r: Number(r), p: Number(p) }),
  );
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

let decoy: Promise<string> | null = null;
/** Spends the same time as a real check, so response timing does not reveal which emails exist. */
export async function verifyNothing(password: string): Promise<false> {
  decoy ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(password, await decoy);
  return false;
}

const COMMON = [
  'password',
  'qwertyuiop',
  '1234567890',
  '0123456789',
  'letmein',
  'iloveyou',
  'welcome',
  'football',
  'baseball',
  'sunshine',
  'princess',
  'dragon',
  'monkey',
  'owlworld',
  'changeme',
  'administrator',
];

export function passwordProblem(password: string, identity: string[]): string | null {
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5) return 'Use a wider mix of characters.';
  const stripped = lower.replace(/[^a-z]/g, '');
  if (
    COMMON.some((word) => lower === word || stripped === word || lower.replace(/\d+$/, '') === word)
  )
    return 'That password is too common.';
  if (identity.some((part) => part.length >= 4 && lower.includes(part.toLowerCase())))
    return 'Leave your name and email out of your password.';
  return null;
}
