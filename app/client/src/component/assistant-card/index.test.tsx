import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Assistant } from '~/lib/activity';
import { renderWithProviders } from '~/test-utils';

import { AssistantCard } from './index';

const NOW = 1_800_000_000_000;
const assistant = (over: Partial<Assistant> = {}): Assistant => ({
  clientId: 'c1',
  clientName: 'Claude',
  clientUri: 'https://claude.ai/connectors',
  grantId: 'g1',
  connectedAt: NOW - 1e9,
  lastUsedAt: NOW - 2 * 3600_000,
  callCount: 30,
  callsThisWeek: 1,
  lastCallAt: NOW - 2 * 3600_000,
  ...over,
});

describe('AssistantCard', () => {
  it('titles the card with the name and shows connected, last used, this week and the site', () => {
    renderWithProviders(<AssistantCard assistant={assistant()} now={NOW} onDisconnect={vi.fn()} />);
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText(/Last used 2 hours ago/)).toBeInTheDocument();
    expect(screen.getByText(/1 call this week/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /claude\.ai/ })).toHaveAttribute(
      'href',
      'https://claude.ai/connectors'
    );
  });

  it('has no site link when the assistant gave none, and says when it was never used', () => {
    renderWithProviders(
      <AssistantCard
        assistant={assistant({ clientUri: null, lastUsedAt: null })}
        now={NOW}
        onDisconnect={vi.fn()}
        showActivity={false}
      />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/Last used never/)).toBeInTheDocument();
  });

  it('Activity links to its page, and Disconnect hands the assistant over', async () => {
    const onDisconnect = vi.fn();
    renderWithProviders(
      <AssistantCard assistant={assistant()} now={NOW} onDisconnect={onDisconnect} />
    );
    expect(screen.getByRole('link', { name: 'Activity of Claude' })).toHaveAttribute(
      'href',
      '/assistants/c1'
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Disconnect Claude' }));
    expect(onDisconnect).toHaveBeenCalledWith(expect.objectContaining({ grantId: 'g1' }));
  });

  it('a disconnected assistant says so, with its last call, and has no Disconnect', () => {
    renderWithProviders(
      <AssistantCard
        assistant={assistant({ grantId: null, connectedAt: null, lastCallAt: NOW - 3600_000 })}
        now={NOW}
        onDisconnect={vi.fn()}
      />
    );
    expect(screen.getByText(/Disconnected/)).toBeInTheDocument();
    expect(screen.getByText(/Last call 1 hour ago/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Disconnect/ })).not.toBeInTheDocument();
  });
});
