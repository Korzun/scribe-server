import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseSecretKey } from '~/lib/codes';
import { rememberSecretKey } from '~/lib/secret-key-store';
import { renderWithProviders } from '~/test-utils';

import { installFakeApi, json, library } from '../test-api';
import { AccountPage } from './index';

const api = installFakeApi();
afterEach(() => localStorage.clear());

describe('AccountPage', () => {
  it('shows the password and recovery code cards, and no Secret Key card', async () => {
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByText('Recovery codes')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Forget/ })).not.toBeInTheDocument();
    expect(await screen.findByText('3 remaining')).toBeInTheDocument();
  });

  it('asks for the Secret Key only when this browser remembers none', async () => {
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    // The password form and the (mounted) recovery codes dialog.
    expect(await screen.findAllByLabelText('Secret Key')).toHaveLength(2);
  });

  it('a remembered Secret Key fills in for the field', async () => {
    await rememberSecretKey(parseSecretKey('A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74')!);
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.queryAllByLabelText('Secret Key')).toHaveLength(0);
  });

  it('signs out', async () => {
    const signOut = vi.fn(async () => undefined);
    renderWithProviders(<AccountPage />, { auth: { signedIn: true, signOut } });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe('the Library card', () => {
  it('shows what the vault holds and the deleted meetings waiting', async () => {
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    expect(await screen.findByText('7 meetings')).toBeInTheDocument();
    expect(screen.getByText('41 files')).toBeInTheDocument();
    expect(screen.getByText('12.3 MB stored')).toBeInTheDocument();
    expect(screen.getByText(/2 deleted meetings are waiting to be emptied/)).toBeInTheDocument();
  });

  it('has no Empty now while nothing is waiting', async () => {
    api.routes['/api/v1/library'] = () => json(200, library(0));
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    expect(await screen.findByText('7 meetings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Empty now' })).not.toBeInTheDocument();
    expect(screen.queryByText(/waiting to be emptied/)).not.toBeInTheDocument();
  });

  it('Empty now confirms, purges and refetches the library', async () => {
    api.routes['/api/v1/library/purge'] = () => json(200, { purgedMeetings: 2, removedFiles: 5 });
    const user = userEvent.setup();
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    await user.click(await screen.findByRole('button', { name: 'Empty now' }));
    const dialog = screen.getByRole('dialog', { name: 'Empty now' });
    expect(
      within(dialog).getByText(
        'Remove the files of 2 deleted meetings now? They are already gone from every Mac.'
      )
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Empty now' }));
    await waitFor(() => expect(api.calls('/api/v1/library/purge', 'POST')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/library', 'GET')).toHaveLength(2));
  });

  it('toasts when the purge fails', async () => {
    api.routes['/api/v1/library/purge'] = () => json(500, { error: 'x' });
    const user = userEvent.setup();
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    await user.click(await screen.findByRole('button', { name: 'Empty now' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Empty now' })).getByRole('button', {
        name: 'Empty now',
      })
    );
    expect(await screen.findByText("Couldn't empty the deleted meetings")).toBeInTheDocument();
  });
});
