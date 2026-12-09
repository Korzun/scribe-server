import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { toBase64 } from '~/lib/bytes';
import type { DeviceChange } from '~/lib/device-activity';
import { blobAad, seal } from '~/lib/seal';
import type { LibraryKeyContext } from '~/provider/library-key';
import { renderWithProviders } from '~/test-utils';

import { installFakeApi, json, NOW } from '../test-api';
import { DevicePage } from './index';

const api = installFakeApi();
const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(5) };
const unlocked = { state: { status: 'unlocked' as const, library } };
const ACTIVITY = '/api/v1/devices/d1/activity';

let seq = 500;
const change = (over: Partial<DeviceChange>): DeviceChange => ({
  seq: seq--,
  meetingId: 'm1',
  kind: 'manifest',
  revision: 1,
  size: 1000,
  deleted: false,
  at: NOW - 60_000,
  ...over,
});

/** The batch read answering with one meeting's sealed manifest. */
const titles = async (id: string, title: string) => {
  const data = await seal(
    library.libraryKey,
    new TextEncoder().encode(
      JSON.stringify({ meetingID: id, title, startedAt: '2026-09-01T09:00:00Z', duration: 600 })
    ),
    blobAad('lib', id, 'manifest', 1)
  );
  api.routes['/api/v1/meetings/blobs'] = () =>
    json(200, {
      meetings: [{ id, blobs: [{ kind: 'manifest', revision: 1, data: toBase64(data) }] }],
      nextAfter: null,
    });
};

/** A stand-in IntersectionObserver for the end of the list: jsdom has none. */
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

const renderPage = (id = 'd1', libraryKey: Partial<LibraryKeyContext> = unlocked) =>
  renderWithProviders(
    <Routes>
      <Route path="/devices/:id" element={<DevicePage />} />
    </Routes>,
    { auth: { signedIn: true }, libraryKey, initialEntries: [`/devices/${id}`] }
  );

describe('DevicePage', () => {
  it('shows the Mac, then its writes folded into plain words, under a session heading', async () => {
    await titles('m1', 'Weekly sync');
    api.routes[ACTIVITY] = () =>
      json(200, {
        changes: [
          change({ kind: 'tags', revision: 2, at: NOW - 30_000 }),
          change({ kind: 'transcript', at: NOW - 5 * 60_000 }),
          change({ kind: 'manifest', at: NOW - 5 * 60_000 - 1000 }),
          change({ meetingId: 'gone', deleted: true, size: null, at: NOW - 6 * 60_000 }),
        ],
        jobs: [],
        nextCursor: null,
      });
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: 'Work Mac' })).toBeInTheDocument();
    expect(await screen.findByText('Updated “Weekly sync”: tags')).toBeInTheDocument();
    expect(screen.getByText('Added “Weekly sync”')).toBeInTheDocument();
    expect(screen.getByText('Deleted a meeting')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('an opened entry lists the files it wrote and links to the meeting', async () => {
    await titles('m1', 'Weekly sync');
    api.routes[ACTIVITY] = () =>
      json(200, {
        changes: [change({ kind: 'summary', revision: 3, size: 2048 })],
        jobs: [],
        nextCursor: null,
      });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Updated “Weekly sync”: summary/ }));
    expect(screen.getByText('revision 3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open “Weekly sync”' })).toHaveAttribute(
      'href',
      '/meetings/m1'
    );
  });

  it('loads older writes as the end of the list scrolls near', async () => {
    await titles('m1', 'Weekly sync');
    const reach = observeEnd();
    api.routes[ACTIVITY] = () =>
      json(200, {
        changes: [change({ kind: 'tags', revision: 2, at: NOW - 60_000 })],
        jobs: [],
        nextCursor: 42,
      });
    renderPage();
    await screen.findByText('Updated “Weekly sync”: tags');
    api.routes[ACTIVITY] = () =>
      json(200, {
        changes: [change({ meetingId: 'm2', at: NOW - 3 * 86_400_000 })],
        jobs: [],
        nextCursor: null,
      });
    await waitFor(() => expect(reach.observing()).toBe(true));
    act(() => reach.scrollNear());
    expect(await screen.findByText('Added a meeting')).toBeInTheDocument();
    expect(api.calls(`${ACTIVITY}?limit=200&before=42`, 'GET')).toHaveLength(1);
  });

  it('with the vault unreachable, says so instead of listing writes', async () => {
    renderPage('d1', { state: { status: 'unreachable' } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Work Mac' })).toBeInTheDocument();
    expect(screen.getByText("Couldn't reach the vault")).toBeInTheDocument();
    expect(api.calls(ACTIVITY, 'GET')).toHaveLength(0);
  });

  it('Revoke, a page action, confirms, then revokes and reloads', async () => {
    api.routes[ACTIVITY] = () => json(200, { changes: [], jobs: [], nextCursor: null });
    api.routes['/api/v1/devices/d1'] = () => new Response(null, { status: 204 });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: 'Revoke' })[0]!);
    const dialog = screen.getByRole('dialog', { name: 'Revoke Mac' });
    expect(within(dialog).getByText(/Revoke Work Mac\? It can no longer sync/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(api.calls('/api/v1/devices/d1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/devices', 'GET')).toHaveLength(2));
  });

  it('Rename, in the More menu, saves the new name and reloads', async () => {
    api.routes[ACTIVITY] = () => json(200, { changes: [], jobs: [], nextCursor: null });
    api.routes['/api/v1/devices/d1'] = () => json(200, { id: 'd1', name: 'Desk Mac' });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('No activity in the last 90 days.');
    await user.click(screen.getAllByRole('button', { name: /More/ })[0]!);
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename Mac' });
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.clear(field);
    await user.type(field, 'Desk Mac');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(api.calls('/api/v1/devices/d1', 'PATCH')).toHaveLength(1));
    const [, init] = api.calls('/api/v1/devices/d1', 'PATCH')[0]!;
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ name: 'Desk Mac' });
    await waitFor(() => expect(api.calls('/api/v1/devices', 'GET')).toHaveLength(2));
  });

  it('a revoked Mac has a Revoked action that explains, and no Revoke or Rename', async () => {
    api.routes['/api/v1/devices/d2/activity'] = () =>
      json(200, { changes: [], jobs: [], nextCursor: null });
    const user = userEvent.setup();
    renderPage('d2');
    await screen.findByText('No activity in the last 90 days.');
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument();
    // The phone menu holds only Revoked.
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    // The page action (wide screens) and the card's chip (phones); jsdom applies no media query.
    const revoked = screen.getAllByRole('button', { name: 'Revoked' });
    expect(revoked).toHaveLength(2);
    await user.click(revoked[0]!);
    const dialog = screen.getByRole('dialog', { name: 'Revoked' });
    expect(within(dialog).getByText(/Old Mac can no longer sync/)).toBeInTheDocument();
  });

  it('a Mac it does not know is not found', async () => {
    renderPage('nope');
    expect(await screen.findByText('Mac not found')).toBeInTheDocument();
    expect(screen.getByText('It may have been revoked more than 90 days ago.')).toBeInTheDocument();
  });
});
