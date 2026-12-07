import { screen } from '@testing-library/react';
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

  it('links each assistant to its activity, in one list with revoked ones marked', async () => {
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
    expect(await screen.findByRole('link', { name: 'Open Claude' })).toHaveAttribute(
      'href',
      '/assistants/c1'
    );
    expect(screen.getByText(/12 calls this week/)).toBeInTheDocument();
    expect(screen.getAllByText('Revoked')).toHaveLength(1);
    const links = screen.getAllByRole('link', { name: /^Open / });
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Open Claude', 'Open Old Bot']);
    expect(screen.queryByRole('heading', { name: 'Disconnected' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Old Bot' })).toHaveAttribute(
      'href',
      '/assistants/c2'
    );
    expect(screen.queryByRole('button', { name: /Revoke/ })).not.toBeInTheDocument();
  });
});
