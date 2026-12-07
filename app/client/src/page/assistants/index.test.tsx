import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { assistants, json, installFakeApi } from '../test-api';
import { AssistantsPage } from './index';

const api = installFakeApi();
const renderPage = () => renderWithProviders(<AssistantsPage />, { auth: { signedIn: true } });

describe('AssistantsPage', () => {
  it('renders the connected assistants from the API', async () => {
    renderPage();
    expect(await screen.findByText('Claude')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /claude\.ai/ })).toHaveAttribute(
      'href',
      'https://claude.ai'
    );
    expect(screen.getByText(/Last used 3 hours ago/)).toBeInTheDocument();
  });

  it('disconnecting asks for confirmation and calls DELETE then refetches', async () => {
    api.routes['/api/v1/mcp/grants/g1'] = () => new Response(null, { status: 204 });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'Disconnect Claude? It can no longer read your meetings. Its tokens stop working now. Its activity stays here for 90 days.'
      )
    ).toBeInTheDocument();
    expect(api.calls('/api/v1/mcp/grants/g1', 'DELETE')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(api.calls('/api/v1/mcp/grants/g1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/mcp/assistants', 'GET')).toHaveLength(2));
  });

  it('explains an empty assistant list by whether MCP is on', async () => {
    api.routes['/api/v1/mcp/assistants'] = () => json(200, { assistants: [] });
    api.routes['/api/v1/status'] = () =>
      json(200, { libraryExists: true, version: '0', publicUrl: null, mcp: false });
    renderPage();
    expect(await screen.findByText('No assistants connected.')).toBeInTheDocument();
    expect(
      await screen.findByText('Set PUBLIC_URL to an https origin to turn the MCP endpoint on.')
    ).toBeInTheDocument();
  });

  it('a failed load shows the inline error and a toast', async () => {
    api.routes['/api/v1/mcp/assistants'] = () => json(500, { error: 'x' });
    renderPage();
    expect(await screen.findByText("Couldn't load assistants")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load")).toBeInTheDocument();
  });

  it('links each assistant to its activity, and lists disconnected ones after', async () => {
    api.routes['/api/v1/mcp/assistants'] = () =>
      json(200, {
        assistants: [
          ...assistants(),
          {
            ...assistants()[0],
            clientId: 'c2',
            clientName: 'Old Bot',
            clientUri: null,
            grantId: null,
            connectedAt: null,
            lastUsedAt: null,
          },
        ],
      });
    renderPage();
    expect(await screen.findByRole('link', { name: 'Activity of Claude' })).toHaveAttribute(
      'href',
      '/assistants/c1'
    );
    expect(screen.getByText(/12 calls this week/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Disconnected' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Activity of Old Bot' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disconnect Old Bot' })).not.toBeInTheDocument();
  });

  it('toasts when a disconnect fails', async () => {
    api.routes['/api/v1/mcp/grants/g1'] = () => json(500, { error: 'x' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' })
    );
    expect(await screen.findByText("Couldn't disconnect the assistant")).toBeInTheDocument();
  });
});
