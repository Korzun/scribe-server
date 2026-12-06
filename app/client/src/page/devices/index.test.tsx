import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { devices, json, NOW, installFakeApi } from '../test-api';
import { DevicesPage } from './index';

const api = installFakeApi();
const renderPage = () => renderWithProviders(<DevicesPage />, { auth: { signedIn: true } });

describe('DevicesPage', () => {
  it('renders the device rows from the API', async () => {
    renderPage();

    expect(await screen.findByText('Work Mac')).toBeInTheDocument();
    expect(screen.getByText('Old Mac')).toBeInTheDocument();
    expect(screen.getByText(/Last seen 3 hours ago/)).toBeInTheDocument();
    expect(screen.getByText(/Revoked /)).toBeInTheDocument();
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

  it('revoking asks for confirmation and calls DELETE then refetches', async () => {
    api.routes['/api/v1/devices/d1'] = () => new Response(null, { status: 204 });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Revoke Work Mac' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'Revoke Work Mac? That Mac can no longer reach the vault. Anything it already holds stays readable to it.'
      )
    ).toBeInTheDocument();
    expect(api.calls('/api/v1/devices/d1', 'DELETE')).toHaveLength(0);
    expect(api.calls('/api/v1/devices', 'GET')).toHaveLength(1);

    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(api.calls('/api/v1/devices/d1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/devices', 'GET')).toHaveLength(2));
  });

  it('a revoked device cannot be renamed', async () => {
    renderPage();

    await screen.findByText('Old Mac');

    expect(screen.queryByRole('button', { name: 'Rename Old Mac' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke Old Mac' })).not.toBeInTheDocument();
    expect(api.calls('/api/v1/devices/d2', 'PATCH')).toHaveLength(0);
  });

  it('renaming saves on Enter and sends PATCH with the trimmed name', async () => {
    api.routes['/api/v1/devices/d1'] = () => json(200, { id: 'd1', name: 'Desk Mac' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Rename Work Mac' }));
    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, '  Desk Mac  {Enter}');

    await waitFor(() => expect(api.calls('/api/v1/devices/d1', 'PATCH')).toHaveLength(1));
    const [[, init]] = api.calls('/api/v1/devices/d1', 'PATCH');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ name: 'Desk Mac' });
    await waitFor(() => expect(api.calls('/api/v1/devices', 'GET')).toHaveLength(2));
  });

  it('Escape cancels a rename without a request', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Rename Work Mac' }));
    await user.type(screen.getByLabelText('Name'), 'x');
    // jsdom turns no Escape into a cancel event, so send both, as a browser would.
    const dialog = screen.getByRole('dialog', { name: 'Rename Mac' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Work Mac')).toBeInTheDocument();
    expect(api.calls('/api/v1/devices/d1', 'PATCH')).toHaveLength(0);
  });

  it('a rename that races a revoke (409) toasts, closes the dialog and does not resend', async () => {
    api.routes['/api/v1/devices/d1'] = () => json(409, { error: 'Device revoked' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Rename Work Mac' }));
    // After the failed PATCH the refetch reports the Mac as revoked.
    api.routes['/api/v1/devices'] = () =>
      json(200, { devices: [{ ...devices()[0], revokedAt: NOW }, devices()[1]] });
    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'Desk Mac{Enter}');

    expect(await screen.findByText('That Mac has been revoked')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls('/api/v1/devices/d1', 'PATCH')).toHaveLength(1);
  });

  it('toasts when a rename or revoke fails', async () => {
    api.routes['/api/v1/devices/d1'] = () => json(500, { error: 'x' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Rename Work Mac' }));
    await user.type(screen.getByLabelText('Name'), 'z{Enter}');
    expect(await screen.findByText("Couldn't rename the Mac")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Revoke Work Mac' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText("Couldn't revoke the Mac")).toBeInTheDocument();
  });
});
