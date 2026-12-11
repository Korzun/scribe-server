import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STARTER_TAG_LIST } from './artifacts';
import { toBase64 } from './bytes';
import {
  loadMeeting,
  loadMeetingDetails,
  loadMeetingManifests,
  loadMeetingTitles,
  loadTagList,
} from './library';
import { blobAad, seal } from './seal';

const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(3) };
const enc = new TextEncoder();
const sealFor = (scope: string, kind: string, revision: number, value: unknown) =>
  seal(
    library.libraryKey,
    enc.encode(JSON.stringify(value)),
    blobAad('lib', scope, kind, revision)
  );

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const raw = (bytes: Uint8Array, revision: number) =>
  new Response(Uint8Array.from(bytes), { status: 200, headers: { ETag: `"${revision}"` } });

let routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>;
beforeEach(() => {
  routes = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => (routes[path] ?? (() => json(404, {})))(init))
  );
});
afterEach(() => vi.unstubAllGlobals());

const manifest = (id: string, title: string) => ({
  meetingID: id,
  title,
  startedAt: '2026-09-01T09:00:00Z',
  duration: 600,
});

describe('loadMeetingManifests', () => {
  it('opens every page of manifests, asking for manifests only', async () => {
    const pages = [
      {
        meetings: [
          {
            id: 'm1',
            blobs: [
              {
                kind: 'manifest',
                revision: 2,
                data: toBase64(await sealFor('m1', 'manifest', 2, manifest('m1', 'One'))),
              },
              {
                kind: 'summary',
                revision: 1,
                data: toBase64(await sealFor('m1', 'summary', 1, { text: 'Hi' })),
              },
            ],
          },
        ],
        nextAfter: 'm1',
      },
      {
        meetings: [
          {
            id: 'm2',
            blobs: [
              {
                kind: 'manifest',
                revision: 1,
                data: toBase64(await sealFor('m2', 'manifest', 1, manifest('m2', 'Two'))),
              },
            ],
          },
        ],
        nextAfter: null,
      },
    ];
    const bodies: unknown[] = [];
    routes['/api/v1/meetings/blobs'] = (init) => {
      bodies.push(JSON.parse(init!.body as string));
      return json(200, pages[bodies.length - 1]);
    };
    const list = await loadMeetingManifests(library);
    expect(list?.map((m) => m.manifest.title)).toEqual(['One', 'Two']);
    expect(bodies).toEqual([{ kinds: ['manifest'] }, { kinds: ['manifest'], after: 'm1' }]);
  });

  it('a meeting without a readable manifest is left out', async () => {
    const wrongRevision = await sealFor('m1', 'summary', 1, { text: 'x' });
    routes['/api/v1/meetings/blobs'] = async () =>
      json(200, {
        meetings: [
          {
            id: 'm1',
            blobs: [
              {
                kind: 'manifest',
                revision: 1,
                data: toBase64(await sealFor('m1', 'manifest', 1, manifest('m1', 'One'))),
              },
              { kind: 'summary', revision: 2, data: toBase64(wrongRevision) },
            ],
          },
          // Sealed for another meeting: the AAD does not match here.
          {
            id: 'm2',
            blobs: [
              {
                kind: 'manifest',
                revision: 1,
                data: toBase64(await sealFor('m9', 'manifest', 1, manifest('m9', 'Moved'))),
              },
            ],
          },
        ],
        nextAfter: null,
      });
    const list = await loadMeetingManifests(library);
    expect(list?.map((m) => m.id)).toEqual(['m1']);
  });

  it('is null when the vault cannot be read', async () => {
    routes['/api/v1/meetings/blobs'] = () => json(500, { error: 'x' });
    expect(await loadMeetingManifests(library)).toBeNull();
  });
});

describe('loadMeetingDetails', () => {
  it("reads the named meetings' summaries and tags, one entry for each asked", async () => {
    const bodies: unknown[] = [];
    const wrongRevision = await sealFor('m2', 'summary', 1, { text: 'x' });
    routes['/api/v1/meetings/blobs'] = async (init) => {
      bodies.push(JSON.parse(init!.body as string));
      return json(200, {
        meetings: [
          {
            id: 'm1',
            blobs: [
              {
                kind: 'summary',
                revision: 1,
                data: toBase64(await sealFor('m1', 'summary', 1, { text: 'Hi' })),
              },
              {
                kind: 'tags',
                revision: 1,
                data: toBase64(await sealFor('m1', 'tags', 1, { taggerVersion: 1, applied: [] })),
              },
            ],
          },
          { id: 'm2', blobs: [{ kind: 'summary', revision: 2, data: toBase64(wrongRevision) }] },
        ],
        nextAfter: null,
      });
    };
    const details = await loadMeetingDetails(library, ['m1', 'm2', 'gone']);
    expect(bodies).toEqual([{ kinds: ['summary', 'tags'], ids: ['m1', 'm2', 'gone'] }]);
    expect(details?.get('m1')).toEqual({
      summary: { text: 'Hi' },
      tags: { taggerVersion: 1, applied: [] },
    });
    expect(details?.get('m2')).toEqual({ summary: null, tags: null });
    expect(details?.get('gone')).toEqual({ summary: null, tags: null });
  });

  it('is null when the vault cannot be read', async () => {
    routes['/api/v1/meetings/blobs'] = () => json(500, { error: 'x' });
    expect(await loadMeetingDetails(library, ['m1'])).toBeNull();
  });
});

describe('loadTagList', () => {
  it('opens the stored list under its ETag revision', async () => {
    const list = { tags: [{ id: 't', name: 'Mine', tier: 'context', description: '' }] };
    routes['/api/v1/library/blobs/tag-list'] = async () =>
      raw(await sealFor('library', 'tag-list', 4, list), 4);
    expect(await loadTagList(library)).toEqual(list);
  });

  it('falls back to the starter list when there is none', async () => {
    expect(await loadTagList(library)).toEqual(STARTER_TAG_LIST);
  });
});

describe('loadMeeting', () => {
  it('reads each artifact on its own; a missing one is null', async () => {
    routes['/api/v1/meetings/m1/blobs/manifest'] = async () =>
      raw(await sealFor('m1', 'manifest', 1, manifest('m1', 'One')), 1);
    routes['/api/v1/meetings/m1/blobs/transcript'] = async () =>
      raw(
        await sealFor('m1', 'transcript', 3, { meetingID: 'm1', speakers: [], utterances: [] }),
        3
      );
    const detail = await loadMeeting(library, 'm1');
    expect(detail.manifest?.title).toBe('One');
    expect(detail.transcript?.utterances).toEqual([]);
    expect(detail.labels).toBeNull();
  });
});

describe('a malformed manifest', () => {
  it('leaves the meeting out of the list', async () => {
    routes['/api/v1/meetings/blobs'] = async () =>
      json(200, {
        meetings: [
          {
            id: 'm1',
            blobs: [
              {
                kind: 'manifest',
                revision: 1,
                data: toBase64(await sealFor('m1', 'manifest', 1, { title: 'No date' })),
              },
            ],
          },
        ],
        nextAfter: null,
      });
    expect(await loadMeetingManifests(library)).toEqual([]);
  });
});

describe('loadMeetingTitles', () => {
  it('maps every page of manifests to titles, asking for manifests only', async () => {
    const bodies: unknown[] = [];
    const page = async (id: string, title: string, nextAfter: string | null) => ({
      meetings: [
        {
          id,
          blobs: [
            {
              kind: 'manifest',
              revision: 1,
              data: toBase64(await sealFor(id, 'manifest', 1, manifest(id, title))),
            },
          ],
        },
      ],
      nextAfter,
    });
    const pages = [await page('m1', 'One', 'm1'), await page('m2', 'Two', null)];
    routes['/api/v1/meetings/blobs'] = (init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return json(200, pages.shift());
    };

    const titles = await loadMeetingTitles(library);
    expect(titles).toEqual(
      new Map([
        ['m1', 'One'],
        ['m2', 'Two'],
      ])
    );
    expect(bodies).toEqual([{ kinds: ['manifest'] }, { kinds: ['manifest'], after: 'm1' }]);
  });

  it('is null when the vault cannot be read', async () => {
    routes['/api/v1/meetings/blobs'] = () => json(500, {});
    expect(await loadMeetingTitles(library)).toBeNull();
  });
});
