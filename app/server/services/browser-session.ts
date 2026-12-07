/**
 * The owner's signed-in browsers and the unlock bundle each may hold (web
 * library design §1). A session outlives refresh-token rotation, so the
 * bundle stays with the browser across reloads. The bundle is the Library Key
 * sealed under a device key only that browser holds; the vault stores it and
 * hands it back, but can never open it.
 *
 * The idle lock is the vault's half of the 1 hour limit: `lastActiveAt` moves
 * only on sign-in, on storing a bundle and on the browser's activity report
 * (owner input), never on a token refresh, and a bundle older than that by an
 * hour is deleted rather than released.
 *
 * Nothing here logs: a session id beside anything else is a correlation the
 * logs do not need.
 */
import * as crypto from 'crypto';

import type { PrismaClient } from '@prisma/client';

import { REFRESH_TOKEN_TTL_MS } from './token';

/** How long a browser stays unlocked with no input from the owner. */
export const IDLE_LOCK_MS = 60 * 60 * 1000;

/** Starts a session at sign-in; the owner just typed, so it starts active. */
export async function createBrowserSession(prisma: PrismaClient, now: number): Promise<string> {
  const id = crypto.randomUUID();
  await prisma.browserSession.create({
    data: { id, createdAt: now, lastActiveAt: now, expiresAt: now + REFRESH_TOKEN_TTL_MS },
  });
  return id;
}

/**
 * The session a refreshed token continues: the old token's, pushed out to the
 * new token's expiry, or a fresh one when the token predates sessions or its
 * session is gone (ended, or swept). A fresh one starts idle (`lastActiveAt`
 * 0), so it unlocks nothing until the owner acts.
 */
export async function continueBrowserSession(
  prisma: PrismaClient,
  sessionId: string | null,
  now: number
): Promise<string> {
  const expiresAt = now + REFRESH_TOKEN_TTL_MS;
  if (sessionId !== null) {
    const { count } = await prisma.browserSession.updateMany({
      where: { id: sessionId },
      data: { expiresAt },
    });
    if (count === 1) return sessionId;
  }
  const id = crypto.randomUUID();
  await prisma.browserSession.create({ data: { id, createdAt: now, lastActiveAt: 0, expiresAt } });
  return id;
}

/** The owner acted in this browser; false when the session no longer exists. */
export async function touchBrowserSession(
  prisma: PrismaClient,
  sessionId: string,
  now: number
): Promise<boolean> {
  const { count } = await prisma.browserSession.updateMany({
    where: { id: sessionId, expiresAt: { gt: now } },
    data: { lastActiveAt: now },
  });
  return count === 1;
}

/** Stores (or replaces) this session's bundle; storing it is activity. False without a live session. */
export async function putUnlockBundle(
  prisma: PrismaClient,
  sessionId: string,
  bundle: Uint8Array,
  now: number
): Promise<boolean> {
  if (!(await touchBrowserSession(prisma, sessionId, now))) return false;
  const data = Uint8Array.from(bundle);
  await prisma.unlockBundle.upsert({
    where: { sessionId },
    create: { sessionId, bundle: data, createdAt: now },
    update: { bundle: data, createdAt: now },
  });
  return true;
}

/**
 * This session's bundle while the owner has acted within the hour, else
 * `null`, deleting a stale one so it can never be released later.
 */
export async function takeUnlockBundle(
  prisma: PrismaClient,
  sessionId: string,
  now: number
): Promise<Uint8Array | null> {
  const row = await prisma.unlockBundle.findUnique({
    where: { sessionId },
    include: { session: { select: { lastActiveAt: true, expiresAt: true } } },
  });
  if (row === null) return null;
  const { lastActiveAt, expiresAt } = row.session;
  if (now - lastActiveAt >= IDLE_LOCK_MS || expiresAt <= now) {
    await prisma.unlockBundle.deleteMany({ where: { sessionId } });
    return null;
  }
  return new Uint8Array(row.bundle);
}

/** Locks this browser: its bundle goes, the session stays signed in. */
export async function deleteUnlockBundle(prisma: PrismaClient, sessionId: string): Promise<void> {
  await prisma.unlockBundle.deleteMany({ where: { sessionId } });
}

/** Signs this browser out: the session, its refresh tokens and its bundle go together. */
export async function endBrowserSession(prisma: PrismaClient, sessionId: string): Promise<void> {
  await prisma.browserSession.deleteMany({ where: { id: sessionId } });
}

/**
 * Drops expired sessions (and, by cascade, their tokens and bundles) and every
 * bundle whose session has been idle past the lock. Run with the refresh-token
 * sweep, so a stale bundle does not wait for its browser to ask for it.
 */
export async function sweepBrowserSessions(prisma: PrismaClient, now: number): Promise<void> {
  await prisma.browserSession.deleteMany({ where: { expiresAt: { lte: now } } });
  await prisma.unlockBundle.deleteMany({
    where: { session: { lastActiveAt: { lte: now - IDLE_LOCK_MS } } },
  });
}
