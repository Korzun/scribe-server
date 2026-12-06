import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { NOT_REMEMBERED, SecretKeyCard } from './index';

const SECRET_KEY = 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74';

describe('SecretKeyCard', () => {
  it('keeps the hidden key out of the page, even in a hover title, and Copy still copies it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SecretKeyCard remembered={SECRET_KEY} onForget={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Hidden value' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(SECRET_KEY);
    // The card's Reveal is the only show control: the field draws no Show of its own.
    expect(screen.queryByRole('button', { name: 'Show' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy Secret Key' }));
    expect(await navigator.clipboard.readText()).toBe(SECRET_KEY);
  });

  it('reveals the key, and hides it again', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SecretKeyCard remembered={SECRET_KEY} onForget={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(screen.getByText(SECRET_KEY)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy Secret Key' }));
    expect(await navigator.clipboard.readText()).toBe(SECRET_KEY);

    await user.click(screen.getByRole('button', { name: 'Hide' }));
    expect(document.body.innerHTML).not.toContain(SECRET_KEY);
  });

  it('forgets the key from the footer', async () => {
    const onForget = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<SecretKeyCard remembered={SECRET_KEY} onForget={onForget} />);
    await user.click(screen.getByRole('button', { name: 'Forget on this browser' }));
    expect(onForget).toHaveBeenCalledOnce();
  });

  it('says so when this browser remembers none, with no actions', () => {
    renderWithProviders(<SecretKeyCard remembered={null} onForget={vi.fn()} />);
    expect(screen.getByText(NOT_REMEMBERED)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
