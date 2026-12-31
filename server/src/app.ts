import { createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { z } from 'zod';
import {
  changePasswordSchema,
  characterSchema,
  deleteAccountSchema,
  emailSchema,
  feedbackSchema,
  feedbackStatusSchema,
  groupSchema,
  guestSchema,
  idBodySchema,
  inviteSchema,
  loginSchema,
  privacySchema,
  profileSchema,
  registerSchema,
  reportSchema,
  resetSchema,
  resolveSchema,
  restrictSchema,
  roleSchema,
  settingsSchema,
  tokenSchema,
  upgradeSchema,
  type AdminOverview,
  type ApiError,
  type Role,
} from '../../shared/protocol/api';
import { VERSION } from '../../shared/version';
import type { Config } from './config';
import type { DatabaseHandle } from './db/client';
import type { User } from './db/schema';
import { AppError, badRequest, forbidden, unauthorized } from './errors';
import { ErrorLog, renderMetrics } from './monitoring';
import { Gateway } from './realtime/Gateway';
import { AuthService } from './services/auth';
import { Bus } from './services/bus';
import { FeedbackService } from './services/feedback';
import { InviteService } from './services/invites';
import { createMailer, type Mailer } from './services/mail';
import { ModerationService } from './services/moderation';
import { PlayerService } from './services/players';
import { SocialService } from './services/social';

const CLEANUP_MS = 30 * 60_000;

declare module 'fastify' {
  interface FastifyRequest {
    account: User | null;
    sessionToken: string | null;
  }
}

export interface App {
  http: FastifyInstance;
  gateway: Gateway;
  auth: AuthService;
  invites: InviteService;
  moderation: ModerationService;
  close: () => Promise<void>;
}

export async function createApp(
  config: Config,
  database: DatabaseHandle,
  options: { mailer?: Mailer } = {},
): Promise<App> {
  const errors = new ErrorLog();
  const http = Fastify({
    ...(config.tls
      ? { https: { cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key) } }
      : {}),
    logger: {
      level: config.logLevel,
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
      serializers: {
        // Query strings can hold one-time tokens, so only the path is logged.
        req: (request: FastifyRequest) => ({
          method: request.method,
          path: request.url.split('?')[0],
          id: request.id,
        }),
      },
    },
    trustProxy: (_address: string, hop: number) => hop < config.trustProxy,
    bodyLimit: 32 * 1024,
    requestTimeout: 20_000,
    forceCloseConnections: true,
  });
  const cookieName = config.secureCookies ? '__Host-owl_session' : 'owl_session';
  const bus = new Bus();
  const mailer = options.mailer ?? createMailer(config);
  const { db } = database;
  const players = new PlayerService(db, bus);
  const social = new SocialService(db, bus, config.rateLimitScale);
  const moderation = new ModerationService(db, bus, social);
  const invites = new InviteService(db, moderation);
  const feedback = new FeedbackService(db, config.rateLimitScale);
  const auth = new AuthService(db, config, mailer, bus, invites);

  const clientIp = (request: IncomingMessage): string => {
    const direct = request.socket.remoteAddress ?? 'unknown';
    if (config.trustProxy === 0) return direct;
    const header = request.headers['x-forwarded-for'];
    const chain = (Array.isArray(header) ? header.join(',') : (header ?? ''))
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return chain[chain.length - config.trustProxy] ?? direct;
  };
  const gateway = new Gateway({
    config,
    auth,
    players,
    social,
    bus,
    log: http.log,
    cookieName,
    clientIp,
  });

  await http.register(cookie);
  await http.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // The mesh decompressor is WebAssembly; this allows that without allowing eval.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", ...config.origins.map((origin) => origin.replace(/^http/, 'ws'))],
        mediaSrc: ["'self'", 'blob:'],
        workerSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Only a real deployment: browsers would remember it for a home-made certificate too.
    strictTransportSecurity:
      config.secureCookies && config.env === 'production'
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
  });
  await http.register(rateLimit, {
    max: 240 * config.rateLimitScale,
    timeWindow: 60_000,
    allowList: (request) => !request.url.startsWith('/api/'),
    errorResponseBuilder: () =>
      new AppError(429, 'rate-limited', 'Too many requests. Wait a little and try again.'),
  });

  http.decorateRequest('account', null);
  http.decorateRequest('sessionToken', null);

  http.addHook('onRequest', async (request, reply) => {
    reply.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    if (!request.url.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    if (request.method === 'GET' || request.method === 'HEAD') return;
    // CSRF: SameSite cookies plus a strict Origin match on everything that changes state.
    if (!config.origins.includes(request.headers.origin ?? ''))
      throw forbidden('Unexpected origin.');
  });

  http.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      const body: ApiError = {
        error: error.code,
        message: error.message,
        ...(error.fields ? { fields: error.fields } : {}),
      };
      return reply.status(error.status).send(body);
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status < 500)
      return reply
        .status(status)
        .send({ error: 'bad-request', message: 'That request was not valid.' });
    errors.record(error, `${request.method} ${request.routeOptions.url ?? 'unknown'}`);
    request.log.error({ err: error }, 'request failed');
    return reply
      .status(500)
      .send({ error: 'server', message: 'Something went wrong on our side. Try again shortly.' });
  });

  const parse = <T extends z.ZodType>(schema: T, request: FastifyRequest): z.output<T> => {
    const result = schema.safeParse(request.body ?? {});
    if (result.success) return result.data;
    const fields = Object.fromEntries(
      result.error.issues.map((issue) => [String(issue.path[0] ?? 'form'), issue.message]),
    );
    throw badRequest('Check the highlighted fields.', fields);
  };
  const setSession = (reply: FastifyReply, token: string): void => {
    void reply.setCookie(cookieName, token, {
      path: '/',
      httpOnly: true,
      secure: config.secureCookies,
      sameSite: 'lax',
      maxAge: config.sessionDays * 86_400,
    });
  };
  const loadAccount = async (request: FastifyRequest): Promise<void> => {
    const token = request.cookies[cookieName];
    request.account = await auth.authenticate(token);
    request.sessionToken = request.account && token ? token : null;
  };
  const signedIn = async (request: FastifyRequest): Promise<void> => {
    await loadAccount(request);
    if (!request.account) throw unauthorized();
  };
  const staff =
    (minimum: Role) =>
    async (request: FastifyRequest): Promise<void> => {
      await signedIn(request);
      const role = request.account?.role;
      if (role !== 'admin' && !(minimum === 'moderator' && role === 'moderator')) throw forbidden();
    };
  const account = (request: FastifyRequest): User => {
    if (!request.account) throw unauthorized();
    return request.account;
  };
  const uuidParam = (request: FastifyRequest, name = 'id'): string => {
    const value = (request.params as Record<string, string>)[name];
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
      throw badRequest('Unknown id.');
    return value.toLowerCase();
  };
  const strict = {
    config: { rateLimit: { max: 12 * config.rateLimitScale, timeWindow: 60_000 } },
  };
  const ok = { ok: true };

  // Health and metrics

  http.get('/healthz', () => ({ status: 'ok', version: VERSION }));
  http.get('/readyz', async (_request, reply) => {
    try {
      await database.query('SELECT 1');
      return { status: 'ready' };
    } catch {
      return reply.status(503).send({ status: 'database unavailable' });
    }
  });
  http.get('/metrics', (request, reply) => {
    const given = Buffer.from(request.headers.authorization?.replace(/^Bearer /, '') ?? '');
    const expected = Buffer.from(config.metricsToken ?? '');
    if (
      expected.length === 0 ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    )
      return reply.status(404).send({ error: 'not-found', message: 'Not found.' });
    return reply.type('text/plain; version=0.0.4').send(renderMetrics(gateway));
  });

  // Accounts

  http.post('/api/auth/register', strict, async (request, reply) => {
    const result = await auth.register(parse(registerSchema, request));
    if (result.next === 'verify') return reply.status(202).send({ next: 'verify' });
    setSession(reply, result.token);
    return reply.status(201).send({ next: 'play' });
  });
  http.post('/api/auth/login', strict, async (request, reply) => {
    const { email, password } = parse(loginSchema, request);
    const { token } = await auth.login(email, password);
    setSession(reply, token);
    return ok;
  });
  http.post('/api/auth/guest', strict, async (request, reply) => {
    const { token } = await auth.guest(parse(guestSchema, request).name);
    setSession(reply, token);
    return reply.status(201).send(ok);
  });
  http.post('/api/auth/logout', { preHandler: loadAccount }, async (request, reply) => {
    if (request.account) await auth.logout(request.sessionToken ?? undefined, request.account.id);
    void reply.clearCookie(cookieName, { path: '/', secure: config.secureCookies });
    return ok;
  });
  http.post('/api/auth/verify', strict, async (request) => {
    await auth.verifyEmail(parse(tokenSchema, request).token);
    return ok;
  });
  http.post('/api/auth/forgot', strict, async (request) => {
    // Not awaited: the reply takes the same time whether or not the address is known.
    void auth
      .requestReset(parse(emailSchema, request).email)
      .catch((error: unknown) => request.log.error({ err: error }, 'reset mail failed'));
    return ok;
  });
  http.post('/api/auth/reset', strict, async (request) => {
    const { token, password } = parse(resetSchema, request);
    await auth.resetPassword(token, password);
    return ok;
  });

  http.get('/api/session', { preHandler: loadAccount }, async (request) => ({
    me: request.account ? await players.me(request.account) : null,
    guests: config.allowGuests,
    inviteOnly: config.inviteOnly,
    verification: config.requireVerification,
  }));

  await http.register(async (scope) => {
    scope.addHook('preHandler', signedIn);

    scope.post('/api/me/upgrade', strict, async (request) => {
      const { email, password } = parse(upgradeSchema, request);
      await auth.upgrade(account(request), email, password);
      return ok;
    });
    scope.post('/api/me/verification', strict, async (request) => {
      await auth.sendVerification(account(request));
      return ok;
    });
    scope.post('/api/me/password', strict, async (request) => {
      const { current, next } = parse(changePasswordSchema, request);
      await auth.changePassword(account(request), current, next, request.sessionToken ?? '');
      return ok;
    });
    scope.post('/api/me/delete', strict, async (request, reply) => {
      const user = account(request);
      const { password } = parse(deleteAccountSchema, request);
      // The group carries on under its next member instead of vanishing with its owner.
      await auth.deleteAccount(user, password, () => social.leaveGroup(user));
      void reply.clearCookie(cookieName, { path: '/', secure: config.secureCookies });
      return ok;
    });
    scope.put('/api/me/settings', async (request) => {
      await players.updateSettings(account(request).id, parse(settingsSchema.strict(), request));
      return ok;
    });
    scope.put('/api/me/privacy', async (request) => {
      await players.updatePrivacy(account(request).id, parse(privacySchema, request));
      return ok;
    });
    scope.put('/api/me/profile', async (request) => {
      await players.updateBio(account(request).id, parse(profileSchema, request).bio);
      return ok;
    });
    scope.get('/api/me/activity', async (request) => players.activity(account(request).id));
    scope.get('/api/me/export', async (request) => {
      const user = account(request);
      const [me, activity, friends, sent] = await Promise.all([
        players.me(user),
        players.activity(user.id),
        social.friends(user),
        feedback.mine(user.id),
      ]);
      return {
        exportedAt: new Date().toISOString(),
        account: me,
        agreed: user.agreedAt
          ? { version: user.agreedVersion, at: user.agreedAt.toISOString() }
          : null,
        activity,
        friends,
        feedback: sent,
      };
    });

    scope.post('/api/characters', strict, async (request, reply) => {
      const { name, appearance } = parse(characterSchema, request);
      return reply
        .status(201)
        .send(await players.createCharacter(account(request), name, appearance));
    });
    scope.put('/api/characters/:id', async (request) => {
      const { name, appearance } = parse(characterSchema, request);
      return players.updateCharacter(account(request), uuidParam(request), name, appearance);
    });
    scope.delete('/api/characters/:id', async (request) => {
      await players.deleteCharacter(account(request), uuidParam(request));
      return ok;
    });

    scope.get('/api/worlds', () => gateway.summaries());
    scope.get('/api/voice/ice', (request) => iceServers(config, account(request).id));

    scope.get('/api/friends', async (request) => social.friends(account(request)));
    scope.post('/api/friends', async (request) => ({
      status: await social.requestFriend(account(request), parse(idBodySchema, request).id),
    }));
    scope.post('/api/friends/:id/accept', async (request) => {
      await social.acceptFriend(account(request), uuidParam(request));
      return ok;
    });
    scope.delete('/api/friends/:id', async (request) => {
      await social.removeFriend(account(request), uuidParam(request));
      return ok;
    });
    scope.post('/api/blocks', async (request) => {
      await social.block(account(request), parse(idBodySchema, request).id);
      return ok;
    });
    scope.delete('/api/blocks/:id', async (request) => {
      await social.unblock(account(request), uuidParam(request));
      return ok;
    });
    scope.get('/api/players/:id', async (request) =>
      social.profile(account(request), uuidParam(request)),
    );
    scope.post('/api/reports', async (request, reply) => {
      const { target, reason, details } = parse(reportSchema, request);
      await social.report(account(request), target, reason, details, gateway.evidence(target));
      return reply.status(201).send(ok);
    });

    scope.post('/api/feedback', async (request, reply) => {
      await feedback.send(account(request), parse(feedbackSchema, request));
      return reply.status(201).send(ok);
    });

    scope.get('/api/group', async (request) => social.groups(account(request)));
    scope.post('/api/group', async (request, reply) => {
      await social.createGroup(account(request), parse(groupSchema, request).name);
      return reply.status(201).send(ok);
    });
    scope.delete('/api/group', async (request) => {
      await social.leaveGroup(account(request));
      return ok;
    });
    scope.post('/api/group/invites', async (request) => {
      await social.inviteToGroup(account(request), parse(idBodySchema, request).id);
      return ok;
    });
    scope.post('/api/group/invites/:id/accept', async (request) => {
      await social.answerInvite(account(request), uuidParam(request), true);
      return ok;
    });
    scope.delete('/api/group/invites/:id', async (request) => {
      await social.answerInvite(account(request), uuidParam(request), false);
      return ok;
    });
    scope.delete('/api/group/members/:id', async (request) => {
      await social.removeMember(account(request), uuidParam(request));
      return ok;
    });

    scope.get('/api/messages/:channel/:id', async (request) => {
      const { channel } = request.params as { channel: string };
      if (channel !== 'dm' && channel !== 'group') throw badRequest('Unknown channel.');
      const before = Number((request.query as { before?: string }).before);
      return social.history(
        account(request),
        channel,
        uuidParam(request),
        Number.isSafeInteger(before) && before > 0 ? before : undefined,
      );
    });
    scope.get('/api/notifications', async (request) => social.notifications(account(request).id));
    scope.post('/api/notifications/read', async (request) => {
      await social.readNotifications(account(request).id);
      return ok;
    });
  });

  // Administration

  await http.register(async (scope) => {
    scope.addHook('preHandler', staff('moderator'));

    scope.get('/api/admin/overview', async (): Promise<AdminOverview> => {
      const memory = process.memoryUsage();
      const counts = await moderation.counts().catch(() => null);
      return {
        uptimeSeconds: Math.round(process.uptime()),
        version: VERSION,
        memoryMb: Math.round(memory.rss / 2 ** 20),
        cpuPercent: errors.cpuPercent(),
        database: counts ? 'ok' : 'down',
        users: counts?.users ?? 0,
        openReports: counts?.openReports ?? 0,
        worlds: gateway.worlds.map((world) => ({
          ...world.summary(),
          tickMs: Number(world.tickMs.toFixed(2)),
          tickMaxMs: Number(world.tickMaxMs.toFixed(2)),
        })),
        sessions: gateway.connections().map((connection) => ({
          id: connection.id,
          name: connection.characterName,
          world: connection.worldId,
          zone:
            gateway.worlds.find((world) => world.id === connection.worldId)?.sim.get(connection.id)
              ?.zone ?? '',
          since: new Date(connection.connectedAt).toISOString(),
          voice: connection.voice,
        })),
        traffic: {
          sentPerSecond: gateway.traffic.sentPerSecond,
          receivedPerSecond: gateway.traffic.receivedPerSecond,
          rejected: gateway.traffic.rejected,
        },
        errors: errors.recent(),
      };
    });
    scope.get('/api/admin/users', async (request) =>
      moderation.users(String((request.query as { q?: string }).q ?? '').slice(0, 80)),
    );
    scope.post('/api/admin/users/:id/restrict', async (request) => {
      await moderation.restrict(
        account(request),
        uuidParam(request),
        parse(restrictSchema, request),
      );
      return ok;
    });
    scope.post('/api/admin/users/:id/kick', async (request) => {
      await moderation.kick(account(request), uuidParam(request));
      return ok;
    });
    scope.post('/api/admin/users/:id/role', { preHandler: staff('admin') }, async (request) => {
      await moderation.setRole(
        account(request),
        uuidParam(request),
        parse(roleSchema, request).role,
      );
      return ok;
    });
    scope.get('/api/admin/reports', async (request) => {
      const { status } = request.query as { status?: string };
      return moderation.reports(status === 'actioned' || status === 'dismissed' ? status : 'open');
    });
    scope.post('/api/admin/reports/:id', async (request) => {
      const { status, note } = parse(resolveSchema, request);
      await moderation.resolve(account(request), uuidParam(request), status, note);
      return ok;
    });
    scope.get('/api/admin/feedback', async (request) => {
      const { status } = request.query as { status?: string };
      return feedback.list(status === 'closed' ? 'closed' : 'open');
    });
    scope.post('/api/admin/feedback/:id', async (request) => {
      await feedback.setStatus(uuidParam(request), parse(feedbackStatusSchema, request).status);
      return ok;
    });
    scope.get('/api/admin/invites', { preHandler: staff('admin') }, () => invites.list());
    scope.post('/api/admin/invites', { preHandler: staff('admin') }, async (request, reply) =>
      reply.status(201).send(await invites.create(account(request), parse(inviteSchema, request))),
    );
    scope.delete('/api/admin/invites/:id', { preHandler: staff('admin') }, async (request) => {
      await invites.revoke(account(request), uuidParam(request));
      return ok;
    });
    scope.get('/api/admin/audit', async () => moderation.auditTrail());
  });

  // Web client

  const { staticDir } = config;
  if (staticDir) {
    const root = path.resolve(staticDir);
    await http.register(fastifyStatic, {
      root,
      preCompressed: fs.existsSync(path.join(root, 'index.html.br')),
      setHeaders: (reply, file) => {
        // Hashed bundles never change; everything else is revalidated.
        void reply.header(
          'Cache-Control',
          file.includes(`${path.sep}assets${path.sep}`)
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        );
      },
    });
  }
  http.setNotFoundHandler((request, reply) => {
    const page =
      request.method === 'GET' &&
      !request.url.startsWith('/api/') &&
      !/\.\w+$/.test(request.url.split('?')[0]);
    if (staticDir && page) return reply.sendFile('index.html');
    // `npm run dev:server` has no page of its own; say where the game is.
    const message =
      page && config.env === 'development' ? `The game is at ${config.publicUrl}.` : 'Not found.';
    return reply.status(404).send({ error: 'not-found', message });
  });

  http.server.on('upgrade', (request, socket, head) => {
    // Compared as text: a request line such as `GET //` is legal HTTP but makes `new URL` throw.
    if (request.url?.split('?')[0] !== '/ws') {
      socket.destroy();
      return;
    }
    void gateway.handleUpgrade(request, socket, head);
  });

  gateway.start();
  const cleanup = setInterval(
    () =>
      void auth
        .cleanup()
        .catch((error: unknown) => http.log.error({ err: error }, 'cleanup failed')),
    CLEANUP_MS,
  );
  let closing: Promise<void> | null = null;
  return {
    http,
    gateway,
    auth,
    invites,
    moderation,
    close: () => {
      closing ??= (async () => {
        clearInterval(cleanup);
        await gateway.stop();
        await http.close();
        await database.close();
      })();
      return closing;
    },
  };
}

/** Short-lived TURN credentials in the format coturn's `use-auth-secret` expects. */
export function iceServers(config: Config, userId: string, now = Date.now()) {
  const servers: { urls: string[]; username?: string; credential?: string }[] = [];
  if (config.stunUrls.length > 0) servers.push({ urls: config.stunUrls });
  if (config.turnUrls.length > 0 && config.turnSecret) {
    const username = `${Math.floor(now / 1000) + 3600}:${userId}`;
    const credential = createHmac('sha1', config.turnSecret).update(username).digest('base64');
    servers.push({ urls: config.turnUrls, username, credential });
  }
  return { iceServers: servers, relayOnly: config.voiceRelayOnly };
}
