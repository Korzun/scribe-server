import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Device } from '~/lib/dashboard';
import { renderWithProviders } from '~/test-utils';

import { DeviceCard } from './index';

const NOW = 1_800_000_000_000;
const device = (over: Partial<Device> = {}): Device => ({
  id: 'd1',
  name: 'Work Mac',
  createdAt: NOW - 1e9,
  lastSeenAt: NOW - 5 * 60_000,
  revokedAt: null,
  isCurrent: false,
  ...over,
});

const setup = (over: Partial<Device> = {}, onRename = vi.fn(async () => true)) => {
  const onRevoke = vi.fn();
  const user = userEvent.setup();
  const view = renderWithProviders(
    <DeviceCard device={device(over)} now={NOW} onRename={onRename} onRevoke={onRevoke} />
  );
  return { onRename, onRevoke, user, ...view };
};

const openRename = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Rename Work Mac' }));
  return screen.getByRole('dialog', { name: 'Rename Mac' });
};

describe('DeviceCard', () => {
  it('titles the card with the name, and shows enrolled and relative last seen', () => {
    setup();
    expect(screen.getByText('Work Mac')).toBeInTheDocument();
    expect(screen.getByText(/Last seen 5 minutes ago/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Rename opens a dialog with the current name, and Save sends the trimmed name', async () => {
    const { user, onRename } = setup();
    const dialog = await openRename(user);
    const input = within(dialog).getByLabelText('Name');
    expect(input).toHaveValue('Work Mac');
    await user.clear(input);
    await user.type(input, '  Desk Mac  ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('d1', 'Desk Mac'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('an empty or unchanged name closes without renaming', async () => {
    const { user, onRename } = setup();
    let dialog = await openRename(user);
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openRename(user);
    // Every open starts from the current name again.
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Work Mac');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onRename).not.toHaveBeenCalled();
  });

  it('Cancel closes without renaming', async () => {
    const { user, onRename } = setup();
    const dialog = await openRename(user);
    await user.type(within(dialog).getByLabelText('Name'), 'x');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });

  it('keeps the dialog open when the rename fails', async () => {
    const { user, onRename } = setup(
      {},
      vi.fn(async () => false)
    );
    const dialog = await openRename(user);
    await user.type(within(dialog).getByLabelText('Name'), 'x');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onRename).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog', { name: 'Rename Mac' })).toBeInTheDocument();
  });

  it('a second Enter during a pending save sends nothing more', async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const onRename = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { user } = setup({}, onRename);
    const dialog = await openRename(user);
    await user.type(within(dialog).getByLabelText('Name'), 'x{Enter}{Enter}');
    await waitFor(() => expect(onRename).toHaveBeenCalledTimes(1));
    finish(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it('a revoked Mac says so and has no Rename or Revoke', () => {
    const { onRename, onRevoke } = setup({ revokedAt: NOW - 1000 });
    expect(screen.getByText('Revoked')).toBeInTheDocument();
    expect(screen.getByText(/Revoked \d/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
    expect(onRevoke).not.toHaveBeenCalled();
  });

  it('Revoke hands the device to onRevoke', async () => {
    const { user, onRevoke } = setup();
    await user.click(screen.getByRole('button', { name: 'Revoke Work Mac' }));
    expect(onRevoke).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }));
  });
});
