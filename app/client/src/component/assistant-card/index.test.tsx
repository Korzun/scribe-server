import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Grant } from '~/lib/dashboard';
import { renderWithProviders } from '~/test-utils';

import { AssistantCard } from './index';

const NOW = 1_800_000_000_000;
const grant = (over: Partial<Grant> = {}): Grant => ({
  id: 'g1',
  clientId: 'c1',
  clientName: 'Claude',
  clientUri: 'https://claude.ai/connectors',
  createdAt: NOW - 1e9,
  lastUsedAt: NOW - 2 * 3600_000,
  ...over,
});

describe('AssistantCard', () => {
  it('titles the card with the name and shows connected, last used and the site host', () => {
    renderWithProviders(<AssistantCard grant={grant()} now={NOW} onDisconnect={vi.fn()} />);
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText(/Last used 2 hours ago/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /claude\.ai/ })).toHaveAttribute(
      'href',
      'https://claude.ai/connectors'
    );
  });

  it('has no site link when the assistant gave none, and says when it was never used', () => {
    renderWithProviders(
      <AssistantCard
        grant={grant({ clientUri: null, lastUsedAt: null })}
        now={NOW}
        onDisconnect={vi.fn()}
      />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/Last used never/)).toBeInTheDocument();
  });

  it('Disconnect in the header hands the grant to onDisconnect', async () => {
    const onDisconnect = vi.fn();
    renderWithProviders(<AssistantCard grant={grant()} now={NOW} onDisconnect={onDisconnect} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Disconnect Claude' }));
    expect(onDisconnect).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }));
  });
});
