import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toBase64 } from '~/lib/bytes';
import { blobAad, seal } from '~/lib/seal';
import { renderWithProviders } from '~/test-utils';

import { firstLine, MeetingsPage } from './index';

const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(5) };
const enc = new TextEncoder();
const sealed = async (scope: string, kind: string, value: unknown) =>
  toBase64(
    await seal(
      library.libraryKey,
      enc.encode(JSON.stringify(value)),
      blobAad('lib', scope, kind, 1)
    )
  );

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const daysAgo = (d: number) => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(12, 0, 0, 0);
  return t.toISOString();
};

let batch: () => Promise<Response>;
beforeEach(() => {
  batch = async () =>
    json(200, {
      meetings: [
        {
          id: 'old',
          blobs: [
            {
              kind: 'manifest',
              revision: 1,
              data: await sealed('old', 'manifest', {
                meetingID: 'old',
                title: 'Planning',
                startedAt: daysAgo(40),
                duration: 3000,
              }),
            },
          ],
        },
        {
          id: 'new',
          blobs: [
            {
              kind: 'manifest',
              revision: 1,
              data: await sealed('new', 'manifest', {
                meetingID: 'new',
                title: 'Standup',
                startedAt: hoursAgo(0),
                duration: 900,
              }),
            },
            {
              kind: 'summary',
              revision: 1,
              data: await sealed('new', 'summary', { text: '## Recap\nShipped the timeline.' }),
            },
            {
              kind: 'tags',
              revision: 1,
              data: await sealed('new', 'tags', {
                taggerVersion: 1,
                applied: [
                  { tagID: 'starter-work', origin: 'auto' },
                  { tagID: 'starter-standup', origin: 'auto' },
                ],
              }),
            },
          ],
        },
      ],
      nextAfter: null,
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => (path === '/api/v1/meetings/blobs' ? batch() : json(404, {})))
  );
});
afterEach(() => vi.unstubAllGlobals());

const unlocked = { state: { status: 'unlocked' as const, library } };

describe('MeetingsPage', () => {
  it('locked: asks for the password and unlocks with it', async () => {
    const unlock = vi.fn(async () => ({ ok: true as const, status: 200, body: undefined }));
    localStorage.setItem('scribe:secret-key', 'A1-47WLY-GO5EU-PFZUO-QS7V6-NLY4ZY');
    renderWithProviders(<MeetingsPage />, { libraryKey: { unlock } });
    expect(screen.getByText('Meetings are locked')).toBeInTheDocument();
    expect(screen.getByText('Unlock meetings in this browser to read them.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Secret Key')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Password'), 'pw');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(unlock).toHaveBeenCalledWith('pw', expect.any(Uint8Array));
    localStorage.clear();
  });

  it('says why it is locked', () => {
    renderWithProviders(<MeetingsPage />, {
      libraryKey: { state: { status: 'locked', reason: 'idle' } },
    });
    expect(screen.getByText('Locked after an hour without activity.')).toBeInTheDocument();
  });

  it('locked with no Secret Key remembered: asks for it too', () => {
    renderWithProviders(<MeetingsPage />);
    expect(screen.getByLabelText('Secret Key')).toBeInTheDocument();
  });

  it('unlocked: newest first, grouped, each row a link to its meeting', async () => {
    renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    const today = await screen.findByRole('region', { name: 'Today' });
    const link = within(today).getByRole('link', { name: 'Open Standup' });
    expect(link).toHaveAttribute('href', '/meetings/new');
    expect(within(today).getByText('15 min')).toBeInTheDocument();
    expect(within(today).getByText('Shipped the timeline.')).toBeInTheDocument();
    expect(within(today).getByText('Work')).toBeInTheDocument();
    expect(within(today).getAllByText('Standup')).toHaveLength(2); // the title, and the Format tag
    const sections = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(sections[0]).toBe('Today');
    expect(sections).toHaveLength(2);
  });

  it('says so when there are no meetings, and when they cannot be loaded', async () => {
    batch = async () => json(200, { meetings: [], nextAfter: null });
    const { unmount } = renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    expect(await screen.findByText('No meetings yet')).toBeInTheDocument();
    unmount();
    batch = async () => json(500, { error: 'x' });
    renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    expect(await screen.findByText("Couldn't load meetings")).toBeInTheDocument();
  });

  it('the search filters as you type, and Clear brings everything back', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    await screen.findByRole('link', { name: 'Open Standup' });
    const field = screen.getByRole('combobox', { name: 'Search meetings' });

    await user.type(field, 'timeline');
    expect(screen.getByRole('link', { name: 'Open Standup' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Planning' })).not.toBeInTheDocument();

    await user.clear(field);
    await user.type(field, 'nothing like it');
    expect(screen.getByText('No meetings match your search')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('link', { name: 'Open Planning' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Standup' })).toBeInTheDocument();
  });

  it('picking a tag from the suggestions adds a chip that filters, and its × removes it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    await screen.findByRole('link', { name: 'Open Planning' });
    await user.click(screen.getByRole('combobox', { name: 'Search meetings' }));
    // Only tags some meeting has are offered, grouped by tier.
    expect(screen.getByRole('group', { name: 'Context' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /Format Standup/ }));

    expect(screen.getByText('Format')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Standup' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Planning' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove the Format Standup filter' }));
    expect(screen.getByRole('link', { name: 'Open Planning' })).toBeInTheDocument();
  });

  it('starts from tags in the address too', async () => {
    renderWithProviders(<MeetingsPage />, {
      libraryKey: unlocked,
      initialEntries: ['/?tag=starter-work'],
    });
    expect(await screen.findByRole('link', { name: 'Open Standup' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Planning' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove the Context Work filter' })
    ).toBeInTheDocument();
  });

  it('starts from the search in the address', async () => {
    renderWithProviders(<MeetingsPage />, {
      libraryKey: unlocked,
      initialEntries: ['/?q=planning'],
    });
    expect(await screen.findByRole('link', { name: 'Open Planning' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Standup' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Search meetings' })).toHaveValue('planning');
  });

  it('locked, has no search', () => {
    renderWithProviders(<MeetingsPage />);
    expect(screen.queryByRole('combobox', { name: 'Search meetings' })).not.toBeInTheDocument();
  });
});

describe('firstLine', () => {
  it('takes the first line of prose: headings skipped, list marks dropped', () => {
    expect(firstLine('## Recap\nShipped')).toBe('Shipped');
    expect(firstLine('## Only a heading')).toBeNull();
    expect(firstLine('\n\n- First point\n- Second')).toBe('First point');
    expect(firstLine('   ')).toBeNull();
  });
});

describe('reprocessing on the meeting rows', () => {
  const job = (meetingId: string, over: Record<string, unknown>) => ({
    id: `j-${meetingId}`,
    meetingId,
    reason: 'new pipeline',
    requestedBy: 'session',
    attempts: 1,
    leaseDeviceId: null,
    leaseExpiresAt: null,
    createdAt: Date.now() - 60_000,
    startedAt: null,
    finishedAt: null,
    outcome: null,
    note: null,
    ...over,
  });

  it('marks a meeting waiting, running or failed', async () => {
    const blobs = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) =>
        path === '/api/v1/jobs'
          ? json(200, {
              depth: 0,
              leased: 1,
              recent: [],
              meetings: [
                job('new', { status: 'leased', leaseExpiresAt: Date.now() + 60_000 }),
                job('old', { status: 'failed', outcome: 'failed', finishedAt: Date.now() }),
              ],
            })
          : blobs(path, init)
      )
    );
    renderWithProviders(<MeetingsPage />, { libraryKey: unlocked });
    const planning = await screen.findByRole('link', { name: 'Open Planning' });
    expect(await screen.findByRole('img', { name: 'Reprocessing' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Reprocessing failed' })).toBeInTheDocument();
    expect(planning).toBeInTheDocument();
  });
});
