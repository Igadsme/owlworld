/** Text rules shared by the client (instant feedback) and the server (enforcement). */

export const CHAT_LIMIT = 240;
export const NAME_MIN = 2;
export const NAME_MAX = 20;

/** Removes control characters, bidi overrides, and zero-width tricks, then collapses whitespace. */
export function cleanText(raw: string, limit = CHAT_LIMIT): string {
  return raw
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/gu, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

const BLOCKED_WORDS = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'asshole',
  'dickhead',
  'whore',
  'slut',
  'retard',
];
const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

const unleet = (text: string): string =>
  text.toLowerCase().replace(/[013457@$!]/g, (char) => LEET[char] ?? char);

/** Masks blocked words, including simple character swaps, while leaving everything else intact. */
export function maskProfanity(text: string): string {
  return text.replace(/[\p{L}\p{N}@$!]+/gu, (word) =>
    BLOCKED_WORDS.some((blocked) => unleet(word).includes(blocked))
      ? '*'.repeat(word.length)
      : word,
  );
}

const RESERVED = [
  'admin',
  'administrator',
  'moderator',
  'mod',
  'owlworld',
  'staff',
  'system',
  'support',
  'official',
  'server',
];

/** Folds look-alike characters so "Adm1n", "ADMIN", and "a d m i n" compare equal. */
export function nameKey(name: string): string {
  return unleet(name.normalize('NFKD').replace(/\p{M}/gu, ''))
    .replace(/[l|]/g, 'i')
    .replace(/[^a-z]/g, (char) => (/[0-9]/.test(char) ? char : ''))
    .replace(/l/g, 'i')
    .replace(/vv/g, 'w')
    .replace(/rn/g, 'm');
}

const RESERVED_KEYS = new Set(RESERVED.map(nameKey));

export function nameProblem(raw: string): string | null {
  const name = cleanText(raw, 64);
  if (name.length < NAME_MIN) return `Use at least ${NAME_MIN} characters.`;
  if (name.length > NAME_MAX) return `Keep it to ${NAME_MAX} characters.`;
  if (!/^[A-Za-z0-9][A-Za-z0-9 .'-]*$/.test(name))
    return 'Use letters, numbers, spaces, dots, dashes, or apostrophes.';
  if (!/[A-Za-z]/.test(name)) return 'Include at least one letter.';
  if (RESERVED_KEYS.has(nameKey(name))) return 'That name is reserved.';
  if (maskProfanity(name.replace(/[ .'-]/g, '')).includes('*')) return 'Pick a different name.';
  return null;
}
