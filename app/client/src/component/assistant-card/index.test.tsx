import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Assistant } from '~/lib/activity';
import { renderWithProviders } from '~/test-utils';

import { AssistantCard } from './index';

const NOW = 1_800_000_000_000;
const assistant = (over: Partial<Assistant> = {}): Assistant => ({
  clientId: 'c1',
  clientName: 'Claude',
  registeredName: 'Claude',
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
    renderWithProviders(<AssistantCard assistant={assistant()} now={NOW} />);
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
      <AssistantCard assistant={assistant({ clientUri: null, lastUsedAt: null })} now={NOW} />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/Last used never/)).toBeInTheDocument();
  });

  it('a revoked assistant shows its last call and its kept calls', () => {
    renderWithProviders(
      <AssistantCard
        assistant={assistant({ grantId: null, connectedAt: null, lastCallAt: NOW - 3600_000 })}
        now={NOW}
      />
    );
    expect(screen.getByText(/Last call 1 hour ago/)).toBeInTheDocument();
    expect(screen.getByText(/in the last 90 days/)).toBeInTheDocument();
  });

  it('once renamed, names what it registered as', () => {
    renderWithProviders(
      <AssistantCard assistant={assistant({ clientName: 'Work Claude' })} now={NOW} />
    );
    expect(screen.getByText('Work Claude')).toBeInTheDocument();
    expect(screen.getByText(/Registered as Claude/)).toBeInTheDocument();
  });
});
