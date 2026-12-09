import { api } from './api';

export interface Storage {
  blobBytes: number;
  blobCount: number;
  meetingCount: number;
  deletedMeetingCount: number;
}

export interface Library {
  id: string;
  createdAt: number;
  recoveryCodesRemaining: number;
  storage: Storage;
}

export interface Device {
  id: string;
  name: string;
  createdAt: number;
  lastSeenAt: number | null;
  revokedAt: number | null;
  isCurrent: boolean;
  /** Its writes in the change log this week, and over the last 90 days. */
  changesThisWeek: number;
  changesIn90Days: number;
}

export const loadLibrary = () => api<Library>('/api/v1/library');

export const loadDevices = () => api<{ devices: Device[] }>('/api/v1/devices');

const devicePath = (id: string) => `/api/v1/devices/${encodeURIComponent(id)}`;

export const renameDevice = (id: string, name: string) =>
  api<{ id: string; name: string }>(devicePath(id), {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });

export const revokeDevice = (id: string) => api<undefined>(devicePath(id), { method: 'DELETE' });

export const purgeDeleted = () =>
  api<{ purgedMeetings: number; removedFiles: number }>('/api/v1/library/purge', {
    method: 'POST',
  });

/** One reprocessing job (spec §8). */
export interface Job {
  id: string;
  meetingId: string;
  reason: string;
  requestedBy: string;
  status: 'queued' | 'leased' | 'done' | 'failed';
  attempts: number;
  leaseDeviceId: string | null;
  leaseExpiresAt: number | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  outcome: string | null;
  note: string | null;
}

/** What the admin page shows of the queue: depth and the last few outcomes, nothing more. */
export interface JobsSummary {
  depth: number;
  leased: number;
  recent: Job[];
  /** Each meeting whose latest job is open, or failed in the last 90 days. */
  meetings: Job[];
}

export interface Status {
  libraryExists: boolean;
  version: string;
  publicUrl: string | null;
  /** Whether the remote MCP endpoint is served (PUBLIC_URL is an https origin). */
  mcp: boolean;
}

export const revokeGrant = (id: string) =>
  api<undefined>(`/api/v1/mcp/grants/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const loadJobs = () => api<JobsSummary>('/api/v1/jobs');

export const loadStatus = () => api<Status>('/api/v1/status');

/** What a meeting shows about its latest reprocessing job. */
export type ReprocessState = 'waiting' | 'running' | 'failed';

/**
 * A job's state as a meeting shows it: a live lease is running; a queued job,
 * or a lease that lapsed and goes back to the queue, is waiting; a finished
 * job that didn't succeed failed. A successful one shows nothing.
 */
export const reprocessState = (job: Job, now: number): ReprocessState | null => {
  if (job.status === 'leased' && (job.leaseExpiresAt ?? 0) > now) return 'running';
  if (job.status === 'queued' || job.status === 'leased') return 'waiting';
  if (job.status === 'failed') return 'failed';
  return null;
};

/** Each meeting's job from the summary, by meeting id; empty when the queue couldn't be read. */
export const loadMeetingJobs = async (): Promise<Map<string, Job>> => {
  const result = await loadJobs();
  return new Map(result.ok ? result.body.meetings.map((job) => [job.meetingId, job]) : []);
};
