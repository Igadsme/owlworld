import { z } from 'zod';

const flag = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true');
const list = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** postgres:// URL. Development falls back to an embedded database under .data/. */
  DATABASE_URL: z.string().optional(),
  DATABASE_POOL: z.coerce.number().int().min(1).max(100).default(10),
  /** Public origin of the web client, used in emails and for Origin checks. */
  PUBLIC_URL: z.url().default('http://localhost:5173'),
  /** Additional origins allowed to call the API. */
  ALLOWED_ORIGINS: list,
  /** Number of reverse proxies in front of this server whose X-Forwarded-For is trusted. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  STATIC_DIR: z.string().optional(),
  SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  REQUIRE_EMAIL_VERIFICATION: z.enum(['true', 'false']).optional(),
  ALLOW_GUESTS: flag(true),
  /** A private test: new accounts need an invitation code, and there are no guests. */
  INVITE_ONLY: flag(false),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('OwlWorld <no-reply@localhost>'),
  WORLDS: z.string().default('Maple,Cedar,Juniper'),
  WORLD_CAPACITY: z.coerce.number().int().min(1).max(200).default(50),
  MAX_CONNECTIONS_PER_IP: z.coerce.number().int().min(1).max(1000).default(12),
  STUN_URLS: list,
  TURN_URLS: list,
  TURN_SECRET: z.string().optional(),
  /** Send all voice through the relay, so that players never learn each other's address. */
  VOICE_RELAY_ONLY: flag(false),
  /** Certificate and key files, to serve HTTPS directly. A proxy usually does this instead. */
  TLS_CERT: z.string().optional(),
  TLS_KEY: z.string().optional(),
  METRICS_TOKEN: z.string().min(16).optional(),
  /** A service that puts the small talk of the crowd into fresh words. Off when empty. */
  NPC_LINES_URL: z.url({ protocol: /^https?$/ }).optional(),
  NPC_LINES_TOKEN: z.string().optional(),
  /** Shifts the campus clock; staging and tests use it to pick a time of day. */
  CLOCK_OFFSET_MS: z.coerce.number().default(0),
  RATE_LIMIT_SCALE: z.coerce.number().min(1).max(1000).default(1),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: string;
  databaseUrl: string | null;
  databasePool: number;
  publicUrl: string;
  origins: string[];
  trustProxy: number;
  staticDir: string | null;
  sessionDays: number;
  requireVerification: boolean;
  allowGuests: boolean;
  inviteOnly: boolean;
  smtpUrl: string | null;
  mailFrom: string;
  worlds: string[];
  worldCapacity: number;
  maxConnectionsPerIp: number;
  stunUrls: string[];
  turnUrls: string[];
  turnSecret: string | null;
  voiceRelayOnly: boolean;
  tls: { cert: string; key: string } | null;
  metricsToken: string | null;
  lines: { url: string; token: string | null } | null;
  clockOffsetMs: number;
  rateLimitScale: number;
  secureCookies: boolean;
}

/** Reads and validates the environment. Unsafe production settings stop the server from booting. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const parsed = environmentSchema.safeParse(cleaned);
  if (!parsed.success)
    throw new Error(
      `Invalid configuration:\n${parsed.error.issues
        .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
        .join('\n')}`,
    );
  const env = parsed.data;
  const production = env.NODE_ENV === 'production';
  const publicUrl = new URL(env.PUBLIC_URL);
  const problems: string[] = [];
  if (production) {
    if (!env.DATABASE_URL) problems.push('DATABASE_URL is required.');
    if (publicUrl.protocol !== 'https:' && publicUrl.hostname !== 'localhost')
      problems.push('PUBLIC_URL must use https (localhost is exempt for smoke tests).');
    if (env.TURN_URLS.length > 0 && (env.TURN_SECRET ?? '').length < 24)
      problems.push('TURN_SECRET must be at least 24 characters when TURN_URLS is set.');
    if (env.REQUIRE_EMAIL_VERIFICATION !== 'false' && !env.SMTP_URL)
      problems.push('SMTP_URL is required unless REQUIRE_EMAIL_VERIFICATION=false.');
    if (env.RATE_LIMIT_SCALE !== 1) problems.push('RATE_LIMIT_SCALE must be 1.');
  }
  if (env.VOICE_RELAY_ONLY && (env.TURN_URLS.length === 0 || !env.TURN_SECRET))
    problems.push('VOICE_RELAY_ONLY needs TURN_URLS and TURN_SECRET, or nobody could hear anyone.');
  if (production && env.NPC_LINES_URL?.startsWith('http:'))
    problems.push('NPC_LINES_URL must use https.');
  if (Boolean(env.TLS_CERT) !== Boolean(env.TLS_KEY))
    problems.push('TLS_CERT and TLS_KEY go together.');
  if (problems.length > 0) throw new Error(`Refusing to start:\n  ${problems.join('\n  ')}`);
  return {
    env: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL ?? null,
    databasePool: env.DATABASE_POOL,
    publicUrl: publicUrl.origin,
    origins: [publicUrl.origin, ...env.ALLOWED_ORIGINS],
    trustProxy: env.TRUST_PROXY,
    staticDir: env.STATIC_DIR ?? null,
    sessionDays: env.SESSION_DAYS,
    requireVerification: env.REQUIRE_EMAIL_VERIFICATION
      ? env.REQUIRE_EMAIL_VERIFICATION === 'true'
      : production,
    allowGuests: env.ALLOW_GUESTS && !env.INVITE_ONLY,
    inviteOnly: env.INVITE_ONLY,
    smtpUrl: env.SMTP_URL ?? null,
    mailFrom: env.MAIL_FROM,
    worlds: env.WORLDS.split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    worldCapacity: env.WORLD_CAPACITY,
    maxConnectionsPerIp: env.MAX_CONNECTIONS_PER_IP,
    stunUrls: env.STUN_URLS,
    turnUrls: env.TURN_URLS,
    turnSecret: env.TURN_SECRET ?? null,
    voiceRelayOnly: env.VOICE_RELAY_ONLY,
    tls: env.TLS_CERT && env.TLS_KEY ? { cert: env.TLS_CERT, key: env.TLS_KEY } : null,
    lines: env.NPC_LINES_URL
      ? { url: env.NPC_LINES_URL, token: env.NPC_LINES_TOKEN ?? null }
      : null,
    metricsToken: env.METRICS_TOKEN ?? null,
    clockOffsetMs: env.CLOCK_OFFSET_MS,
    rateLimitScale: env.RATE_LIMIT_SCALE,
    secureCookies: publicUrl.protocol === 'https:',
  };
}
