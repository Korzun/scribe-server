import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { ChangePasswordCard, MISMATCH } from './index';

/** A remembered Secret Key: a key the browser cannot read back, so any CryptoKey stands in. */
const SECRET_KEY = { type: 'secret' } as CryptoKey;
/** A Secret Key as typed, when this browser remembers none. */
const TYPED_KEY = 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74';

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), changePassword: vi.fn() }));
vi.mock('react-router', async (orig) => ({
  ...(await orig<typeof import('react-router')>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock('~/lib/account', () => ({ changePassword: mocks.changePassword }));

afterEach(() => vi.clearAllMocks());

const submit = () => screen.getByRole('button', { name: 'Change password' });

describe('ChangePasswordCard', () => {
  it('refuses a mismatch inline, then signs out to login on success', async () => {
    mocks.changePassword.mockResolvedValue({ ok: true, status: 204, body: undefined });
    const signOut = vi.fn(async () => undefined);
    const user = userEvent.setup();
    renderWithProviders(<ChangePasswordCard remembered={SECRET_KEY} />, {
      auth: { signedIn: true, signOut },
    });

    expect(screen.queryByLabelText('Secret Key')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Current'), 'old');
    await user.type(screen.getByLabelText('New'), 'new one');
    await user.type(screen.getByLabelText('Confirm'), 'new two');
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    await user.click(submit());
    expect(mocks.changePassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Confirm'));
    await user.type(screen.getByLabelText('Confirm'), 'new one');
    await user.click(submit());

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/login'));
    expect(mocks.changePassword).toHaveBeenCalledWith({
      currentPassword: 'old',
      newPassword: 'new one',
      secretKey: SECRET_KEY,
    });
    expect(signOut).toHaveBeenCalledOnce();
    expect(await screen.findByText('Password changed — sign in again.')).toBeInTheDocument();
  });

  it('asks for the Secret Key when none is remembered, and toasts a refusal', async () => {
    mocks.changePassword.mockResolvedValue({ ok: false, status: 401, error: 'x' });
    const user = userEvent.setup();
    renderWithProviders(<ChangePasswordCard remembered={null} />, { auth: { signedIn: true } });

    await user.type(screen.getByLabelText('Current'), 'old');
    await user.type(screen.getByLabelText('New'), 'n');
    await user.type(screen.getByLabelText('Confirm'), 'n');
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    await user.type(screen.getByLabelText('Secret Key'), TYPED_KEY);
    await user.click(submit());

    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument();
    expect(mocks.changePassword).toHaveBeenCalledWith({
      currentPassword: 'old',
      newPassword: 'n',
      secretKey: TYPED_KEY,
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('a second submit while changing sends nothing more', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocks.changePassword.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    const { container } = renderWithProviders(<ChangePasswordCard remembered={SECRET_KEY} />, {
      auth: { signedIn: true },
    });
    await user.type(screen.getByLabelText('Current'), 'old');
    await user.type(screen.getByLabelText('New'), 'n');
    await user.type(screen.getByLabelText('Confirm'), 'n');
    // Two Enters: jsdom submits a several-field form only when asked to.
    const form = container.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    finish({ ok: false, status: 401, error: 'x' });
    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument();
    expect(mocks.changePassword).toHaveBeenCalledOnce();
  });
});
