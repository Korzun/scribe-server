import type { PrismaClient } from '@prisma/client';
import { Router, type Response } from 'express';
import { z } from 'zod';

import { logger } from '../logger';
import { beginAttempt, type LoginGuard } from '../middleware/login-guard';
import { ownerAuth } from '../middleware/owner-auth';
import { createIpRateLimit } from '../middleware/rate-limit';
import {
  continueBrowserSession,
  createBrowserSession,
  endBrowserSession,
  putUnlockBundle,
  sweepBrowserSessions,
  takeUnlockBundle,
  touchBrowserSession,
} from '../services/browser-session';
import { signAccessToken } from '../services/jwt';
import { getLibrary, verifyOwner } from '../services/library';
import {
  consumeRefreshTokenSession,
  createRefreshToken,
  deleteExpired,
  hashToken,
  REFRESH_TOKEN_TTL_MS,
  revokeRefreshToken,
  type JwtSecret,
} from '../services/token';
import { currentEpoch, withVaultWriter } from '../services/vault-gate';
import type { AppConfig } from '../types';
import { base64Bytes } from '../utils/base64-schema';

const log = logger('SessionRoute');

export type SessionRouterDeps = {
  prisma: PrismaClient;
  jwtSecret: JwtSecret;
  config: AppConfig;
  loginGuard: LoginGuard;
  now: () => number;
};

const loginBody = z.object({ authKey: base64Bytes(32, 32) });

// A sealed Library Key: header (17) + 32 key bytes + tag (16) = 65. Room for a
// later container version, nothing like room for a payload.
const unlockBody = z.object({ bundle: base64Bytes(65, 256) });

const REFRESH_COOKIE = 'refresh_token';
// The cookie is only ever sent to the three session routes, never to the
// library or device routes, which authenticate with a bearer instead.
const REFRESH_COOKIE_PATH = '/api/v1/session';

/**
 * The owner's browser session (spec §5): a short-lived JWT access token the
 * admin page keeps in memory, plus a rotating refresh token in a cookie.
 *
 * The refresh token is httpOnly so a script on the page can never read it
 * (an XSS can still make requests, but cannot steal the long-lived credential),
 * SameSite=strict so another site cannot make the browser send it, and scoped
 * to this router's path so it travels nowhere else. It is single-use: every
 * refresh consumes it and issues a new one, so a copy stolen and replayed
 * later finds it already spent.
 *
 * Sign-in is the same proof the Macs give when enrolling: the auth key derived
 * from password + Secret Key. It is unauthenticated by nature and every
 * attempt costs an argon2 verify, so it is rate limited per IP, and a client
 * that fails five times in 15 minutes is locked out for 15 minutes (the login
 * guard also caps checks in flight). A lock refuses only this route: tokens
 * already issued keep working.
 *
 * Nothing here logs a request body, token, key or cookie: outcomes only.
 */
export function createSessionRouter({
  prisma,
  jwtSecret,
  config,
  loginGuard,
  now,
}: SessionRouterDeps): Router {
  const router = Router();
  const loginLimit = createIpRateLimit({
    max: 10,
    windowMs: 60_000,
    trustProxyHops: config.trustProxyHops,
    now,
  });
  // Only mark the cookie Secure when the vault is actually served over https;
  // a Secure cookie is never sent back over plain http, which would break a
  // LAN-only install.
  const secure = config.publicUrl?.startsWith('https') === true;

  /**
   * Starts or continues the browser session, signs the access token and
   * stores the refresh token under the vault gate, for the `epoch` the request
   * started in: a keys-lost reset that landed while the credential was being
   * checked refuses this (401) rather than minting a session, under the rotated
   * secret, for the library after it. False when the session could not continue.
   */
  async function issueTokens(
    res: Response,
    epoch: number,
    session: () => Promise<string | null>
  ): Promise<boolean> {
    const tokens = await withVaultWriter(epoch, async () => {
      const sid = await session();
      if (sid === null) return null;
      return {
        accessToken: signAccessToken(jwtSecret.current(), { owner: true, sid }, now() / 1000),
        refreshToken: await createRefreshToken(prisma, now(), sid),
      };
    });
    if (tokens === null) return false;
    const { accessToken, refreshToken } = tokens;
    res.cookie(REFRESH_COOKIE, refreshToken, {
      httpOnly: true,
      sameSite: 'strict',
      secure,
      path: REFRESH_COOKIE_PATH,
      maxAge: REFRESH_TOKEN_TTL_MS,
    });
    res.json({ accessToken });
    return true;
  }

  function clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
  }

  router.post('/session', loginLimit, async (req, res, next) => {
    try {
      const epoch = currentEpoch();
      const parsed = loginBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      if ((await getLibrary(prisma)) === null) {
        res.status(404).json({ error: 'No library' });
        return;
      }
      const attempt = beginAttempt(loginGuard, req, res, 'secret', config.trustProxyHops, now());
      if (attempt === null) return;
      let ok = false;
      try {
        if (!(await verifyOwner(prisma, parsed.data.authKey))) {
          log.warn('Sign-in refused: invalid credentials');
          res.status(401).json({ error: 'Invalid credentials' });
          return;
        }
        ok = true;
        log.info('Owner signed in');
        await deleteExpired(prisma, now());
        await sweepBrowserSessions(prisma, now());
        await issueTokens(res, epoch, () => createBrowserSession(prisma, now()));
      } finally {
        loginGuard.finish(attempt, ok, now());
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/session/refresh', async (req, res, next) => {
    try {
      const epoch = currentEpoch();
      const raw = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
      const reject = (): void => {
        clearRefreshCookie(res);
        res.status(401).json({ error: 'Unauthorized' });
      };
      if (typeof raw !== 'string' || raw === '') {
        reject();
        return;
      }
      const consumed = await consumeRefreshTokenSession(prisma, raw, now());
      if (consumed === null) {
        log.warn('Refresh rejected: unknown, reused or expired refresh token');
        reject();
        return;
      }
      // A refresh never starts a session: one that went idle (or never was)
      // ends here, signed out and locked together.
      const continued = await issueTokens(res, epoch, () =>
        continueBrowserSession(prisma, consumed.sessionId, now())
      );
      if (!continued) {
        log.info('Refresh refused: the browser session ended');
        reject();
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/session/logout', async (req, res, next) => {
    try {
      const raw = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
      if (typeof raw === 'string' && raw !== '') {
        // Signing out ends the whole browser session: its other tokens and its
        // unlock bundle go with it, so the next visit needs the password.
        const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
        if (row?.sessionId) await endBrowserSession(prisma, row.sessionId);
        else await revokeRefreshToken(prisma, raw);
      }
      log.info('Owner signed out');
      clearRefreshCookie(res);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // The unlock bundle (web library design §1). A browser session's own access
  // token only: a device token has no browser to unlock. Locking is signing
  // out (POST /session/logout); there is no lock of its own.
  const auth = ownerAuth({ prisma, jwtSecret, now });
  const sessionOf = (owner: Express.Request['owner']): string | null =>
    owner?.via === 'session' ? owner.sessionId : null;

  router.put('/session/unlock', auth, async (req, res, next) => {
    try {
      const sessionId = sessionOf(req.owner);
      if (sessionId === null) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const parsed = unlockBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      if (!(await putUnlockBundle(prisma, sessionId, parsed.data.bundle, now()))) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.get('/session/unlock', auth, async (req, res, next) => {
    try {
      const sessionId = sessionOf(req.owner);
      if (sessionId === null) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const bundle = await takeUnlockBundle(prisma, sessionId, now());
      if (bundle === null) {
        res.status(404).json({ error: 'Locked' });
        return;
      }
      res.set('Cache-Control', 'no-store');
      res.json({ bundle: Buffer.from(bundle).toString('base64') });
    } catch (err) {
      next(err);
    }
  });

  router.post('/session/activity', auth, async (req, res, next) => {
    try {
      const sessionId = sessionOf(req.owner);
      if (sessionId === null) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!(await touchBrowserSession(prisma, sessionId, now()))) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
