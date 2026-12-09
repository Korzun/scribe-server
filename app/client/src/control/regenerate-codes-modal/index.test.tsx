import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { RegenerateCodesModal, SAVE_FIRST, WARNING } from './index';

/** A remembered Secret Key: a key the browser cannot read back, so any CryptoKey stands in. */
const SECRET_KEY = { type: 'secret' } as CryptoKey;
/** A Secret Key as typed, when this browser remembers none. */
const TYPED_KEY = 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74';
const CODES = Array.from({ length: 10 }, (_, i) => `CODE-${i}AAA-BBBB-CCCC`);

const mocks = vi.hoisted(() => ({ regenerateRecoveryCodes: vi.fn() }));
vi.mock('~/lib/account', () => ({ regenerateRecoveryCodes: mocks.regenerateRecoveryCodes }));

afterEach(() => vi.restoreAllMocks());

const escape = () =>
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

const setup = (remembered: CryptoKey | null = SECRET_KEY) => {
  const onClose = vi.fn();
  const onRegenerated = vi.fn();
  const user = userEvent.setup();
  const view = renderWithProviders(
    <RegenerateCodesModal
      open
      remembered={remembered}
      onClose={onClose}
      onRegenerated={onRegenerated}
    />
  );
  return { onClose, onRegenerated, user, ...view };
};

/** Types the password and regenerates, ending on the codes step. */
const toCodes = async (user: ReturnType<typeof userEvent.setup>) => {
  mocks.regenerateRecoveryCodes.mockResolvedValue({ ok: true, status: 200, body: CODES });
  await user.type(screen.getByLabelText('Password'), 'hunter2');
  await user.click(screen.getByRole('button', { name: 'Regenerate' }));
  return screen.findByRole('dialog', { name: 'Your new recovery codes' });
};

describe('RegenerateCodesModal', () => {
  it('asks for the password, then shows the ten codes and the warning', async () => {
    const { user, onRegenerated } = setup();
    expect(screen.getByRole('dialog', { name: 'Regenerate recovery codes' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Secret Key')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Regenerate' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );

    const sheet = await toCodes(user);
    expect(mocks.regenerateRecoveryCodes).toHaveBeenCalledWith({
      password: 'hunter2',
      secretKey: SECRET_KEY,
    });
    expect(
      within(sheet)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(CODES);
    expect(within(sheet).getByText(WARNING)).toBeInTheDocument();
    expect(onRegenerated).toHaveBeenCalledOnce();
  });

  it('a second Enter while regenerating sends nothing more', async () => {
    mocks.regenerateRecoveryCodes.mockClear();
    let finish: (value: unknown) => void = () => undefined;
    mocks.regenerateRecoveryCodes.mockImplementation(
      () => new Promise((resolve) => (finish = resolve))
    );
    const { user } = setup();
    await user.type(screen.getByLabelText('Password'), 'pw{Enter}{Enter}');
    finish({ ok: true, status: 200, body: CODES });
    await screen.findByRole('dialog', { name: 'Your new recovery codes' });
    expect(mocks.regenerateRecoveryCodes).toHaveBeenCalledOnce();
  });

  it('the password step closes with Cancel or Escape', async () => {
    const { user, onClose } = setup();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    escape();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('cannot be closed until the codes are copied', async () => {
    const { user, onClose } = setup();
    await toCodes(user);

    const done = screen.getByRole('button', { name: 'Done' });
    expect(done).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(SAVE_FIRST)).toBeInTheDocument();
    await user.click(done);
    escape();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await navigator.clipboard.readText()).toBe(CODES.join('\n'));
    await waitFor(() => expect(done).not.toHaveAttribute('aria-disabled'));
    expect(screen.queryByText(SAVE_FIRST)).not.toBeInTheDocument();
    await user.click(done);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('downloading the codes also lets it close', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:codes');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { user, onClose } = setup();
    await toCodes(user);

    await user.click(screen.getByRole('button', { name: 'Download .txt' }));
    expect(click).toHaveBeenCalledOnce();
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'scribe-recovery-codes.txt'
    );
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('a refused copy toasts and keeps it open', async () => {
    const { user, onClose } = setup();
    await toCodes(user);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(
      await screen.findByText("Couldn't copy — download the codes instead")
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-disabled', 'true');
    escape();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a wrong password toasts and stays on the password step', async () => {
    mocks.regenerateRecoveryCodes.mockResolvedValue({ ok: false, status: 401, error: 'x' });
    const { user, onRegenerated } = setup();
    await user.type(screen.getByLabelText('Password'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Regenerate' }));

    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Regenerate recovery codes' })).toBeInTheDocument();
    expect(onRegenerated).not.toHaveBeenCalled();
  });

  it('asks for the Secret Key when none is remembered', async () => {
    mocks.regenerateRecoveryCodes.mockResolvedValue({ ok: true, status: 200, body: CODES });
    const { user } = setup(null);
    await user.type(screen.getByLabelText('Password'), 'pw');
    expect(screen.getByRole('button', { name: 'Regenerate' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await user.type(screen.getByLabelText('Secret Key'), TYPED_KEY);
    await user.click(screen.getByRole('button', { name: 'Regenerate' }));
    await waitFor(() =>
      expect(mocks.regenerateRecoveryCodes).toHaveBeenCalledWith({
        password: 'pw',
        secretKey: TYPED_KEY,
      })
    );
  });
});
