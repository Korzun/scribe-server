/**
 * The owner's signed-in browsers and the unlock bundle each holds (web
 * library design §1). A session outlives refresh-token rotation, so the
 * bundle stays with the browser across reloads. The bundle is the Library Key
 * sealed under a device key only that browser holds; the vault stores it and
 * hands it back, but can never open it.
 *
 * Being signed in and having the library unlocked are one state: a session
 * lives only while the owner has acted within the hour. `lastActiveAt` moves
 * only on sign-in, on storing the bundle and on the browser's activity report
 * (owner input), never on a token refresh; once it is an hour old the session
 * ends, and its refresh tokens and bundle go with it, so the browser is signed
 * out and locked by the same timeout. A session that never stored a bundle
 * holds nothing to unlock with and is ended as soon as a browser finds that.
 *
 * Nothing here logs: a session id beside anything else is a correlation the
 * logs do not need.
 */
import * as crypto from 'crypto';

import type { PrismaClient } from '@prisma/client';

import { REFRESH_TOKEN_TTL_MS } from './token';

/** How long a browser stays signed in, and so unlocked, with no input from the owner. */
export const SESSION_IDLE_MS = 60 * 60 * 1000;

/** Starts a session at sign-in; the owner just typed, so it starts active. */
export async function createBrowserSession(prisma: PrismaClient, now: number): Promise<string> {
  const id = crypto.randomUUID();
  await prisma.browserSession.create({
    data: { id, createdAt: now, lastActiveAt: now, expiresAt: now + REFRESH_TOKEN_TTL_MS },
  });
  return id;
}

/** The live-session condition: not past its expiry, and the owner acted within the hour. */
const live = (now: number) => ({
  expiresAt: { gt: now },
  lastActiveAt: { gt: now - SESSION_IDLE_MS },
});

/** Ends the session when it has gone idle or expired, so nothing of it can be used later. */
async function endIfStale(prisma: PrismaClient, sessionId: string, now: number): Promise<void> {
  await prisma.browserSession.deleteMany({
    where: {
      id: sessionId,
      OR: [{ expiresAt: { lte: now } }, { lastActiveAt: { lte: now - SESSION_IDLE_MS } }],
    },
  });
}

/** Whether this session is live; a stale one is ended on the spot. */
export async function isLiveBrowserSession(
  prisma: PrismaClient,
  sessionId: string,
  now: number
): Promise<boolean> {
  const row = await prisma.browserSession.findFirst({
    where: { id: sessionId, ...live(now) },
    select: { id: true },
  });
  if (row !== null) return true;
  await endIfStale(prisma, sessionId, now);
  return false;
}

/**
 * The session a refreshed token continues, pushed out to the new token's
 * expiry, or `null` when there is none to continue: the token predates
 * sessions, or its session ended or went idle. A refresh never starts one;
 * only a sign-in does.
 */
export async function continueBrowserSession(
  prisma: PrismaClient,
  sessionId: string | null,
  now: number
): Promise<string | null> {
  if (sessionId === null) return null;
  const { count } = await prisma.browserSession.updateMany({
    where: { id: sessionId, ...live(now) },
    data: { expiresAt: now + REFRESH_TOKEN_TTL_MS },
  });
  if (count === 1) return sessionId;
  await endIfStale(prisma, sessionId, now);
  return null;
}

/** The owner acted in this browser; false when the session is no longer live. */
export async function touchBrowserSession(
  prisma: PrismaClient,
  sessionId: string,
  now: number
): Promise<boolean> {
  const { count } = await prisma.browserSession.updateMany({
    where: { id: sessionId, ...live(now) },
    data: { lastActiveAt: now },
  });
  if (count === 1) return true;
  await endIfStale(prisma, sessionId, now);
  return false;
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
 * This live session's bundle, or `null` when the session is not live or holds
 * none. Either way, `null` means this browser cannot read the library, so the
 * session ends: being signed in without the library is not a state.
 */
export async function takeUnlockBundle(
  prisma: PrismaClient,
  sessionId: string,
  now: number
): Promise<Uint8Array | null> {
  const row = await prisma.unlockBundle.findFirst({
    where: { sessionId, session: live(now) },
  });
  if (row !== null) return new Uint8Array(row.bundle);
  await endBrowserSession(prisma, sessionId);
  return null;
}

/** Signs this browser out: the session, its refresh tokens and its bundle go together. */
export async function endBrowserSession(prisma: PrismaClient, sessionId: string): Promise<void> {
  await prisma.browserSession.deleteMany({ where: { id: sessionId } });
}

/**
 * Ends every session that expired or went idle (and, by cascade, its tokens
 * and bundle). Run with the refresh-token sweep, so a stale session does not
 * wait for its browser to come back.
 */
export async function sweepBrowserSessions(prisma: PrismaClient, now: number): Promise<void> {
  await prisma.browserSession.deleteMany({
    where: { OR: [{ expiresAt: { lte: now } }, { lastActiveAt: { lte: now - SESSION_IDLE_MS } }] },
  });
}
