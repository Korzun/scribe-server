import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Job } from '~/lib/dashboard';
import { renderWithProviders } from '~/test-utils';

import { ReprocessMark } from './index';

const NOW = 10 * 3600_000;
const job = (over: Partial<Job>): Job => ({
  id: 'j',
  meetingId: 'm',
  reason: 'new model',
  requestedBy: 'session',
  status: 'queued',
  attempts: 1,
  leaseDeviceId: null,
  leaseExpiresAt: null,
  createdAt: NOW - 2 * 3600_000,
  startedAt: null,
  finishedAt: null,
  outcome: null,
  note: null,
  ...over,
});

describe('ReprocessMark', () => {
  it('explains a waiting job on hover, and hides again', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ReprocessMark job={job({})} now={NOW} />);
    const mark = screen.getByRole('img', { name: 'Waiting to reprocess' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.hover(mark);
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'Waiting to reprocessAsked 2 hours ago (new model). A Mac picks it up the next time Scribe is open on one.'
    );
    await user.unhover(mark);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('explains a running job when focused from the keyboard', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ReprocessMark
        job={job({ status: 'leased', leaseExpiresAt: NOW + 1, startedAt: NOW - 5 * 60_000 })}
        now={NOW}
      />
    );
    await user.tab();
    expect(screen.getByRole('img', { name: 'Reprocessing' })).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('A Mac started on it 5 minutes ago.');
  });

  it('gives the Mac’s reason for a failure', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ReprocessMark
        job={job({ status: 'failed', outcome: 'failed', note: 'no audio on this Mac' })}
        now={NOW}
      />
    );
    await user.hover(screen.getByRole('img', { name: 'Reprocessing failed' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'The Mac reported it failed: no audio on this Mac. The meeting is unchanged.'
    );
  });

  it('shows nothing once the job succeeded', () => {
    renderWithProviders(<ReprocessMark job={job({ status: 'done', outcome: 'ok' })} now={NOW} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
