import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';

import { logger } from '../logger';
import { beginAttempt, type LoginGuard } from '../middleware/login-guard';
import { ownerAuth } from '../middleware/owner-auth';
import { createIpRateLimit } from '../middleware/rate-limit';
import { issueDeviceToken } from '../services/device';
import {
  countDeviceChanges,
  DEFAULT_ACTIVITY_LIMIT,
  listDeviceActivity,
  MAX_ACTIVITY_LIMIT,
  pruneRevokedDevices,
} from '../services/device-activity';
import { getLibrary, verifyOwner } from '../services/library';
import type { JwtSecret } from '../services/token';
import type { AppConfig } from '../types';
import { base64Bytes } from '../utils/base64-schema';

const log = logger('DevicesRoute');

export type DevicesRouterDeps = {
  prisma: PrismaClient;
  jwtSecret: JwtSecret;
  config: AppConfig;
  loginGuard: LoginGuard;
  now: () => number;
};

const nameSchema = z.string().trim().min(1).max(64);
const enrolBody = z.object({ authKey: base64Bytes(32, 32), name: nameSchema });
const renameBody = z.object({ name: nameSchema });

/**
 * Enrolling and managing devices (spec §5).
 *
 * Enrolment is the only way a further Mac gets a device token: it proves it
 * knows the owner's password AND Secret Key by presenting the auth key derived
 * from both, and receives the password-wrapped Library Key to unwrap locally.
 * It is unauthenticated by nature (the Mac has no credential yet), so it is
 * rate limited per IP, locks a client out for 15 minutes after five failures
 * in 15 minutes, and every attempt costs an argon2 verify.
 *
 * Revoking a device does NOT rotate the Library Key. A revoked Mac that
 * already held the key keeps what it had; revocation only stops further access
 * to the vault. (Rotating would mean re-encrypting the whole library.)
 *
 * Nothing here logs a request body, token, key, salt or verifier: outcomes
 * are logged with device ids only.
 */
export function createDevicesRouter({
  prisma,
  jwtSecret,
  config,
  loginGuard,
  now,
}: DevicesRouterDeps): Router {
  const router = Router();
  const enrolLimit = createIpRateLimit({
    max: 10,
    windowMs: 60_000,
    trustProxyHops: config.trustProxyHops,
    now,
  });
  const auth = ownerAuth({ prisma, jwtSecret, now });

  router.post('/devices', enrolLimit, async (req, res, next) => {
    try {
      const parsed = enrolBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      const library = await getLibrary(prisma);
      if (library === null) {
        res.status(404).json({ error: 'No library' });
        return;
      }
      const attempt = beginAttempt(loginGuard, req, res, 'secret', config.trustProxyHops, now());
      if (attempt === null) return;
      let ok = false;
      try {
        if (!(await verifyOwner(prisma, parsed.data.authKey))) {
          log.warn('Enrolment refused: invalid credentials');
          res.status(401).json({ error: 'Invalid credentials' });
          return;
        }
        ok = true;
        const issued = await issueDeviceToken(prisma, {
          libraryId: library.id,
          name: parsed.data.name,
          now: now(),
        });
        res.status(201).json({
          deviceId: issued.deviceId,
          deviceToken: issued.token,
          libraryId: library.id,
          passwordSalt: Buffer.from(library.passwordSalt).toString('base64'),
          passwordWrap: Buffer.from(library.passwordWrap).toString('base64'),
        });
      } finally {
        loginGuard.finish(attempt, ok, now());
      }
    } catch (err) {
      next(err);
    }
  });

  router.get('/devices', auth, async (req, res, next) => {
    try {
      const at = now();
      await pruneRevokedDevices(prisma, at);
      const [rows, counts] = await Promise.all([
        prisma.device.findMany({ orderBy: { createdAt: 'asc' } }),
        countDeviceChanges(prisma, at),
      ]);
      // A session caller has no device id, so no row is "current".
      const currentId = req.owner?.via === 'device' ? req.owner.deviceId : null;
      res.json({
        devices: rows.map((d) => ({
          id: d.id,
          name: d.name,
          createdAt: d.createdAt,
          lastSeenAt: d.lastSeenAt,
          revokedAt: d.revokedAt,
          isCurrent: d.id === currentId,
          changesThisWeek: counts.get(d.id)?.week ?? 0,
          changesIn90Days: counts.get(d.id)?.ninety ?? 0,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // A Mac's writes over the last 90 days, newest first, a page at a time
  // (device activity design §2). Ids and sizes only: the browser names them.
  router.get('/devices/:id/activity', auth, async (req, res, next) => {
    try {
      const before = parsePositiveInt(req.query.before);
      const limit =
        req.query.limit === undefined ? DEFAULT_ACTIVITY_LIMIT : parsePositiveInt(req.query.limit);
      if (before === undefined || limit === undefined || limit === null) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      const id = String(req.params.id);
      if ((await prisma.device.findUnique({ where: { id }, select: { id: true } })) === null) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.json(
        await listDeviceActivity(prisma, {
          deviceId: id,
          before,
          limit: Math.min(limit, MAX_ACTIVITY_LIMIT),
          now: now(),
        })
      );
    } catch (err) {
      next(err);
    }
  });

  router.patch('/devices/:id', auth, async (req, res, next) => {
    try {
      const parsed = renameBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      const id = String(req.params.id);
      const device = await prisma.device.findUnique({ where: { id } });
      if (device === null) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      if (device.revokedAt !== null) {
        res.status(409).json({ error: 'Device revoked' });
        return;
      }
      await prisma.device.update({ where: { id }, data: { name: parsed.data.name } });
      res.json({ id, name: parsed.data.name });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/devices/:id', auth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const device = await prisma.device.findUnique({ where: { id } });
      if (device === null) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      // Only the first revocation stamps the time; the guard in the WHERE keeps
      // a repeat (or a concurrent one) from moving it.
      const { count } = await prisma.device.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: now() },
      });
      if (count > 0) log.info(`Device revoked: ${id}`);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}

/** A positive integer query value: null when absent, undefined when malformed. */
function parsePositiveInt(raw: unknown): number | null | undefined {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) return undefined;
  const n = Number(raw);
  return n < 1 ? undefined : n;
}
