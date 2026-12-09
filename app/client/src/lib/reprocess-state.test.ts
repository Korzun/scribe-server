import { describe, expect, it } from 'vitest';

import { reprocessState, type Job } from './dashboard';

const job = (over: Partial<Job>): Job => ({
  id: 'j',
  meetingId: 'm',
  reason: 'r',
  requestedBy: 'session',
  status: 'queued',
  attempts: 1,
  leaseDeviceId: null,
  leaseExpiresAt: null,
  createdAt: 0,
  startedAt: null,
  finishedAt: null,
  outcome: null,
  note: null,
  ...over,
});

describe('reprocessState', () => {
  it('reads queued, live and lapsed leases, failures and successes', () => {
    expect(reprocessState(job({ status: 'queued' }), 100)).toBe('waiting');
    expect(reprocessState(job({ status: 'leased', leaseExpiresAt: 200 }), 100)).toBe('running');
    // A lapsed lease goes back to the queue.
    expect(reprocessState(job({ status: 'leased', leaseExpiresAt: 100 }), 100)).toBe('waiting');
    expect(reprocessState(job({ status: 'failed', outcome: 'lapsed' }), 100)).toBe('failed');
    expect(reprocessState(job({ status: 'done', outcome: 'ok' }), 100)).toBeNull();
  });
});
