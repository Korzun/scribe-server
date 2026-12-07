import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { installFakeApi, json } from '../test-api';
import { DevicesPage } from './index';

const api = installFakeApi();
const renderPage = () => renderWithProviders(<DevicesPage />, { auth: { signedIn: true } });

describe('DevicesPage', () => {
  it('lists each Mac as a link to its page', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Open Work Mac' })).toHaveAttribute(
      'href',
      '/devices/d1'
    );
    expect(screen.getByRole('link', { name: 'Open Old Mac' })).toBeInTheDocument();
    expect(screen.getByText(/Last seen 3 hours ago/)).toBeInTheDocument();
    expect(screen.getByText('Revoked')).toBeInTheDocument();
  });

  it('shows the empty state when no Mac is enrolled', async () => {
    api.routes['/api/v1/devices'] = () => json(200, { devices: [] });
    renderPage();
    expect(await screen.findByText('No Macs enrolled yet.')).toBeInTheDocument();
  });

  it('a failed load shows the inline error and a toast', async () => {
    api.routes['/api/v1/devices'] = () => json(500, { error: 'x' });
    renderPage();
    expect(await screen.findByText("Couldn't load devices")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load")).toBeInTheDocument();
  });
});
