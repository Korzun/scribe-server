import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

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
    expect(screen.getByRole('button', { name: 'Disconnect Claude' })).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Show details of Searched for “budget”: 28 hits in 1 meeting',
      })
    );
    expect(screen.getByRole('link', { name: 'Weekly sync' })).toHaveAttribute(
      'href',
      '/meetings/m1?utterance=12'
    );
    expect(screen.getByText(/· 28 hits/)).toBeInTheDocument();
    expect(screen.getByText(/Sent 2/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show details of Opened a meeting' }));
    expect(screen.getByText('No such meeting')).toBeInTheDocument();
  });

  it('pages older calls in with Show older', async () => {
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
    api.routes[CALLS] = () => json(200, { calls: [newer], nextCursor: 'cursor-1' });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Opened “Newer”')).toBeInTheDocument();
    api.routes[CALLS] = () => json(200, { calls: [older], nextCursor: null });
    await user.click(screen.getByRole('button', { name: 'Show older' }));
    expect(await screen.findByText('Opened “Older”')).toBeInTheDocument();
    expect(screen.getByText('Opened “Newer”')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument()
    );
  });

  it('locked, asks to unlock instead of listing calls', async () => {
    renderPage({ state: { status: 'locked', reason: 'idle' } });
    expect(await screen.findByText('Meetings are locked')).toBeInTheDocument();
    expect(api.calls(`${CALLS}?limit=100`, 'GET')).toHaveLength(0);
  });

  it('a disconnected assistant shows its log with no Disconnect', async () => {
    api.routes['/api/v1/mcp/assistants'] = () =>
      json(200, { assistants: [{ ...assistants()[0], grantId: null, connectedAt: null }] });
    api.routes[CALLS] = () => json(200, { calls: [], nextCursor: null });
    renderPage();
    expect(await screen.findByText('No activity in the last 90 days.')).toBeInTheDocument();
    expect(screen.getByText(/Disconnected/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Disconnect/ })).toBeNull();
  });

  it('an assistant it does not know is not found', async () => {
    api.routes['/api/v1/mcp/assistants'] = () => json(200, { assistants: [] });
    renderPage();
    expect(await screen.findByText('Assistant not found')).toBeInTheDocument();
  });
});
