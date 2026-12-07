import type { PrismaClient } from '@prisma/client';

/** How far back a Mac's activity reaches, and how long a revoked Mac stays listed. */
export const DEVICE_ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const DEFAULT_ACTIVITY_LIMIT = 200;
export const MAX_ACTIVITY_LIMIT = 500;

/** One write by a Mac, as the change log has it: the browser names the meeting. */
export type DeviceChange = {
  seq: number;
  meetingId: string | null;
  kind: string;
  revision: number;
  size: number | null;
  deleted: boolean;
  at: number;
};

/** A reprocessing job the Mac held when it finished or lapsed. */
export type DeviceJob = {
  id: string;
  meetingId: string;
  outcome: string | null;
  finishedAt: number;
};

export type DeviceActivityPage = {
  changes: DeviceChange[];
  /** On the first page only: the jobs it finished in the window. */
  jobs: DeviceJob[];
  /** The `seq` to pass as `before` for the next, older page; null at the end. */
  nextCursor: number | null;
};

/**
 * Forgets Macs revoked more than 90 days ago. Their change rows stay: the
 * change log belongs to sync, and its `deviceId` has no foreign key.
 */
export async function pruneRevokedDevices(prisma: PrismaClient, now: number): Promise<void> {
  await prisma.device.deleteMany({
    where: { revokedAt: { lt: now - DEVICE_ACTIVITY_RETENTION_MS } },
  });
}

/** Each Mac's change count this week and over the last 90 days, by device id. */
export async function countDeviceChanges(
  prisma: PrismaClient,
  now: number
): Promise<Map<string, { week: number; ninety: number }>> {
  const count = (since: number) =>
    prisma.change.groupBy({
      by: ['deviceId'],
      where: { deviceId: { not: null }, at: { gte: since } },
      _count: { _all: true },
    });
  const [week, ninety] = await Promise.all([
    count(now - WEEK_MS),
    count(now - DEVICE_ACTIVITY_RETENTION_MS),
  ]);
  const counts = new Map<string, { week: number; ninety: number }>();
  for (const row of ninety) {
    if (row.deviceId !== null) counts.set(row.deviceId, { week: 0, ninety: row._count._all });
  }
  for (const row of week) {
    const entry = row.deviceId === null ? undefined : counts.get(row.deviceId);
    if (entry !== undefined) entry.week = row._count._all;
  }
  return counts;
}

/**
 * One page of a Mac's activity over the last 90 days, newest first: its rows
 * in the change log, paged by `seq`, and on the first page the jobs it ran.
 */
export async function listDeviceActivity(
  prisma: PrismaClient,
  input: { deviceId: string; before: number | null; limit: number; now: number }
): Promise<DeviceActivityPage> {
  const since = input.now - DEVICE_ACTIVITY_RETENTION_MS;
  const rows = await prisma.change.findMany({
    where: {
      deviceId: input.deviceId,
      at: { gte: since },
      ...(input.before === null ? {} : { seq: { lt: input.before } }),
    },
    orderBy: { seq: 'desc' },
    take: input.limit + 1,
    select: {
      seq: true,
      meetingId: true,
      kind: true,
      revision: true,
      size: true,
      deleted: true,
      at: true,
    },
  });
  const more = rows.length > input.limit;
  const changes = more ? rows.slice(0, input.limit) : rows;
  const jobs =
    input.before !== null
      ? []
      : (
          await prisma.job.findMany({
            where: { finishedByDeviceId: input.deviceId, finishedAt: { gte: since } },
            orderBy: { finishedAt: 'desc' },
            select: { id: true, meetingId: true, outcome: true, finishedAt: true },
          })
        ).map((j) => ({ ...j, finishedAt: j.finishedAt ?? 0 }));
  return {
    changes,
    jobs,
    nextCursor: more ? (changes[changes.length - 1]?.seq ?? null) : null,
  };
}
