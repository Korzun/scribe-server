import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { installFakeApi } from '../test-api';
import { AccountPage } from './index';

installFakeApi();
afterEach(() => localStorage.clear());

describe('AccountPage', () => {
  it('shows a card per key, with the recovery codes left', async () => {
    localStorage.setItem('scribe:secret-key', 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74');
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByText('Recovery codes')).toBeInTheDocument();
    expect(screen.getByText('Secret Key')).toBeInTheDocument();
    expect(await screen.findByText('3 remaining')).toBeInTheDocument();
  });

  it('forgetting the Secret Key asks for it in the password and recovery code forms', async () => {
    localStorage.setItem('scribe:secret-key', 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74');
    const user = userEvent.setup();
    renderWithProviders(<AccountPage />, { auth: { signedIn: true } });

    expect(screen.queryAllByLabelText('Secret Key')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Forget on this browser' }));
    expect(screen.getAllByLabelText('Secret Key')).toHaveLength(2);
    expect(localStorage.getItem('scribe:secret-key')).toBeNull();
  });

  it('signs out', async () => {
    const signOut = vi.fn(async () => undefined);
    renderWithProviders(<AccountPage />, { auth: { signedIn: true, signOut } });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
