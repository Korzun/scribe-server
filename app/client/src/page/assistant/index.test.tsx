import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import type { CallDetails } from '~/lib/activity';
import { toBase64 } from '~/lib/bytes';
import { assistantCallAad, seal } from '~/lib/seal';
import type { LibraryKeyContext } from '~/provider/library-key';
import { renderWithProviders } from '~/test-utils';

import { assistants, installFakeApi, json, NOW } from '../test-api';
import { AssistantPage } from './index';

const api = installFakeApi();
const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(5) };
const unlocked = { state: { status: 'unlocked' as const, library } };

const entry = async (
  id: string,
  at: number,
  tool: string,
  details: CallDetails,
  outcome = 'ok'
) => ({
  id,
  at,
  tool,
  outcome,
  durationMs: 40,
  details: toBase64(
    await seal(
      library.libraryKey,
      new TextEncoder().encode(JSON.stringify(details)),
      assistantCallAad(library.libraryId, id)
    )
  ),
});

const CALLS = '/api/v1/mcp/assistants/c1/calls';

/**
 * A stand-in IntersectionObserver for the end of the call list: jsdom has none.
 * `scrollNear` reports the observed end as in reach, as scrolling would.
 */
const observeEnd = () => {
  let callback: IntersectionObserverCallback | null = null;
  let observer: IntersectionObserver | null = null;
  class Observer {
    constructor(cb: IntersectionObserverCallback) {
      callback = cb;
      observer = this as unknown as IntersectionObserver;
    }
    observe() {}
    disconnect() {
      callback = null;
    }
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  return {
    observing: () => callback !== null,
    scrollNear: () =>
      callback?.([{ isIntersecting: true } as IntersectionObserverEntry], observer!),
  };
};

const renderPage = (libraryKey: Partial<LibraryKeyContext> = unlocked) =>
  renderWithProviders(
    <Routes>
      <Route path="/assistants/:clientId" element={<AssistantPage />} />
    </Routes>,
    { auth: { signedIn: true }, libraryKey, initialEntries: ['/assistants/c1'] }
  );

describe('AssistantPage', () => {
  it('shows the assistant, then its calls by day in plain words', async () => {
    const search = await entry('e1', NOW - 60_000, 'search_transcripts', {
      arguments: { query: 'budget' },
      returned: [{ meetingId: 'm1', title: 'Weekly sync', utterances: [12, 40], hits: 28 }],
      counts: { meetings: 1, hits: 28 },
      bytes: 2048,
    });
    const failed = await entry(
      'e2',
      NOW - 120_000,
      'get_meeting',
      {
        arguments: { meeting_id: 'nope' },
        returned: [],
        counts: { meetings: 0 },
        error: 'No such meeting',
      },
      'error'
    );
    api.routes[CALLS] = () => json(200, { calls: [search, failed], nextCursor: null });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('40 calls in the last 90 days')).toBeInTheDocument();
    expect(
      await screen.findByText('Searched for “budget”: 28 hits in 1 meeting')
    ).toBeInTheDocument();
    expect(screen.getByText('Opened a meeting')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Revoke' }).length).toBeGreaterThan(0);

    await user.click(
      screen.getByRole('button', { name: /Searched for “budget”: 28 hits in 1 meeting/ })
    );
    expect(screen.getByRole('link', { name: 'Weekly sync' })).toHaveAttribute(
      'href',
      '/meetings/m1?utterance=12'
    );
    expect(screen.getByText(/· 28 hits/)).toBeInTheDocument();
    expect(screen.getByText(/Sent 2/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Opened a meeting/ }));
    expect(screen.getByText('No such meeting')).toBeInTheDocument();
  });

  it('loads older calls as the end of the list scrolls near', async () => {
    const newer = await entry('e1', NOW - 1000, 'get_meeting', {
      arguments: {},
      returned: [{ meetingId: 'm1', title: 'Newer' }],
      counts: { meetings: 1 },
    });
    const older = await entry('e2', NOW - 2000, 'get_meeting', {
      arguments: {},
      returned: [{ meetingId: 'm2', title: 'Older' }],
      counts: { meetings: 1 },
    });
    const reach = observeEnd();
    api.routes[CALLS] = () => json(200, { calls: [newer], nextCursor: 'cursor-1' });
    renderPage();

    expect(await screen.findByText('Opened “Newer”')).toBeInTheDocument();
    let release = () => {};
    api.routes[CALLS] = () =>
      new Promise<Response>((resolve) => {
        release = () => resolve(json(200, { calls: [older], nextCursor: null }));
      });
    await waitFor(() => expect(reach.observing()).toBe(true));
    act(() => reach.scrollNear());
    expect(
      await screen.findByRole('status', { name: 'Loading older activity' })
    ).toBeInTheDocument();
    act(() => release());
    expect(await screen.findByText('Opened “Older”')).toBeInTheDocument();
    expect(screen.getByText('Opened “Newer”')).toBeInTheDocument();
    expect(api.calls(`${CALLS}?limit=100&before=cursor-1`, 'GET')).toHaveLength(1);
  });

  it('a failed older page offers Try again', async () => {
    const newer = await entry('e1', NOW - 1000, 'get_meeting', {
      arguments: {},
      returned: [{ meetingId: 'm1', title: 'Newer' }],
      counts: { meetings: 1 },
    });
    const reach = observeEnd();
    api.routes[CALLS] = () => json(200, { calls: [newer], nextCursor: 'cursor-1' });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Opened “Newer”');
    api.routes[CALLS] = () => json(500, { error: 'x' });
    await waitFor(() => expect(reach.observing()).toBe(true));
    act(() => reach.scrollNear());
    expect(await screen.findByText("Couldn't load older activity")).toBeInTheDocument();
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.queryByText("Couldn't load older activity")).not.toBeInTheDocument()
    );
  });

  it('with the vault unreachable, says so instead of listing calls', async () => {
    renderPage({ state: { status: 'unreachable' } });
    expect(await screen.findByText("Couldn't reach the vault")).toBeInTheDocument();
    expect(api.calls(`${CALLS}?limit=100`, 'GET')).toHaveLength(0);
  });

  it('a revoked assistant shows its log with no Revoke', async () => {
    api.routes['/api/v1/mcp/assistants'] = () =>
      json(200, { assistants: [{ ...assistants()[0], grantId: null, connectedAt: null }] });
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    renderPage();
    expect(await screen.findByText('No activity in the last 90 days.')).toBeInTheDocument();
    const user = userEvent.setup();
    // The page action (wide screens) and the card's chip (phones); jsdom applies no media query.
    const revoked = screen.getAllByRole('button', { name: 'Revoked' });
    expect(revoked).toHaveLength(2);
    for (const button of revoked) {
      await user.click(button);
      const dialog = screen.getByRole('dialog', { name: 'Revoked' });
      expect(within(dialog).getByText(/Claude can no longer read/)).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'OK' }));
    }
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  });

  it('Revoke, a page action, confirms, then deletes the grant and reloads', async () => {
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    api.routes['/api/v1/mcp/grants/g1'] = () => new Response(null, { status: 204 });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: 'Revoke' })[0]!);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'Revoke Claude? It can no longer read your meetings. Its tokens stop working now. Its activity stays here for 90 days.'
      )
    ).toBeInTheDocument();
    expect(api.calls('/api/v1/mcp/grants/g1', 'DELETE')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(api.calls('/api/v1/mcp/grants/g1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/mcp/assistants', 'GET')).toHaveLength(2));
  });

  it('toasts when a revoke fails', async () => {
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    api.routes['/api/v1/mcp/grants/g1'] = () => json(500, { error: 'x' });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: 'Revoke' })[0]!);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText("Couldn't revoke the assistant")).toBeInTheDocument();
  });

  it('an assistant it does not know is not found', async () => {
    api.routes['/api/v1/mcp/assistants'] = () => json(200, { assistants: [] });
    renderPage();
    expect(await screen.findByText('Assistant not found')).toBeInTheDocument();
  });
});

describe('AssistantPage sessions and rename', () => {
  it('groups calls into sessions under a heading each, on the page', async () => {
    const minute = 60_000;
    const make = (id: string, at: number, title: string) =>
      entry(id, at, 'get_meeting', {
        arguments: {},
        returned: [{ meetingId: id, title }],
        counts: { meetings: 1 },
      });
    const calls = await Promise.all([
      make('a', NOW - 1 * minute, 'One'),
      make('b', NOW - 5 * minute, 'Two'),
      make('c', NOW - 60 * minute, 'Three'),
    ]);
    api.routes[CALLS] = () => json(200, { calls, nextCursor: null });
    renderPage();
    await screen.findByText('Opened “One”');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
  });

  it('Rename, in the More menu, saves the new name and reloads', async () => {
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    api.routes['/api/v1/mcp/assistants/c1'] = () =>
      json(200, { clientId: 'c1', name: 'Work Claude' });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: /More/ })[0]!);
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename assistant' });
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.clear(field);
    await user.type(field, 'Work Claude');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(api.calls('/api/v1/mcp/assistants/c1', 'PATCH')).toHaveLength(1));
    const [, init] = api.calls('/api/v1/mcp/assistants/c1', 'PATCH')[0]!;
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      name: 'Work Claude',
    });
    await waitFor(() => expect(api.calls('/api/v1/mcp/assistants', 'GET')).toHaveLength(2));
  });

  it('a revoked assistant can be renamed but not revoked again', async () => {
    api.routes['/api/v1/mcp/assistants'] = () =>
      json(200, { assistants: [{ ...assistants()[0], grantId: null, connectedAt: null }] });
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: /More/ })[0]!);
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Revoke' })).toBeNull();
  });
});
