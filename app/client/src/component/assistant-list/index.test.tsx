import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Assistant } from '~/lib/activity';
import { renderWithProviders } from '~/test-utils';

import { AssistantList, MCP_OFF_HINT, MCP_ON_HINT } from './index';

const NOW = 1_800_000_000_000;
const grant = (id: string, clientName: string, lastUsedAt: number | null = null): Assistant => ({
  clientId: `client-${id}`,
  clientName,
  registeredName: clientName,
  clientUri: id === 'g1' ? 'https://claude.ai' : null,
  grantId: id,
  connectedAt: NOW - 1e9,
  lastUsedAt,
  callCount: 0,
  callsThisWeek: 0,
  lastCallAt: null,
});

const setup = (
  assistants: Assistant[] | undefined,
  options: { failed?: boolean; mcpEnabled?: boolean } = {}
) => {
  renderWithProviders(
    <AssistantList
      assistants={assistants}
      failed={options.failed}
      mcpEnabled={options.mcpEnabled}
      now={NOW}
    />
  );
};

describe('AssistantList', () => {
  it('shows the empty state, with the hint that fits the vault', () => {
    setup([], { mcpEnabled: false });
    expect(screen.getByText('No assistants connected.')).toBeInTheDocument();
    expect(screen.getByText(MCP_OFF_HINT)).toBeInTheDocument();
  });

  it('tells an enabled vault how to connect one', () => {
    setup([], { mcpEnabled: true });
    expect(screen.getByText(MCP_ON_HINT)).toBeInTheDocument();
  });

  it('shows the inline error when the load failed', () => {
    setup(undefined, { failed: true });
    expect(screen.getByText("Couldn't load")).toBeInTheDocument();
  });

  it('lists each assistant as a card, with its site and when it was last used', () => {
    setup([grant('g1', 'Claude', NOW - 3 * 3600_000), grant('g2', 'Other')]);
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('Other')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /claude\.ai/ })).toHaveAttribute(
      'href',
      'https://claude.ai'
    );
    expect(screen.getByText(/Last used 3 hours ago/)).toBeInTheDocument();
    expect(screen.getByText(/Last used never/)).toBeInTheDocument();
  });

  it('each row links to its assistant page', () => {
    setup([grant('g1', 'Claude')]);
    expect(screen.getByRole('link', { name: 'Open Claude' })).toHaveAttribute(
      'href',
      '/assistants/client-g1'
    );
    expect(screen.queryByRole('button', { name: /Revoke/ })).not.toBeInTheDocument();
  });
});
