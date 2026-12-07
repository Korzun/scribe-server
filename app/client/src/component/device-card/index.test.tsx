import { screen } from '@testing-library/react';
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
  changesThisWeek: 1,
  changesIn90Days: 30,
  ...over,
});

describe('DeviceCard', () => {
  it('names the Mac, then enrolled, last seen and its changes', () => {
    renderWithProviders(<DeviceCard device={device()} now={NOW} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Work Mac' })).toBeInTheDocument();
    expect(screen.getByText(/Enrolled /)).toBeInTheDocument();
    expect(screen.getByText(/Last seen 5 minutes ago/)).toBeInTheDocument();
    expect(screen.getByText(/1 change this week/)).toBeInTheDocument();
    expect(screen.getByText(/30 changes in the last 90 days/)).toBeInTheDocument();
    expect(screen.queryByText('Revoked')).not.toBeInTheDocument();
  });

  it('a revoked Mac says when, and its Revoked chip opens the explanation', async () => {
    const onRevokedInfo = vi.fn();
    renderWithProviders(
      <DeviceCard
        device={device({ revokedAt: NOW - 3600_000 })}
        now={NOW}
        onRevokedInfo={onRevokedInfo}
      />
    );
    expect(screen.getByText(/Revoked \d/)).toBeInTheDocument();
    expect(screen.queryByText(/this week/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Revoked' }));
    expect(onRevokedInfo).toHaveBeenCalledTimes(1);
  });
});
