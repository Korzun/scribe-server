import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { RenameDeviceModal } from './index';

/** The dialog behind an Open button, as the device page has it. */
const Harness = ({ onRename }: { onRename: (name: string) => Promise<boolean> }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <RenameDeviceModal
        open={open}
        name="Work Mac"
        onClose={() => setOpen(false)}
        onRename={onRename}
      />
    </>
  );
};

const setup = (onRename = vi.fn(async (_: string) => true)) => {
  const user = userEvent.setup();
  renderWithProviders(<Harness onRename={onRename} />);
  const open = async () => {
    await user.click(screen.getByRole('button', { name: 'Open' }));
    return screen.getByRole('dialog', { name: 'Rename Mac' });
  };
  return { user, onRename, open };
};

describe('RenameDeviceModal', () => {
  it('starts from the current name, and Rename sends the trimmed name', async () => {
    const { user, onRename, open } = setup();
    const dialog = await open();
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(field).toHaveValue('Work Mac');
    await user.clear(field);
    await user.type(field, '  Desk Mac  ');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('Desk Mac'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('an empty or unchanged name closes without renaming, and each open starts again', async () => {
    const { user, onRename, open } = setup();
    let dialog = await open();
    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await open();
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Work Mac');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onRename).not.toHaveBeenCalled();
  });

  it('Cancel closes without renaming; a failed rename keeps it open', async () => {
    const onRename = vi.fn(async (_: string) => false);
    const { user, open } = setup(onRename);
    let dialog = await open();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'x');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();

    dialog = await open();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'x');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(onRename).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog', { name: 'Rename Mac' })).toBeInTheDocument();
  });

  it('a second Enter during a pending rename sends nothing more', async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const onRename = vi.fn((_: string) => new Promise<boolean>((resolve) => (finish = resolve)));
    const { user, open } = setup(onRename);
    const dialog = await open();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'x{Enter}{Enter}');
    await waitFor(() => expect(onRename).toHaveBeenCalledTimes(1));
    finish(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onRename).toHaveBeenCalledTimes(1);
  });
});
