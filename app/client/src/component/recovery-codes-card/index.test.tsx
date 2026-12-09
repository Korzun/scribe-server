import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { RecoveryCodesCard } from './index';

const CODES = Array.from({ length: 10 }, (_, i) => `CODE-${i}AAA-BBBB-CCCC`);

const mocks = vi.hoisted(() => ({ regenerateRecoveryCodes: vi.fn() }));
vi.mock('~/lib/account', () => ({ regenerateRecoveryCodes: mocks.regenerateRecoveryCodes }));

describe('RecoveryCodesCard', () => {
  it('shows the count, with no password field until Regenerate opens the dialog', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <RecoveryCodesCard
        remaining={3}
        remembered={{ type: 'secret' } as CryptoKey}
        onChanged={vi.fn()}
      />
    );
    expect(screen.getByText('3 remaining')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Regenerate' }));
    const dialog = screen.getByRole('dialog', { name: 'Regenerate recovery codes' });
    expect(within(dialog).getByLabelText('Password')).toBeInTheDocument();
  });

  it('closing after the codes are saved, then opening again, starts at the password', async () => {
    mocks.regenerateRecoveryCodes.mockResolvedValue({ ok: true, status: 200, body: CODES });
    const onChanged = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <RecoveryCodesCard
        remaining={3}
        remembered={{ type: 'secret' } as CryptoKey}
        onChanged={onChanged}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Regenerate' }));
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Regenerate' })
    );
    await screen.findByRole('dialog', { name: 'Your new recovery codes' });
    expect(onChanged).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    for (const code of CODES) expect(screen.queryByText(code)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Regenerate' }));
    expect(screen.getByRole('dialog', { name: 'Regenerate recovery codes' })).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });
});
