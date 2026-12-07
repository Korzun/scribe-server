import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STARTER_TAG_LIST } from './artifacts';
import { toBase64 } from './bytes';
import { loadMeeting, loadMeetingList, loadMeetingTitles, loadTagList } from './library';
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

describe('loadMeetingList', () => {
  it('opens every page of manifests, summaries and tags', async () => {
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
    const list = await loadMeetingList(library);
    expect(list?.map((m) => m.manifest.title)).toEqual(['One', 'Two']);
    expect(list?.[0]?.summary?.text).toBe('Hi');
    expect(list?.[1]?.summary).toBeNull();
    expect(bodies).toEqual([
      { kinds: ['manifest', 'summary', 'tags'] },
      { kinds: ['manifest', 'summary', 'tags'], after: 'm1' },
    ]);
  });

  it('a blob that does not open reads as absent; a meeting without a readable manifest is left out', async () => {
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
    const list = await loadMeetingList(library);
    expect(list?.map((m) => m.id)).toEqual(['m1']);
    expect(list?.[0]?.summary).toBeNull();
  });

  it('is null when the vault cannot be read', async () => {
    routes['/api/v1/meetings/blobs'] = () => json(500, { error: 'x' });
    expect(await loadMeetingList(library)).toBeNull();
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
    expect(await loadMeetingList(library)).toEqual([]);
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
