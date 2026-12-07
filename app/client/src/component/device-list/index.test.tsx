import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Device } from '~/lib/dashboard';
import { renderWithProviders } from '~/test-utils';

import { DeviceList } from './index';

const NOW = 1_800_000_000_000;
const mac = (id: string, name: string, over: Partial<Device> = {}): Device => ({
  id,
  name,
  createdAt: NOW - 1e9,
  lastSeenAt: NOW - 3600_000,
  revokedAt: null,
  isCurrent: false,
  changesThisWeek: 2,
  changesIn90Days: 10,
  ...over,
});

describe('DeviceList', () => {
  it('links each Mac to its page: active ones first by last seen, then revoked ones', () => {
    renderWithProviders(
      <DeviceList
        now={NOW}
        devices={[
          mac('a', 'Old Mac', { revokedAt: NOW - 1e8 }),
          mac('b', 'Home Mac', { lastSeenAt: NOW - 2 * 86_400_000 }),
          mac('c', 'Work Mac'),
        ]}
      />
    );
    const links = screen.getAllByRole('link', { name: /^Open / });
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([
      'Open Work Mac',
      'Open Home Mac',
      'Open Old Mac',
    ]);
    expect(links[0]).toHaveAttribute('href', '/devices/c');
    expect(screen.getAllByText('Revoked')).toHaveLength(1);
    expect(screen.getAllByText(/2 changes this week/)).toHaveLength(2);
  });

  it('shows the empty state, and the inline error when the load failed', () => {
    const { rerender } = renderWithProviders(<DeviceList now={NOW} devices={[]} />);
    expect(screen.getByText('No Macs enrolled yet.')).toBeInTheDocument();
    rerender(<DeviceList now={NOW} failed />);
    expect(screen.getByText("Couldn't load")).toBeInTheDocument();
    expect(within(document.body).queryByRole('link')).not.toBeInTheDocument();
  });
});
