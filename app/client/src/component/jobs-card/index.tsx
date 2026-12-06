import { Card, CardRow, EmptyState, Space, Text } from '@korzun/design/component';

import type { Job, JobsSummary } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';

import { Stat } from '../stat';

export type JobsCardProps = {
  /** Undefined while loading. */
  jobs?: JobsSummary;
  failed?: boolean;
  now: number;
};

/** The one word the owner reads for a finished job. */
export const outcomeLabel = (job: Job): string => {
  switch (job.outcome) {
    case 'ok':
      return 'Done';
    case 'lapsed':
      return 'Gave up';
    default:
      return 'Failed';
  }
};

/**
 * The reprocessing queue (spec §8): depth and the last few outcomes, nothing
 * more. The Macs do the work; this is only a view of what is waiting and
 * what came of it.
 */
export const JobsCard = ({ jobs, failed = false, now }: JobsCardProps) => (
  <Card title="Reprocessing">
    {failed ? (
      <EmptyState title="Couldn't load" danger />
    ) : !jobs ? (
      <EmptyState title="Loading…" />
    ) : (
      <Space direction="vertical" gap="lg">
        <Space direction="vertical" gap="md">
          <Stat label="Waiting" value={jobs.depth} />
          <Stat label="In progress" value={jobs.leased} />
        </Space>
        {jobs.recent.length === 0 ? (
          <EmptyState title="No jobs finished yet." />
        ) : (
          <Space direction="vertical" gap="md">
            {jobs.recent.map((job) => (
              <CardRow key={job.id}>
                <Space justify="between" gap="lg">
                  <Space direction="vertical" gap="xxs">
                    <Text weight="semibold" tone={job.outcome === 'ok' ? undefined : 'danger'}>
                      {outcomeLabel(job)}
                    </Text>
                    <Text size="sm" tone="secondary" mono title={job.meetingId}>
                      {job.meetingId.slice(0, 8)}…
                    </Text>
                  </Space>
                  <Text size="sm" tone="faint">
                    {formatRelative(job.finishedAt, now)}
                  </Text>
                </Space>
              </CardRow>
            ))}
          </Space>
        )}
      </Space>
    )}
  </Card>
);
