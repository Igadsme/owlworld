/**
 * What someone agrees to before they join an invitation-only test. Change the version whenever the
 * meaning changes, so that the server records which text each person saw.
 */
export const BETA_NOTICE = {
  version: '2026-12-31',
  points: [
    'This is an unfinished test version. It will have faults, and progress may be reset.',
    'I am 18 or older, and I was invited to take part.',
    'The server stores my email, username, characters, progress, friends, messages, and the feedback I send. It does not store local chat or voice. I can download everything or delete my account at any time.',
    'Recent public chat is attached when another player reports me, and moderators can restrict my account.',
    'OwlWorld is an independent project. Kennesaw State University did not make, endorse, or review it.',
  ],
} as const;

/** Letters and digits that nobody mixes up when reading a code aloud. */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
export const INVITE_LENGTH = 12;

/** Takes a code the way people type it: any case, with or without dashes and spaces. */
export function normalizeInvite(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return code.length === INVITE_LENGTH && [...code].every((c) => INVITE_ALPHABET.includes(c))
    ? code
    : null;
}

export const formatInvite = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-');
