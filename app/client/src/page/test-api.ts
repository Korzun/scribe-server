import { afterEach, beforeEach, vi } from 'vitest';

/** Fixtures and a routed `fetch` stub for the signed-in pages' tests. */

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const NOW = Date.now();

export const library = (deletedMeetingCount = 2) => ({
  id: 'lib',
  createdAt: 1,
  recoveryCodesRemaining: 3,
  storage: {
    blobBytes: 12.3 * 1024 * 1024,
    blobCount: 41,
    meetingCount: 7,
    deletedMeetingCount,
  },
});

export const devices = () => [
  {
    id: 'd1',
    name: 'Work Mac',
    createdAt: NOW - 1e9,
    lastSeenAt: NOW - 3 * 3600_000,
    revokedAt: null,
    isCurrent: false,
    changesThisWeek: 14,
    changesIn90Days: 120,
  },
  {
    id: 'd2',
    name: 'Old Mac',
    createdAt: NOW - 2e9,
    lastSeenAt: null,
    revokedAt: NOW - 1e8,
    isCurrent: false,
    changesThisWeek: 0,
    changesIn90Days: 3,
  },
];

export const assistants = () => [
  {
    clientId: 'c1',
    clientName: 'Claude',
    registeredName: 'Claude',
    clientUri: 'https://claude.ai',
    grantId: 'g1',
    connectedAt: NOW - 2e9,
    lastUsedAt: NOW - 3 * 3600_000,
    callCount: 40,
    callsThisWeek: 12,
    lastCallAt: NOW - 3 * 3600_000,
  },
];

export const jobs = (meetings: unknown[] = []) => ({
  depth: 2,
  leased: 1,
  meetings,
  recent: [
    {
      id: 'j1',
      meetingId: '0f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0',
      reason: 'new pipeline',
      requestedBy: 'session',
      status: 'done',
      attempts: 1,
      leaseDeviceId: null,
      leaseExpiresAt: null,
      createdAt: NOW - 7200_000,
      startedAt: NOW - 7000_000,
      finishedAt: NOW - 3600_000,
      outcome: 'ok',
      note: null,
    },
  ],
});

type Route = (init: RequestInit | undefined) => Response | Promise<Response>;

export type FakeApi = {
  /** Answers by path; replace an entry inside a test to change one answer. */
  routes: Record<string, Route>;
  /** The requests made to `url` with `method`. */
  calls: (url: string, method: string) => unknown[][];
};

/** Installs a fresh fake vault API before each test of the calling file. */
export const installFakeApi = (): FakeApi => {
  const api: FakeApi = { routes: {}, calls: () => [] };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    api.routes = {
      '/api/v1/library': () => json(200, library()),
      '/api/v1/devices': () => json(200, { devices: devices() }),
      '/api/v1/mcp/assistants': () => json(200, { assistants: assistants() }),
      '/api/v1/jobs': () => json(200, jobs()),
      '/api/v1/status': () =>
        json(200, {
          libraryExists: true,
          version: '0',
          publicUrl: 'https://vault.example',
          mcp: true,
        }),
    };
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const route = api.routes[url] ?? api.routes[url.split('?')[0]];
      if (!route) throw new Error(`unexpected fetch ${url}`);
      return route(init);
    });
    api.calls = (url, method) =>
      fetchMock.mock.calls.filter(
        ([u, init]) => u === url && ((init as RequestInit | undefined)?.method ?? 'GET') === method
      );
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  return api;
};
